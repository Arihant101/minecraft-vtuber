// Hosted mode (no local server): the control page and the OBS overlay talk directly
// over WebRTC, so everything runs on the user's own PC. PeerJS's free public server
// is only used to introduce the two pages; no tracking data goes through it.
//
// Each browser gets a secret overlay key (mcvt.overlayKey); the OBS URL carries it.
// Each overlay opens two data channels to the control page:
//   live  - unreliable/unordered, for poses and camera moves (latest wins, no lag build-up)
//   state - reliable, for settings, skin, cape and background files
// Same interface as the local-server Link in sync.js: send(msg), connected, onMessage.

const PREFIX = 'mcvt-';
const PEERJS = '/node_modules/peerjs/dist/peerjs.min.js';
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
const LIVE = new Set(['pose', 'camera']);

let loading = null;
function loadPeerJs() {
  if (window.Peer) return Promise.resolve(window.Peer);
  return (loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PEERJS;
    s.onload = () => resolve(window.Peer);
    s.onerror = () => reject(new Error('Could not load the OBS link library'));
    document.head.append(s);
  }));
}

export const isOverlayKey = (k) => typeof k === 'string' && /^[0-9a-f]{32}$/.test(k);

export class PeerLink {
  /** role: 'control' | 'overlay'. key: the shared secret overlay key. */
  constructor(role, key, onMessage) {
    this.role = role;
    this.key = key;
    this.onMessage = onMessage;
    this.connected = false;    // control: signalling up; overlay: linked to the control page
    this.pairs = new Map();    // control: overlay id -> { live, state }
    this.closed = false;
    loadPeerJs().then(() => this.start()).catch((e) => this.onMessage({ type: 'error', message: e.message }));
  }

  start() {
    if (this.closed) return;
    const Peer = window.Peer;
    this.peer = this.role === 'control' ? new Peer(PREFIX + this.key, { config: ICE, debug: 0 }) : new Peer({ config: ICE, debug: 0 });
    this.peer.on('open', () => {
      if (this.role === 'control') { this.connected = true; this.onMessage({ type: 'open' }); this.announce(); }
      else this.dial();
    });
    this.peer.on('connection', (conn) => this.role === 'control' && this.accept(conn));
    this.peer.on('disconnected', () => { if (!this.closed) setTimeout(() => this.peer && !this.peer.destroyed && this.peer.reconnect(), 2000); });
    this.peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') return this.retry();   // control page not open (yet)
      if (e.type === 'unavailable-id') {
        this.onMessage({ type: 'error', message: 'The OBS link is already open in another tab. Close the other tab to use it here.' });
        return this.restart(10000);
      }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) return this.restart(3000);
      console.warn('OBS link:', e.type, e.message);
    });
  }

  restart(delay) {
    this.setConnected(false);
    clearTimeout(this._restartT);
    this._restartT = setTimeout(() => { this.peer?.destroy(); this.peer = null; this.pairs.clear(); this.start(); }, delay);
  }

  setConnected(on) {
    if (this.connected === on) return;
    this.connected = on;
    this.onMessage({ type: on ? 'open' : 'closed' });
  }

  // ---- control page
  accept(conn) {
    const id = conn.metadata?.pair;
    if (!id || (conn.label !== 'live' && conn.label !== 'state')) return conn.close();
    const pair = this.pairs.get(id) || {};
    pair[conn.label] = conn;
    this.pairs.set(id, pair);
    conn.on('open', () => {
      this.announce();
      // A new overlay: send it everything it needs.
      if (conn.label === 'state') this.onMessage({ type: 'join', send: (m) => conn.open && conn.send(m) });
    });
    conn.on('close', () => { if (pair[conn.label] === conn) delete pair[conn.label]; if (!pair.live && !pair.state) this.pairs.delete(id); this.announce(); });
    conn.on('error', () => conn.close());
    // The overlay never sends anything the control page needs; ignore incoming data.
  }

  announce() {
    let count = 0;
    for (const p of this.pairs.values()) if (p.state?.open) count++;
    this.onMessage({ type: 'overlays', count });
  }

  // ---- overlay
  dial() {
    if (this.closed || !this.peer || this.peer.destroyed) return;
    const pair = crypto.randomUUID();
    const target = PREFIX + this.key;
    const live = this.peer.connect(target, { label: 'live', reliable: false, serialization: 'json', metadata: { pair } });
    const state = this.peer.connect(target, { label: 'state', reliable: true, serialization: 'binary', metadata: { pair } });
    this.conns = { live, state };
    const onData = (d) => this.onMessage(d);
    live.on('data', onData);
    state.on('data', onData);
    state.on('open', () => { clearTimeout(this._dialT); this.setConnected(true); });
    const lost = () => { if (this.conns?.state !== state) return; this.conns = null; live.close(); state.close(); this.setConnected(false); this.retry(); };
    state.on('close', lost);
    state.on('error', lost);
    // No answer (control page closed, or the direct link couldn't form): try again.
    clearTimeout(this._dialT);
    this._dialT = setTimeout(() => { if (!state.open) lost(); }, 12000);
  }

  retry() {
    if (this.role !== 'overlay') return;
    clearTimeout(this._retryT);
    this._retryT = setTimeout(() => this.dial(), 2500);
  }

  send(msg) {
    if (this.role !== 'control') return;
    const live = LIVE.has(msg.type);
    for (const p of this.pairs.values()) {
      const c = live ? p.live : p.state;
      if (c?.open) c.send(msg);
    }
  }

  close() {
    this.closed = true;
    clearTimeout(this._restartT); clearTimeout(this._retryT); clearTimeout(this._dialT);
    this.peer?.destroy();
  }
}
