// Settings panel (lil-gui). Every change writes into app.settings and calls back into the app.
import GUI from 'lil-gui';
import { POSES } from './poses.js';

export function buildGui(app) {
  const s = app.settings;
  const touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
  const gui = new GUI({ title: touch ? 'MC Skin VTuber Studio' : 'MC Skin VTuber Studio  ·  H to hide', width: 320 });
  // Small screens: start with the panel collapsed (tap its title to open). Rebuilds keep its state.
  if (!app.gui && matchMedia('(max-width: 600px)').matches) gui.close();
  const rebuild = () => { app.rebuildModel(); app.save(); };
  const relight = () => { app.applyLighting(); app.save(); };
  const rescene = () => { app.applyScene(); app.save(); };
  const save = () => app.save();


  // ---- Inputs (webcam and microphone)
  const fIn = gui.addFolder('Inputs');
  const restartCam = () => { save(); if (app.tracker.running) app.startCamera(); };
  app.deviceCtrl = fIn.add(s.tracking, 'deviceId', app.camOptions || { 'Default camera': '' }).name('Camera').onChange(restartCam);
  fIn.add(s.perf, 'cameraFps', { '30 fps': 30, '60 fps (if your webcam supports it)': 60 }).name('Webcam frame rate').onChange(restartCam);
  fIn.add(s.perf, 'cameraRes', { '640×480 (faster)': '480p', '1280×720': '720p' }).name('Webcam resolution').onChange(restartCam);
  app.micDeviceCtrl = fIn.add(s.audio, 'deviceId', app.micOptions || { 'Default microphone': '' }).name('Microphone').onChange(() => { save(); if (app.mic.running) app.startMic(); });
  app.micButton = fIn.add({ toggle: () => app.toggleMic() }, 'toggle').name(app.mic.running ? 'Stop microphone' : 'Start microphone');
  fIn.add(s.audio, 'noiseSuppression').name('Noise suppression').onChange(() => { save(); if (app.mic.running) app.startMic(); });

  // ---- Skin
  const fSkin = gui.addFolder('Skin');
  fSkin.add({ upload: () => app.pickSkinFile() }, 'upload').name('Upload skin PNG…');
  fSkin.add(s.skin, 'arms', { 'Auto-detect': 'auto', 'Classic (4px)': 'classic', 'Slim (3px)': 'slim' }).name('Arm width').onChange(rebuild);
  fSkin.add({ reset: () => app.resetSkin() }, 'reset').name('Use default skin');

  // ---- Cape
  const fCape = gui.addFolder('Cape');
  fCape.add({ open: () => app.capePicker.toggle(true) }, 'open').name('🧥 Choose cape…');
  fCape.add({ upload: () => app.pickCapeFile() }, 'upload').name('📁 Upload cape PNG…');
  fCape.add(s.cape, 'name').name('Wearing').disable().listen();
  fCape.add(s.cape, 'show').name('Show cape').onChange(save);
  fCape.add(s.cape, 'tilt', 0, 30, 0.5).name('Hang angle (°)').onChange(save);
  fCape.add(s.cape, 'thickness', 0, 2, 0.05).name('Thickness (px)').onChange(save);
  fCape.add(s.cape, 'physics', 0, 3, 0.05).name('Swing (0 = stiff)').onChange(save);
  fCape.add({ remove: () => app.removeCape() }, 'remove').name('Remove cape');

  // ---- Model
  const fModel = gui.addFolder('Model');
  fModel.add(s.model, 'voxelSize', 0.3, 1, 0.01).name('Voxel size').onFinishChange(rebuild).onChange(() => app.rebuildModel());
  fModel.add(s.model, 'showOuter').name('Outer layer (hat/jacket)').onChange(rebuild);
  fModel.add(s.model, 'outerStyle', { '3D voxels': 'voxel', 'Flat (vanilla)': 'flat' }).name('Outer layer style').onChange(rebuild);
  fModel.add(s.model, 'outerThickness', 0.25, 2, 0.05).name('Outer layer depth').onChange(() => app.rebuildModel()).onFinishChange(rebuild);
  fModel.add(s.model, 'shading', { 'Lit': 'lit', 'Unlit (flat colours)': 'unlit' }).name('Shading').onChange(rebuild);
  fModel.add(s.model, 'roughness', 0, 1, 0.01).name('Surface roughness').onChange(rebuild);
  fModel.add(s.model, 'showLegs').name('Show legs').onChange(rebuild);
  fModel.add(s.model, 'elbows').name('Bendable elbows').onChange(rebuild);
  fModel.add(s.model, 'elbowRow', 1, 10, 1).name('Elbow joint row (0 = shoulder)').onChange(rebuild);
  fModel.add(s.model, 'hair').name('Hair motion (head outer layer)').onChange(rebuild);
  fModel.add(s.model, 'hairAmount', 0, 3, 0.05).name('Hair motion amount').onChange(save);
  fModel.add(s.model, 'scale', 0.3, 3, 0.01).name('Model scale').onChange(rebuild);

  // ---- Faces
  const fFace = gui.addFolder('Expressions (faces)');
  fFace.add({ open: () => app.studio.toggle(true) }, 'open').name('Open face designer');
  app.rigCtrls = [fFace.add(s.face.rig, 'useEyes').name('Use designed eyes').onChange(save), fFace.add(s.face.rig, 'useMouth').name('Use designed mouth').onChange(save)];
  fFace.add({ open: () => app.editor.toggle(true) }, 'open').name('Simple face editor (paints the skin)');

  // ---- Nametag
  const fTag = gui.addFolder('Nametag');
  fTag.add(s.nametag, 'enabled').name('Show nametag').onChange(save);
  fTag.add(s.nametag, 'text').name('Name').onChange(save);
  fTag.add(s.nametag, 'mode', {
    'Static (billboard)': 'static',
    'Rotate (follow head yaw)': 'rotate',
    'Flat 3D (attached to head)': 'flat3d',
  }).name('Attach mode').onChange(save);
  fTag.add(s.nametag, 'font', { 'Minecraft': 'minecraft', 'Clean': 'clean' }).name('Font').onChange(save);
  fTag.add(s.nametag, 'scale', 0.3, 3, 0.05).name('Size').onChange(save);
  fTag.add(s.nametag, 'offsetY', 0, 24, 0.5).name('Height above head').onChange(save);
  fTag.add(s.nametag, 'fontSize', 16, 128, 1).name('Text sharpness').onChange(save);
  fTag.addColor(s.nametag, 'color').name('Text colour').onChange(save);
  fTag.addColor(s.nametag, 'bgColor').name('Background colour').onChange(save);
  fTag.add(s.nametag, 'bgAlpha', 0, 1, 0.01).name('Background opacity').onChange(save);
  fTag.add(s.nametag, 'shadow').name('Text drop shadow').onChange(save);
  fTag.close();

  const fMic = gui.addFolder('Mouth (mic + face)');
  fMic.add(s.audio, 'mouthOff').name('Disable mouth').onChange(save);
  fMic.add(s.audio, 'source', {
    'Mic or face (either opens it)': 'either',
    'Mic and face must agree': 'both',
    'Microphone only': 'mic',
    'Face tracking only': 'face',
  }).name('Mouth source').onChange(save);
  fMic.add(s.audio, 'gain', -20, 30, 0.5).name('Mic boost (dB)').onChange(save);
  fMic.add(s.audio, 'quietDb', -90, -5, 0.5).name('Talking threshold (dB)').onChange(save);
  fMic.add(s.audio, 'loudDb', -80, 0, 0.5).name('Loud threshold (dB)').onChange(save);
  fMic.add(s.audio, 'faceQuiet', 0.02, 0.9, 0.01).name('Face: talking threshold').onChange(save);
  fMic.add(s.audio, 'faceLoud', 0.05, 1, 0.01).name('Face: wide-open threshold').onChange(save);
  fMic.add(s.audio, 'holdMs', 0, 500, 10).name('Keep mouth open (ms)').onChange(save);

  // ---- Tracking
  const fTrack = gui.addFolder('Face tracking');
  fTrack.add(s.tracking, 'showPreview').name('Show webcam preview').onChange(() => { app.applyScene(); save(); });
  fTrack.add(s.tracking, 'overlay', { 'Face outline': 'contours', 'Full mesh': 'mesh', 'Points': 'points', 'Off': 'off' }).name('Tracking overlay').onChange(save);
  fTrack.add(s.tracking, 'previewSize', { Small: 'small', Medium: 'medium', Large: 'large' }).name('Preview size').onChange(() => { app.applyScene(); save(); });
  fTrack.add(s.tracking, 'previewOnStream').name('Keep preview when UI hidden').onChange(() => { app.applyScene(); save(); });
  fTrack.add(s.tracking, 'mirror').name('Mirror (like a mirror)').onChange(save);
  fTrack.add(s.tracking, 'smoothing', 0, 0.95, 0.01).name('Smoothing').onChange(save);
  fTrack.add(s.tracking, 'headSensitivity', 0.2, 2.5, 0.05).name('Head sensitivity').onChange(save);
  fTrack.add(s.tracking, 'maxSpeed', 1, 20, 0.5).name('Max head turn speed').onChange(save);
  fTrack.add(s.tracking, 'returnAfter', 0, 30, 0.5).name('Face lost: re-centre after (s, 0 = never)').onChange(save);
  fTrack.add(s.tracking, 'pitchInvert').name('Invert nod').onChange(save);
  fTrack.add(s.tracking, 'bodyFollow', 0, 0.8, 0.01).name('Body follows head').onChange(save);
  fTrack.add(s.tracking, 'lean', 0, 3, 0.05).name('Lean amount').onChange(save);
  fTrack.add(s.tracking, 'blinkThreshold', 0.1, 0.9, 0.01).name('Blink threshold').onChange(save);
  const winksCtrl = fTrack.add(s.tracking, 'winks').name('Separate eyes (winks)').onChange(save);
  fTrack.add(s.tracking, 'autoBlink').name('Auto-blink').onChange(save);
  fTrack.add(s.tracking, 'detectBlinks').name('Detect my blinks').onChange(save);

  // ---- Arms
  const fArms = gui.addFolder('Arm & hand tracking');
  const reArms = () => { save(); app.applyArms(); };
  fArms.add(s.arms, 'enabled').name('Track arms').onChange(reArms);
  fArms.add(s.arms, 'quality', { 'Lite (fast)': 'lite', 'Full (more accurate)': 'full' }).name('Body tracker').onChange(reArms);
  fArms.add(s.arms, 'aim', { 'Shoulder -> wrist': 'wrist', 'Shoulder -> elbow': 'elbow' }).name('No elbows: arm points at').onChange(save);
  fArms.add(s.arms, 'handTwist').name('Hand rotation twists arm').onChange(save);
  fArms.add(s.arms, 'twistAmount', 0, 1.5, 0.05).name('Twist amount').onChange(save);
  fArms.add(s.arms, 'twistOffset', -180, 180, 5).name('Hand twist offset (°)').onChange(save);
  fArms.add(s.arms, 'depth', 0, 1.5, 0.05).name('Forward/back reach').onChange(save);
  fArms.add(s.arms, 'smoothing', 0, 0.95, 0.01).name('Arm smoothing').onChange(save);
  fArms.add(s.arms, 'minVisibility', 0.2, 0.95, 0.01).name('Visibility needed').onChange(save);
  fArms.close();

  // ---- Preset poses
  const fPoses = gui.addFolder('Preset poses');
  const poseButtons = POSES.map((p) => fPoses.add({ go: () => app.togglePose(p.id) }, 'go'));
  app.updatePoseButtons = () => poseButtons.forEach((c, i) => {
    const p = POSES[i], key = s.poses.keys[p.id];
    c.name(`${app.poses.active === p.id ? 'Stop: ' : ''}${p.label}${key ? `  [${key.toUpperCase()}]` : ''}`);
  });
  const fKeys = fPoses.addFolder('Change keys (H and C are taken)');
  for (const p of POSES) {
    const ctrl = fKeys.add(s.poses.keys, p.id).name(p.label).onFinishChange((v) => {
      let k = String(v ?? '').trim().slice(-1).toLowerCase();
      if (k === 'h' || k === 'c') { app.toast(`${k.toUpperCase()} is already used (H hides the panel, C calibrates)`, true); k = ''; }
      s.poses.keys[p.id] = k;
      ctrl.updateDisplay(); app.updatePoseButtons(); save();
    });
  }
  app.updatePoseButtons();

  // ---- Animation
  const fAnim = gui.addFolder('Idle animation');
  fAnim.add(s.animation, 'breathing', 0, 3, 0.05).name('Breathing').onChange(save);
  fAnim.add(s.animation, 'idleSway', 0, 3, 0.05).name('Arm sway').onChange(save);
  fAnim.add(s.animation, 'talkBob', 0, 3, 0.05).name('Talking head bob').onChange(save);
  fAnim.add(s.animation, 'elbowBend', 0, 120, 1).name('Resting elbow bend (°)').onChange(save);
  fAnim.close();

  // ---- Lighting
  const fLight = gui.addFolder('Lighting');
  fLight.add(s.lighting, 'exposure', 0.2, 2.5, 0.01).name('Exposure').onChange(relight);
  fLight.addColor(s.lighting, 'ambientColor').name('Ambient colour').onChange(relight);
  fLight.add(s.lighting, 'ambientIntensity', 0, 3, 0.01).name('Ambient intensity').onChange(relight);
  fLight.addColor(s.lighting, 'skyColor').name('Sky colour').onChange(relight);
  fLight.addColor(s.lighting, 'groundColor').name('Ground bounce colour').onChange(relight);
  fLight.add(s.lighting, 'hemiIntensity', 0, 3, 0.01).name('Sky/ground intensity').onChange(relight);
  fLight.add(s.lighting, 'shadows').name('Shadows').onChange(relight);
  fLight.add(s.lighting, 'shadowStrength', 0, 1, 0.01).name('Shadow strength').onChange(relight);
  fLight.add(s.lighting, 'showHelpers').name('Show light positions').onChange(relight);
  fLight.add({ add: () => addLight('directional') }, 'add').name('+ Add directional light');
  fLight.add({ add: () => addLight('point') }, 'add').name('+ Add point light');
  const lightFolders = [];
  function addLight(type) {
    s.lighting.lights.push({ name: `${type === 'point' ? 'Point' : 'Directional'} light ${s.lighting.lights.length + 1}`, type, color: '#ffffff', intensity: type === 'point' ? 1.5 : 1, x: 20, y: 30, z: 30, castShadow: false, range: 0 });
    relight(); renderLights();
  }
  function renderLights() {
    while (lightFolders.length) lightFolders.pop().destroy();
    s.lighting.lights.forEach((l, i) => {
      if (l.enabled === undefined) l.enabled = true;
      const f = fLight.addFolder(`Light: ${l.name}`);
      lightFolders.push(f);
      f.add(l, 'enabled').name('On').onChange(relight);
      f.addColor(l, 'color').name('Colour').onChange(relight);
      f.add(l, 'intensity', 0, 6, 0.01).name('Intensity').onChange(relight);
      f.add(l, 'x', -100, 100, 0.5).name('Position X (left/right)').onChange(relight);
      f.add(l, 'y', -20, 120, 0.5).name('Position Y (height)').onChange(relight);
      f.add(l, 'z', -100, 100, 0.5).name('Position Z (front/back)').onChange(relight);
      f.add(l, 'castShadow').name('Casts shadows').onChange(relight);
      if (l.type === 'point') f.add(l, 'range', 0, 200, 1).name('Range (0 = infinite)').onChange(relight);
      f.add({ rm: () => { s.lighting.lights.splice(i, 1); relight(); renderLights(); } }, 'rm').name('Remove light');
      f.close();
    });
  }
  app.renderLights = renderLights;
  renderLights();
  fLight.close();

  // ---- Scene
  const fScene = gui.addFolder('Scene & camera');
  fScene.add(s.scene, 'background', { 'Solid colour': 'color', 'Image / video': 'image', 'Green screen': 'green', 'Transparent': 'transparent' }).name('Background').onChange((v) => { rescene(); if (v === 'image' && !app.bg.hasSource(s.scene)) app.pickBackgroundFile(); });
  fScene.addColor(s.scene, 'bgColor').name('Background colour').onChange(rescene);
  fScene.add({ up: () => app.pickBackgroundFile() }, 'up').name('Upload background image / video…');
  fScene.add(s.scene, 'bgFit', { 'Fill (crop)': 'cover', 'Fit (letterbox)': 'contain', 'Stretch': 'stretch', 'Centre (original size)': 'center', 'Tile': 'tile' }).name('Image fit').onChange(rescene);
  fScene.add(s.scene, 'bgBlur', 0, 30, 0.5).name('Image blur').onChange(rescene);
  fScene.add(s.scene, 'bgDim', 0, 0.9, 0.01).name('Image darken').onChange(rescene);
  fScene.add({ rm: () => app.removeBackground() }, 'rm').name('Remove background image');
  fScene.add(s.scene, 'floor').name('Floor shadow').onChange(rescene);
  fScene.add(s.scene, 'fov', 10, 70, 1).name('Field of view').onChange(rescene);
  fScene.add({ v: () => app.setView('head') }, 'v').name('View: head close-up');
  fScene.add({ v: () => app.setView('upper') }, 'v').name('View: upper body');
  fScene.add({ v: () => app.setView('full') }, 'v').name('View: full body');
  fScene.add(s.scene, 'lockCamera').name('Lock camera (no drag)').onChange(rescene);
  app.followCtrl = fScene.add(s.scene, 'follow').name('Camera follows your face').onChange((v) => {
    if (v) app.anchorFollow(); else s.scene.camera = app.stage.getCamera();
    rescene();
  });
  fScene.close();

  // ---- Performance
  const fPerf = gui.addFolder('Performance');
  const perf = () => { app.applyPerf(); save(); };
  fPerf.add(s.perf, 'showFps').name('Show FPS counter').onChange(perf);
  fPerf.add({ go: () => app.fastPreset() }, 'go').name('Fast preset (slower PCs)');
  fPerf.add(s.perf, 'bodyEvery', { 'Every frame': 1, 'Every 2nd frame': 2, 'Every 3rd frame': 3 }).name('Arm tracking runs').onChange(perf);
  fPerf.add(s.perf, 'renderScale', 0.25, 1, 0.05).name('Render resolution').onChange(perf);
  fPerf.add(s.perf, 'fpsCap', 30, 240, 5).name('Max render FPS').onChange(perf);
  fPerf.add(s.perf, 'shadowSize', { 'Low (512)': 512, 'Medium (1024)': 1024, 'High (2048)': 2048, 'Ultra (4096)': 4096 }).name('Shadow quality').onChange(relight);
  fPerf.close();

  // ---- OBS
  const fObs = gui.addFolder('OBS (Browser Source)');
  const obsInfo = { status: '', url: '' };
  const statusCtrl = fObs.add(obsInfo, 'status').name('Overlays in OBS').disable();
  const urlCtrl = fObs.add(obsInfo, 'url').name('Browser Source URL').disable();
  app.obsStatus = () => {
    const l = app.link;
    if (!l) obsInfo.status = app.hostedObs ? 'off until you copy the overlay URL' : 'needs the local server';
    else if (!l.connected && !app.overlays) obsInfo.status = l.constructor.name === 'Link' ? 'server not reachable' : 'connecting…';
    else if (!app.overlays) obsInfo.status = 'none connected';
    else {
      const how = l.direct === undefined ? '' : l.direct >= app.overlays ? ' (direct)' : ' (relayed, lower frame rate)';
      obsInfo.status = `${app.overlays} connected${how}`;
    }
    obsInfo.url = app.overlayUrl || (app.hostedObs ? '(press Copy overlay URL)' : '(run the local server)');
    statusCtrl.updateDisplay(); urlCtrl.updateDisplay();
  };
  app.obsStatus();
  fObs.add({ copy: () => app.copyOverlayUrl() }, 'copy').name('Copy overlay URL');
  if (app.hostedObs) fObs.add({ x: () => app.newOverlayLink() }, 'x').name('New overlay link (if it leaked)');
  fObs.add(s.obs, 'transparent').name('Transparent background in OBS').onChange(save);
  // The overlay in its own window, on green, for Window Capture (OBS, Discord, Zoom, ...).
  fObs.add({ x: () => window.open('/overlay?green', 'output', 'width=1280,height=720') }, 'x').name('Open output window');

  // ---- Accessibility
  const fA11y = gui.addFolder('Accessibility');
  // Zooms the whole panel (index.html: --ui-scale), so controls grow with their text and stay usable.
  // Clamped: a settings file with a huge size would push the slider (and Reset) off the screen.
  const textSize = () => document.documentElement.style.setProperty('--ui-scale', Math.min(2, Math.max(0.8, +s.accessibility.textSize || 1)));
  fA11y.add(s.accessibility, 'textSize', 0.8, 2, 0.05).name('Text size').onChange(() => { textSize(); save(); });
  textSize();
  // For people with one eye: it drives both of the avatar's eyes, so there are no separate winks to track.
  const oneEye = () => winksCtrl.disable(!!s.accessibility.oneEye);
  fA11y.add(s.accessibility, 'oneEye', { 'Both eyes': '', 'My left eye only': 'left', 'My right eye only': 'right' })
    .name('Eye tracking').onChange(() => { oneEye(); save(); });
  oneEye();

  // ---- Presets
  const fPre = gui.addFolder('Save / load files');
  fPre.add({ x: () => app.exportSettings() }, 'x').name('Export settings file');
  fPre.add({ x: () => app.importSettings() }, 'x').name('Import settings file');
  fPre.add({ x: () => app.resetAll() }, 'x').name('Reset everything');
  fPre.close();

  // Every section starts closed.
  for (const f of gui.foldersRecursive()) f.close();
  addSearch(gui);
  return gui;
}

/** A search box at the top: shows only settings (or whole sections) whose name matches, with their sections open. */
function addSearch(gui) {
  const box = document.createElement('input');
  box.type = 'search'; box.className = 'gui-search'; box.placeholder = 'Search settings…';
  box.setAttribute('aria-label', 'Search settings');
  gui.$children.prepend(box);
  let wasOpen = null;   // which sections were open before searching, to put back when the box is cleared
  // hit: this folder's title (or a parent's) matched, so everything inside shows.
  const filter = (folder, q, hit) => {
    let any = false;
    for (const f of folder.folders) {
      const self = hit || f._title.toLowerCase().includes(q), v = filter(f, q, self) || self;
      f.show(v); f.open(v); any ||= v;
    }
    for (const c of folder.controllers) { const v = hit || c._name.toLowerCase().includes(q); c.show(v); any ||= v; }
    return any;
  };
  box.addEventListener('input', () => {
    const q = box.value.trim().toLowerCase();
    if (q) { wasOpen ||= new Map(gui.foldersRecursive().map((f) => [f, !f._closed])); filter(gui, q, false); return; }
    for (const c of gui.controllersRecursive()) c.show();
    for (const f of gui.foldersRecursive()) f.show().open(wasOpen?.get(f) ?? false);
    wasOpen = null;
  });
}
