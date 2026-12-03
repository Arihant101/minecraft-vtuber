import * as THREE from 'three';
import { Stage, CAMERA_PRESETS } from './scene.js';
import { Avatar } from './model.js';
import { FaceTracker, PoseFilter } from './tracking.js';
import { defaultSkin, skinFromFile, skinFromUsername, storeSkin, storedSkin, clearStoredSkin } from './skin.js';
import { loadSettings, saveSettings, mergeImported, DEFAULTS } from './settings.js';
import { buildGui } from './ui.js';
import { Mic, MouthGate, FaceMouthGate } from './audio.js';
import { FaceEditor } from './editor.js';
import { autoPatches } from './faces.js';
import { drawOverlay, drawBody } from './overlay.js';
import { ArmFilter } from './arms.js';
import { Background, loadBackgroundFile, saveBackgroundFile } from './background.js';
import { fetchState, fetchBackground, uploadBackground, deleteBackground, Link, packPose } from './sync.js';
import { prepareSkin, loadImage } from './skin.js';
import { capeFromFile, capeFromEntry, capeFromDataURL, storeCape, storedCape } from './cape.js';
import { CapePicker } from './capepicker.js';
import { PeerLink, isOverlayKey } from './p2p.js';

const $ = (id) => document.getElementById(id);
// /overlay = the OBS Browser Source: no UI, no webcam, just the model driven by the control page.
const OVERLAY = location.pathname.startsWith('/overlay') || new URLSearchParams(location.search).has('overlay');
// Running from start.bat (server.js on this PC) vs. hosted (e.g. Vercel, no server).
const LOCAL_SERVER = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
// Hosted overlays carry the control page's secret key: /overlay?key=<32 hex>.
const OVERLAY_KEY = OVERLAY && isOverlayKey(new URLSearchParams(location.search).get('key')) ? new URLSearchParams(location.search).get('key') : null;
// OBS is a desktop thing: phones get no OBS link (and lighter defaults).
const IS_PHONE = (navigator.userAgentData?.mobile ?? /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent))
  || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820);
const MAX_SHARED_BG = 50e6;   // background files sent to OBS over the direct link

class App {
  async init() {
    this.overlay = OVERLAY;
    if (OVERLAY) document.body.classList.add('overlay-mode');
    // The server holds the shared state so the OBS overlay sees the same setup.
    // After an import/reset the local copy is newer, so it wins once.
    const preferLocal = sessionStorage.getItem('mcvt.preferLocal') === '1';
    sessionStorage.removeItem('mcvt.preferLocal');
    // Shared state: from server.js locally; a keyed (hosted) overlay starts from its last copy.
    this.serverSync = LOCAL_SERVER && !OVERLAY_KEY;
    const server = this.serverSync && !preferLocal ? await fetchState() : (OVERLAY_KEY ? this.cachedOverlayState() : null);
    const firstVisit = !OVERLAY && !server && !localStorage.getItem('mcvt.settings.v1');
    this.settings = server?.settings ? mergeImported(server.settings) : (OVERLAY ? DEFAULTS() : loadSettings());
    if (firstVisit && IS_PHONE) {
      // Lighter defaults for phones (only before the user has changed anything).
      this.settings.arms.enabled = false;
      Object.assign(this.settings.perf, { bodyEvery: 3, renderScale: 0.75, shadowSize: 1024 });
      this.settings.lighting.shadows = false;
      this.settings.tracking.previewSize = 'small';
      saveSettings(this.settings);
    }
    if (server?.settings && !OVERLAY) saveSettings(this.settings);

    this.stage = new Stage($('stage'));
    this.avatar = new Avatar();
    this.stage.scene.add(this.avatar.root);
    this.tracker = new FaceTracker($('video'));
    this.tracker.onEnded = () => this.reconnectCamera();
    this.filter = new PoseFilter();
    this.armFilter = new ArmFilter();
    this.mic = new Mic();
    this.gate = new MouthGate();
    this.faceGate = new FaceMouthGate();
    this.overlays = 0;

    // Background: server copy first; otherwise the browser's own copy (and share it).
    this.bg = new Background($('bg'));
    const serverBg = this.serverSync && !preferLocal ? await fetchBackground() : null;
    if (serverBg) await this.bg.setFile(serverBg, !OVERLAY).catch(() => {});
    else if (!OVERLAY) {
      const local = await loadBackgroundFile();
      if (local) { await this.bg.setFile(local, false).catch(() => {}); if (this.serverSync) uploadBackground(local).catch(() => {}); }
    }
    // Skin: same idea.
    if (server?.skin) {
      try { this.skin = prepareSkin(await loadImage(server.skin)); if (!OVERLAY) storeSkin(server.skin); } catch { this.skin = null; }
    }
    this.skin ||= (OVERLAY ? null : await storedSkin()) || defaultSkin();
    // Cape: same idea (null = no cape).
    this.cape = server && 'cape' in server ? (server.cape && await capeFromDataURL(server.cape))
      : (OVERLAY ? null : await storedCape());
    if (!OVERLAY && server && 'cape' in server) storeCape(this.cape?.dataURL ?? null);
    if (!this.settings.face.patches) this.regenerateFaces(true);
    if (!OVERLAY) { this.editor = new FaceEditor(this); this.capePicker = new CapePicker(this); }
    this.rebuildModel();
    this.applyLighting();
    this.applyScene();
    this.stage.setCamera(this.settings.scene.camera || CAMERA_PRESETS.upper);

    this.connectLink();
    this.last = this.lastRender = this.lastPoseSent = performance.now();
    this.renderCount = 0; this.renderFps = 0; this.fpsT = this.last;
    this.applyPerf();
    this.stage.renderer.setAnimationLoop(() => this.frame());
    if (OVERLAY) return;   // the overlay only draws what the control page sends

    this.stage.controls.addEventListener('end', () => { this.settings.scene.camera = this.stage.getCamera(); this.save(); });
    this.stage.controls.addEventListener('change', () => {
      const now = performance.now();
      if (this.overlays && now - (this._camSent || 0) > 40) { this._camSent = now; this.link.send({ type: 'camera', camera: this.stage.getCamera() }); }
    });
    this.gui = buildGui(this);
    this.setupInput();
    this.setupBackgroundTicks();
    this.status('Ready. Open “Face tracking” and press Start webcam.', 'warn');
    if (preferLocal) this.pushState();

    // Load the tracking model in the background so the page appears immediately.
    this.trackerReady = this.tracker.init().then(() => this.applyArms()).catch((e) => { console.error(e); this.status(`Face tracking failed to load: ${e.message}`, 'err'); throw e; });
    // Turn the webcam/mic back on if they were on last time.
    if (this.settings.tracking.autoStart || new URLSearchParams(location.search).has('autostart')) this.startCamera();
    if (this.settings.audio.autoStart) this.startMic();
  }

  // ---------------------------------------------------------------- OBS link
  /** Local: WebSocket to server.js. Hosted: a direct WebRTC link keyed by this browser's overlay key. */
  connectLink() {
    this.link?.close?.();
    this.link = null;
    const role = OVERLAY ? 'overlay' : 'control';
    if (this.serverSync) this.link = new Link(role, (m) => this.onLink(m));
    else if (OVERLAY_KEY) this.link = new PeerLink('overlay', OVERLAY_KEY, (m) => this.onLink(m));
    else if (!OVERLAY && !IS_PHONE) this.link = new PeerLink('control', this.overlayKey, (m) => this.onLink(m));
    this.obsStatus?.();
  }
  get hostedObs() { return this.link instanceof PeerLink; }

  /** This browser's secret overlay key (hosted mode). */
  get overlayKey() {
    let k = localStorage.getItem('mcvt.overlayKey');
    if (!isOverlayKey(k)) { k = crypto.randomUUID().replaceAll('-', ''); localStorage.setItem('mcvt.overlayKey', k); }
    return k;
  }
  /** Makes a new overlay URL; the old one stops working. */
  newOverlayLink() {
    if (!this.hostedObs) return;
    if (!confirm('Make a new OBS link? The old one stops working, so you will need to paste the new URL into OBS.')) return;
    localStorage.removeItem('mcvt.overlayKey');
    this.connectLink();
    this.refreshObsUrl?.();
    this.toast('New OBS link made. Copy it into your OBS Browser Source');
  }

  cachedOverlayState() {
    try { return JSON.parse(localStorage.getItem(`mcvt.overlay.${OVERLAY_KEY}`)); } catch { return null; }
  }

  onLink(m) {
    if (!this.overlay) {
      if (m.type === 'open') { this.linkError = null; this.pushState(true); }   // (re)connected: make sure everyone is current
      if (m.type === 'join') this.welcomeOverlay(m.send);       // hosted: a new OBS overlay connected
      if (m.type === 'overlays') { this.overlays = m.count; this.obsStatus?.(); }
      if (m.type === 'closed') { this.overlays = 0; this.obsStatus?.(); }
      if (m.type === 'error') { this.linkError = m.message; this.obsStatus?.(); this.toast(m.message, true); }
      return;
    }
    switch (m.type) {
      case 'open':
        // Catch up on anything that changed while disconnected (hosted: the control page sends it).
        if (this.serverSync) this.queue(async () => { const st = await fetchState(); if (st) await this.applyRemoteState(st); await this.refreshRemoteBackground(); });
        break;
      case 'state':
        this.queue(() => this.applyRemoteState(m.state));
        if (OVERLAY_KEY) { try { localStorage.setItem(`mcvt.overlay.${OVERLAY_KEY}`, JSON.stringify(m.state)); } catch {} }
        break;
      case 'background': if (this.serverSync) this.queue(() => this.refreshRemoteBackground()); break;
      case 'bgfile':
        this.queue(async () => {
          if (m.data) await this.bg.setFile(new Blob([m.data], { type: m.mime || 'image/png' }), false);
          else await this.bg.clearFile();
          this.applyScene();
        });
        break;
      case 'camera': this.stage.setCamera(m.camera); break;
      case 'pose': this.remotePose = m; break;
    }
  }
  queue(fn) { this._q = (this._q || Promise.resolve()).then(fn).catch((e) => console.warn(e)); }

  async applyRemoteState(state) {
    if (!state?.settings) return;
    const next = mergeImported(state.settings);
    let skinChanged = false, capeChanged = false;
    if (state.skin && state.skin !== this.skin?.dataURL) {
      this.skin = prepareSkin(await loadImage(state.skin));
      skinChanged = true;
    }
    if ('cape' in state && (state.cape || null) !== (this.cape?.dataURL ?? null)) {
      this.cape = state.cape ? await capeFromDataURL(state.cape) : null;
      capeChanged = true;
    }
    const key = (s) => JSON.stringify([s.model, s.face, s.skin.arms]);
    const rebuild = skinChanged || key(next) !== key(this.settings);
    const camChanged = JSON.stringify(next.scene.camera) !== JSON.stringify(this.settings.scene.camera);
    this.settings = next;
    if (rebuild) this.rebuildModel(); else { this.avatar.settings = next; if (capeChanged) this.avatar.setCape(this.cape); }
    this.applyLighting(); this.applyScene(); this.applyPerf();
    if (camChanged && next.scene.camera) this.stage.setCamera(next.scene.camera);
  }

  async refreshRemoteBackground() {
    const blob = await fetchBackground();
    if (blob) await this.bg.setFile(blob, false); else await this.bg.clearFile();
    this.applyScene();
  }

  /** Send settings + skin to the server (saved there and passed to OBS overlays). */
  pushState(now = false) {
    if (this.overlay || !this.link) return;
    clearTimeout(this._pushT);
    const go = () => this.link.send({ type: 'state', state: { settings: this.settings, skin: this.skin.dataURL, cape: this.cape?.dataURL ?? null } });
    if (now) go(); else this._pushT = setTimeout(go, 250);
  }

  /** Hosted: send a newly connected overlay the current state and background. */
  async welcomeOverlay(send) {
    send({ type: 'state', state: { settings: this.settings, skin: this.skin.dataURL, cape: this.cape?.dataURL ?? null } });
    send(await this.backgroundMessage());
  }
  async backgroundMessage() {
    const blob = this.bg.blob;
    if (!blob || blob.size > MAX_SHARED_BG) return { type: 'bgfile', data: null };
    return { type: 'bgfile', mime: blob.type, data: await blob.arrayBuffer() };
  }
  /** Background file changed (blob, or null when removed): tell the server or the overlays. */
  async shareBackground(blob) {
    if (this.serverSync) return blob ? uploadBackground(blob) : deleteBackground();
    if (!this.hostedObs) return;
    if (blob && blob.size > MAX_SHARED_BG) throw new Error(`files over ${MAX_SHARED_BG / 1e6} MB stay in this browser only`);
    this.link.send(await this.backgroundMessage());
  }

  /** The OBS overlay URL, and copying it. */
  get overlayUrl() {
    if (this.serverSync) return `${location.origin}/overlay`;
    if (this.hostedObs) return `${location.origin}/overlay?key=${this.overlayKey}`;
    return '';
  }
  async copyOverlayUrl() {
    try { await navigator.clipboard.writeText(this.overlayUrl); this.toast(`Copied ${this.overlayUrl}. In OBS add a Browser source and paste it`); }
    catch { prompt('Copy this URL into an OBS Browser source:', this.overlayUrl); }
  }

  /**
   * Browsers stop animation frames when the window is minimised or covered (e.g. by OBS).
   * A worker timer keeps tracking and sending poses to OBS while the page is hidden.
   */
  setupBackgroundTicks() {
    const src = 'let t=null;onmessage=(e)=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data);};';
    this.ticker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    this.ticker.onmessage = () => { if (document.hidden) this.frame(); };
    const update = () => this.ticker.postMessage(document.hidden ? 1000 / 30 : 0);
    document.addEventListener('visibilitychange', update);
    update();
  }

  frame() {
    const now = performance.now();
    if (this.overlay) return this.overlayFrame(now);
    const hidden = document.hidden;
    // Tracking runs every display frame, so no webcam frames are missed even when rendering is capped.
    if (this.tracker.running && this.tracker.poll()) this.freshTrack = true;
    const cap = this.settings.perf.maxFps;
    if (cap) {
      const interval = 1000 / cap, elapsed = now - this.lastRender;
      if (elapsed < interval - 0.5) return;
      this.lastRender = now - (elapsed % interval);   // keeps an even cadence on 120/144 Hz screens
    }
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const fresh = this.freshTrack;
    this.freshTrack = false;
    let pose = this.filter.update(this.tracker.running ? this.tracker.raw : null, this.settings, dt, now, this.tracker.seq);
    pose.arms = this.armFilter.update(this.tracker.running ? this.tracker.poseImage : null, this.tracker.poseWorld, this.settings, dt);
    if (this.tracker.running) {
      const seen = !!this.tracker.raw;
      const armsTxt = this.settings.arms.enabled
        ? ` · arms: ${[pose.arms.left.seen && 'L', pose.arms.right.seen && 'R'].filter(Boolean).join(' ') || 'out of view'}` : '';
      const msg = seen ? `Tracking · ${this.tracker.fps.toFixed(0)} fps${armsTxt}`
        : pose.lost ? 'Face lost: holding the last pose until it comes back' : 'No face found. Check lighting and look at the camera.';
      this.status(msg, seen ? 'ok' : 'warn', true);
      if (fresh && !hidden) this.drawPreview(pose);
    }
    this.updateMouth(pose, now, dt);
    const forced = this.editor.previewState();
    if (forced) pose = { ...pose, blinkR: forced.eyeR, blinkL: forced.eyeL, mouthLevel: forced.mouth, talk: 0 };
    // Stream the pose to OBS overlays (at most ~60 times a second).
    if (this.overlays && now - this.lastPoseSent > 15) { this.lastPoseSent = now; this.link.send(packPose(pose)); }
    if (hidden) return;   // nobody can see this window: skip drawing, keep tracking
    this.avatar.update(pose, this.settings);
    this.stage.render();
    this.countFps(now);
  }

  /** OBS overlay: animate the model from the latest pose the control page sent. */
  overlayFrame(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const r = this.remotePose;
    const p = (this._rp ||= {
      headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, blinkL: false, blinkR: false, mouthLevel: 0, talk: 0, t: 0,
      arms: { left: { q: new THREE.Quaternion(), qe: new THREE.Quaternion(), w: 0, seen: false }, right: { q: new THREE.Quaternion(), qe: new THREE.Quaternion(), w: 0, seen: false } },
    });
    p.t += dt;
    if (r) {
      for (const k of ['headYaw', 'headPitch', 'headRoll', 'lean', 'blinkL', 'blinkR', 'mouthLevel', 'talk']) p[k] = r[k];
      for (const side of ['left', 'right']) {
        const src = r.arms?.[side], dst = p.arms[side];
        if (!src) { dst.w = 0; continue; }
        dst.q.fromArray(src.q); dst.qe.fromArray(src.qe); dst.w = src.w; dst.seen = src.seen;
      }
    }
    this.avatar.update(p, this.settings);
    this.stage.render();
  }

  countFps(now) {
    this.renderCount++;
    if (now - this.fpsT < 500) return;
    this.renderFps = (this.renderCount * 1000) / (now - this.fpsT);
    this.renderCount = 0; this.fpsT = now;
    const el = $('fps');
    if (!this.settings.perf.showFps) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    const t = this.tracker, cam = t.cameraInfo;
    const parts = [`Render <b>${this.renderFps.toFixed(0)}</b> fps`];
    if (t.running) {
      parts.push(`Tracking <b>${t.fps.toFixed(0)}</b> fps`);
      if (cam) parts.push(`Webcam ${cam.width}×${cam.height} @ ${Math.round(cam.fps)}`);
      parts.push(`Face ${t.faceMs.toFixed(1)} ms` + (t.pose ? ` · Body ${t.poseMs.toFixed(1)} ms` : ''));
    }
    el.innerHTML = parts.join('<span class="sep">|</span>');
  }

  /** Apply the Performance settings that don't need a restart. */
  applyPerf() {
    const p = this.settings.perf;
    this.stage.setRenderScale(p.renderScale);
    this.tracker.bodyEvery = Math.max(1, p.bodyEvery | 0);
    if (!p.showFps) $('fps').style.display = 'none';
  }

  /** One click: the cheap options for slower PCs. */
  fastPreset() {
    const s = this.settings;
    Object.assign(s.perf, { bodyEvery: 2, renderScale: 0.75, shadowSize: 1024, showFps: true });
    s.arms.quality = 'lite';
    s.lighting.shadows = false;
    s.tracking.overlay = s.tracking.overlay === 'mesh' ? 'contours' : s.tracking.overlay;
    this.applyPerf(); this.applyLighting(); this.applyArms(); this.save();
    for (const c of this.gui.controllersRecursive()) c.updateDisplay();
    this.toast('Fast preset applied: Lite body tracker, body every 2nd frame, 75% resolution, no shadows');
  }

  // ---------------------------------------------------------------- model / scene
  rebuildModel() {
    this.avatar.cape = this.cape;
    this.avatar.build(this.skin, this.settings);
    this.editor?.refresh();
  }
  /** Re-guess the expression faces from the skin (unless the user has painted their own). */
  regenerateFaces(force = false) {
    const f = this.settings.face;
    if (!force && !f.autoGenerated) return false;
    f.patches = autoPatches(this.skin, this.settings.model.showOuter);
    f.autoGenerated = true;
    this.avatar.invalidateFaces();   // head is rebuilt on the next frame
    this.save();
    return true;
  }
  applyLighting() { this.stage.applyLighting(this.settings); }
  applyScene() {
    // In OBS the background is usually transparent so the model sits on top of your scene.
    const s = this.settings;
    const eff = this.overlay && s.obs.transparent ? { ...s, scene: { ...s.scene, background: 'transparent' } } : s;
    this.stage.applyScene(eff);
    this.bg?.apply(eff.scene);
    if (this.overlay) { this.stage.controls.enabled = false; return; }
    const tr = this.settings.tracking, pv = $('preview');
    pv.style.display = this.tracker?.running && tr.showPreview ? 'block' : 'none';
    pv.classList.toggle('mirror', tr.mirror);
    pv.classList.toggle('keep', tr.previewOnStream);
    pv.style.width = { small: '220px', medium: '320px', large: '440px' }[tr.previewSize] || '320px';
    if (this.tracker && !tr.showPreview) $('overlay').getContext('2d').clearRect(0, 0, 1e4, 1e4);
  }
  setView(name) {
    this.stage.setCamera(CAMERA_PRESETS[name]);
    this.settings.scene.camera = this.stage.getCamera();
    this.save();
  }
  save() {
    if (this.overlay) return;
    saveSettings(this.settings);
    this.pushState();
    $('preview').classList.toggle('mirror', this.settings.tracking.mirror);
  }

  // ---------------------------------------------------------------- skins
  setSkin(skin, label) {
    this.skin = skin;
    storeSkin(skin.dataURL);
    const regenerated = this.regenerateFaces();
    this.rebuildModel();
    this.save();
    this.toast(`${label} loaded${skin.slim ? ' (slim arms detected)' : ''}${regenerated ? '' : '. Your painted faces were kept (Auto-generate in the face editor redoes them)'}`);
  }
  pickSkinFile() { $('file-skin').click(); }

  // ---------------------------------------------------------------- capes
  /** cape: prepareCape() result or null. id: 'none' | 'custom' | official texture hash. */
  setCape(cape, id, name) {
    this.cape = cape;
    Object.assign(this.settings.cape, { id: cape ? id : 'none', name: cape ? name : '', show: cape ? true : this.settings.cape.show });
    storeCape(cape?.dataURL ?? null);
    this.avatar.setCape(cape);
    this.save(); this.refreshGui();
    this.capePicker?.refresh();
    this.toast(cape ? `Cape: ${name}` : 'Cape removed');
  }
  removeCape() { this.setCape(null); }
  pickCapeFile() { $('file-cape').click(); }
  async loadCapeFile(file) {
    try { this.setCape(await capeFromFile(file), 'custom', file.name.replace(/\.png$/i, '')); } catch (e) { this.toast(e.message, true); }
  }
  async useOfficialCape(entry) {
    try { this.setCape(await capeFromEntry(entry), entry.hash, entry.name); }
    catch { this.toast(`Couldn't download the ${entry.name} cape. Is this PC online?`, true); }
  }

  // ---------------------------------------------------------------- background image
  pickBackgroundFile() { $('file-bg').click(); }
  async setBackgroundFile(file) {
    try {
      await this.bg.setFile(file);
      this.shareBackground(file).catch((e) => this.toast(`OBS won't get this background: ${e.message}`, true));
      this.settings.scene.background = 'image';
      this.applyScene(); this.save(); this.refreshGui();
      this.toast(`Background set to ${file.name || 'image'}`);
    } catch (e) { this.toast(`Could not use that background: ${e.message}`, true); }
  }
  useBackgroundUrl() {
    const url = this.settings.scene.bgUrl.trim();
    if (!/^https?:\/\//i.test(url) && !url.startsWith('data:image')) return this.toast('Paste a link starting with http:// or https://', true);
    // A URL only takes effect when there's no uploaded file, so drop the file.
    this.shareBackground(null).catch(() => {});
    this.bg.clearFile().then(() => {
      this.settings.scene.background = 'image';
      this.applyScene(); this.save(); this.refreshGui();
      this.toast('Background set from link');
    });
  }
  async removeBackground() {
    await this.bg.clearFile();
    await this.shareBackground(null).catch(() => {});
    this.settings.scene.bgUrl = '';
    this.settings.scene.background = 'color';
    this.applyScene(); this.save(); this.refreshGui();
    this.toast('Background image removed');
  }
  refreshGui() { for (const c of this.gui?.controllersRecursive() ?? []) c.updateDisplay(); }

  /** Dropped/picked image: a skin if it has skin dimensions, otherwise a background. */
  async loadImageFile(file) {
    if (file.name.endsWith('.json')) return this.applyImported(file);
    if (file.type.startsWith('video/')) return this.setBackgroundFile(file);
    try { this.setSkin(await skinFromFile(file), file.name); }
    catch (e) {
      if (/Not a Minecraft skin/.test(e.message)) {
        // Cape-only formats (46×22, 22×17) aren't skins; 64×32 capes need the cape button.
        try { return this.setCape(await capeFromFile(file), 'custom', file.name.replace(/\.png$/i, '')); } catch {}
        return this.setBackgroundFile(file);
      }
      this.toast(e.message, true);
    }
  }
  async loadSkinFile(file) {
    try { this.setSkin(await skinFromFile(file), file.name); } catch (e) { this.toast(e.message, true); }
  }
  async loadUsername() {
    const name = this.settings.skin.username;
    if (!name) return this.toast('Type a username first', true);
    try { this.setSkin(await skinFromUsername(name), `${name}'s skin`); this.save(); } catch (e) { this.toast(e.message, true); }
  }
  resetSkin() { clearStoredSkin(); this.skin = defaultSkin(); this.regenerateFaces(); this.rebuildModel(); this.save(); this.toast('Using built-in skin'); }

  // ---------------------------------------------------------------- webcam
  async toggleCamera() { if (this.tracker.running) this.stopCamera(); else this.startCamera(); }
  async startCamera() {
    try {
      this.status('Starting webcam…', 'warn');
      await this.trackerReady;
      const p = this.settings.perf;
      await this.tracker.start(this.settings.tracking.deviceId, { fps: p.cameraFps, res: p.cameraRes });
      const cam = this.tracker.cameraInfo;
      if (cam && p.cameraFps > 30 && cam.fps && cam.fps < p.cameraFps - 1) {
        this.toast(`Your webcam is running at ${Math.round(cam.fps)} fps. It doesn't offer ${p.cameraFps} fps at this resolution`);
      }
      this.camButton.name('■ Stop webcam');
      this.settings.tracking.autoStart = true; this.save();
      this.applyScene();
      const cams = await FaceTracker.cameras();
      const opts = { 'Default camera': '' };
      cams.forEach((c, i) => { opts[c.label || `Camera ${i + 1}`] = c.deviceId; });
      this.deviceCtrl.options(opts);
      return true;
    } catch (e) {
      console.error(e);
      const msg = e.name === 'NotAllowedError' ? 'Webcam permission was denied. Allow camera access in the address bar.' : `Webcam error: ${e.message}`;
      this.status(msg, 'err');
      return false;
    }
  }
  /** The camera was switched off from outside (Windows, another app): keep trying to get it back. */
  async reconnectCamera() {
    if (this.reconnecting) return;
    this.reconnecting = true;
    this.tracker.stop();
    this.toast('The webcam was switched off by Windows or another app. Reconnecting…', true);
    while (this.settings.tracking.autoStart && !this.tracker.running) {
      await new Promise((r) => setTimeout(r, 2000));
      if (!this.settings.tracking.autoStart || this.tracker.running) break;   // stopped or restarted by hand
      if (await this.startCamera()) { this.toast('Webcam reconnected'); break; }
    }
    this.reconnecting = false;
  }
  stopCamera() {
    this.tracker.stop();
    this.filter.reset();
    this.armFilter.reset();
    this.settings.tracking.autoStart = false; this.save();
    this.camButton.name('▶ Start webcam');
    this.applyScene();
    this.status('Webcam stopped', 'warn');
  }
  // ---------------------------------------------------------------- microphone
  toggleMic() { if (this.mic.running) this.stopMic(); else this.startMic(); }
  async startMic() {
    try {
      const a = this.settings.audio;
      await this.mic.start(a.deviceId, a.noiseSuppression);
      a.autoStart = true; this.save();
      this.micButton.name('■ Stop microphone');
      this.applyScene();
      const mics = await Mic.devices();
      const opts = { 'Default microphone': '' };
      mics.forEach((m, i) => { opts[m.label || `Microphone ${i + 1}`] = m.deviceId; });
      this.micDeviceCtrl.options(opts);
      if (this.mic.suspended) this.toast('Click anywhere on the page to switch the mic on');
    } catch (e) {
      console.error(e);
      this.toast(e.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow it in the address bar.' : `Microphone error: ${e.message}`, true);
    }
  }
  stopMic() {
    this.mic.stop();
    this.settings.audio.autoStart = false; this.save();
    this.micButton.name('▶ Start microphone');
    this.applyScene();
  }
  /** Mouth level from the mic, the face tracker, or a combination of the two. */
  updateMouth(pose, now, dt) {
    const a = this.settings.audio;
    const micOn = this.mic.running && !this.mic.suspended;
    const faceOn = this.tracker.running && !!this.tracker.raw;   // a face is actually visible
    const mic = micOn ? this.gate.update(this.mic.levelDb(), a, now, dt) : 0;
    const face = faceOn ? this.faceGate.update(this.tracker.raw.jaw, a, now, dt) : 0;
    const micT = micOn ? this.gate.talk : 0, faceT = faceOn ? this.faceGate.talk : 0;
    let level = 0, talk = 0;
    if (a.source === 'mic') { level = mic; talk = micT; }
    else if (a.source === 'face') { level = face; talk = faceT; }
    else if (a.source === 'either') { level = Math.max(mic, face); talk = Math.max(micT, faceT); }
    else if (micOn && faceOn) { level = Math.min(mic, face); talk = Math.min(micT, faceT); }   // both must agree
    else { level = micOn ? mic : face; talk = micOn ? micT : faceT; }   // only one available: use it
    pose.mouthLevel = level;
    pose.talk = talk;
    this.drawMouthMeter(level, this.mic.running, this.tracker.running);
  }
  drawMouthMeter(level, micRunning, faceRunning) {
    const a = this.settings.audio, el = $('mic');
    const showMic = micRunning && a.source !== 'face', showFace = faceRunning && a.source !== 'mic';
    el.style.display = showMic || showFace ? 'block' : 'none';
    if (!showMic && !showFace) return;
    const clamp = (v) => `${Math.max(0, Math.min(100, v))}%`;
    const set = (name, show, value, quiet, loud) => {
      const row = el.querySelector(`[data-m="${name}"]`);
      row.style.display = show ? 'flex' : 'none';
      if (!show) return;
      row.querySelector('.fill').style.width = clamp(value);
      row.querySelector('.tick.quiet').style.left = clamp(quiet);
      row.querySelector('.tick.loud').style.left = clamp(loud);
    };
    const db = (v) => ((v + 80) / 80) * 100;
    set('mic', showMic, db(this.gate.db), db(a.quietDb), db(a.loudDb));
    set('face', showFace, this.faceGate.jaw * 100, a.faceQuiet * 100, a.faceLoud * 100);
    const label = this.mic.suspended && showMic ? 'click page to enable mic' : ['closed', 'talking', 'loud'][level];
    if (label !== this._micLabel) { $('mic-state').textContent = label; this._micLabel = label; }
  }

  /** Load / unload the body tracker to match the arm settings. */
  async applyArms() {
    const a = this.settings.arms;
    try {
      if (a.enabled) this.status(`Loading arm tracking (${a.quality})…`, 'warn');
      await this.tracker.setPose(a.enabled ? a.quality : null);
      if (!a.enabled) this.armFilter.reset();
      if (a.enabled && !this.tracker.running) this.status('Ready. Open “Face tracking” and press Start webcam.', 'warn');
    } catch (e) {
      console.error(e);
      this.toast(`Arm tracking failed to load: ${e.message}`, true);
    }
  }

  drawPreview(pose) {
    const tr = this.settings.tracking;
    if (!tr.showPreview) return;
    const t = this.tracker;
    const lost = !t.landmarks;
    drawOverlay($('overlay'), t.video, lost ? t.lastLandmarks : t.landmarks, { style: tr.overlay, lost });
    if (this.settings.arms.enabled && tr.overlay !== 'off') {
      drawBody($('overlay'), t.poseImage, { minVisibility: this.settings.arms.minVisibility, arms: pose.arms, mirror: tr.mirror });
    }
    const deg = (r) => `${Math.round((r * 180) / Math.PI)}°`;
    const tag = $('preview-tag');
    const text = !lost
      ? `● tracking  ·  turn ${deg(pose.headYaw)}  nod ${deg(pose.headPitch)}  tilt ${deg(pose.headRoll)}${pose.blinkL || pose.blinkR ? '  ·  blink' : ''}`
      : pose.lost ? '◌ face lost: holding pose' : '◌ no face';
    if (tag.textContent !== text) tag.textContent = text;
    tag.classList.toggle('lost', lost);
  }

  calibrate() {
    const r = this.tracker.raw;
    if (!r) return this.toast('Start the webcam and face the camera first', true);
    this.settings.tracking.neutral = { yaw: r.yaw, pitch: r.pitch, roll: r.roll, x: r.x, y: r.y };
    this.save();
    this.toast('Calibrated: this is now your neutral pose');
  }

  // ---------------------------------------------------------------- settings files
  async exportSettings() {
    const out = { settings: this.settings, skin: this.skin.dataURL, cape: this.cape?.dataURL ?? null };
    // Include an uploaded background if it's a reasonable size.
    if (this.bg.blob && this.bg.blob.size <= 20e6) {
      out.background = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(this.bg.blob); });
    }
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'minecraft-vtuber-settings.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  importSettings() { $('file-settings').click(); }
  async applyImported(file) {
    try {
      const json = JSON.parse(await file.text());
      const imported = mergeImported(json.settings ?? json);
      Object.assign(this.settings, imported);
      if (json.skin) {
        const { loadImage, prepareSkin } = await import('./skin.js');
        this.skin = prepareSkin(await loadImage(json.skin));
        storeSkin(this.skin.dataURL);
      }
      if ('cape' in json) storeCape(json.cape || null);
      if (json.background) {
        const blob = await (await fetch(json.background)).blob();
        await saveBackgroundFile(blob);
        if (this.serverSync) await uploadBackground(blob).catch(() => {});
      }
      this.saveAndReload();
    } catch (e) { this.toast(`Could not import: ${e.message}`, true); }
  }
  resetAll() {
    if (!confirm('Reset all settings to defaults? (Your skin is kept.)')) return;
    this.settings = DEFAULTS();
    this.saveAndReload();
  }
  saveAndReload() {
    localStorage.setItem('mcvt.settings.v1', JSON.stringify(this.settings));
    sessionStorage.setItem('mcvt.preferLocal', '1');   // this copy is newer than the server's
    location.reload();
  }

  // ---------------------------------------------------------------- input & HUD
  setupInput() {
    $('file-skin').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) this.loadSkinFile(f); e.target.value = ''; });
    $('file-cape').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) this.loadCapeFile(f); e.target.value = ''; });
    $('file-settings').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) this.applyImported(f); e.target.value = ''; });
    $('file-bg').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) this.setBackgroundFile(f); e.target.value = ''; });
    let depth = 0;
    window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; $('drop').classList.add('show'); });
    window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').classList.remove('show'); } });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault(); depth = 0; $('drop').classList.remove('show');
      const f = e.dataTransfer.files[0];
      if (f) this.loadImageFile(f);
    });
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('hide-ui');
      if (e.key === 'c' || e.key === 'C') this.calibrate();
    });
  }
  status(text, level = 'ok', quiet = false) {
    if (quiet && this._statusText === text) return;
    this._statusText = text;
    $('status-text').textContent = text;
    $('status').className = `hud ${level}`;
  }
  toast(text, error = false) {
    const t = $('toast');
    t.textContent = text;
    t.style.color = error ? '#ff8c96' : '';
    t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }
}

const app = new App();
window.app = app;
app.init().catch((e) => { console.error(e); document.getElementById('status-text').textContent = `Error: ${e.message}`; });
