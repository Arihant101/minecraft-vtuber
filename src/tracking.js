// Webcam + MediaPipe Face Landmarker -> raw head pose & expression values.
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import * as THREE from 'three';

const WASM = '/node_modules/@mediapipe/tasks-vision/wasm';
const LOCAL_MODEL = '/models/face_landmarker.task';
const REMOTE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export class FaceTracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.stream = null;
    this.lastVideoTime = -1;
    this.raw = null;          // latest measurement
    this.landmarks = null;    // latest face landmarks (normalised image coords)
    this.lastLandmarks = null;
    this.seq = 0;             // increments for every processed video frame
    this.lastSeen = 0;
    this.fps = 0;
    this._frames = 0; this._fpsT = performance.now();
    this._m = new THREE.Matrix4();
    this._e = new THREE.Euler();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  async init() {
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const opts = (path, delegate) => ({
      baseOptions: { modelAssetPath: path, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.4,   // a bit lower than default: keeps tracking at wider angles
      minTrackingConfidence: 0.4,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
    const ok = await fetch(LOCAL_MODEL, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    const model = ok ? LOCAL_MODEL : REMOTE_MODEL;
    try {
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, opts(model, 'GPU'));
    } catch (e) {
      console.warn('GPU delegate failed, using CPU', e);
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, opts(model, 'CPU'));
    }
  }

  async start(deviceId) {
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this._frames = 0; this._fpsT = performance.now();
  }

  stop() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.video.srcObject = null;
    this.raw = null;
    this.landmarks = this.lastLandmarks = null;
  }

  get running() { return !!this.stream; }

  static async cameras() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  }

  /** Call every animation frame. Returns true when a new measurement arrived. */
  poll() {
    const v = this.video;
    if (!this.landmarker || !this.stream || v.readyState < 2 || v.currentTime === this.lastVideoTime) return false;
    this.lastVideoTime = v.currentTime;
    const res = this.landmarker.detectForVideo(v, performance.now());
    this._frames++;
    const now = performance.now();
    if (now - this._fpsT > 1000) { this.fps = (this._frames * 1000) / (now - this._fpsT); this._frames = 0; this._fpsT = now; }

    this.seq++;
    this.landmarks = res.faceLandmarks?.[0] ?? null;
    if (this.landmarks) this.lastLandmarks = this.landmarks;
    if (!res.facialTransformationMatrixes?.length) { this.raw = null; return true; }
    this._m.fromArray(res.facialTransformationMatrixes[0].data);
    this._m.decompose(this._p, this._q, this._s);
    this._e.setFromQuaternion(this._q, 'YXZ');
    const bs = {};
    for (const c of res.faceBlendshapes?.[0]?.categories ?? []) bs[c.categoryName] = c.score;
    this.raw = {
      yaw: this._e.y, pitch: this._e.x, roll: this._e.z,
      x: this._p.x, y: this._p.y, z: this._p.z,            // centimetres-ish, camera space
      blinkL: bs.eyeBlinkLeft ?? 0, blinkR: bs.eyeBlinkRight ?? 0,  // subject's own left/right
      jaw: bs.jawOpen ?? 0,
    };
    this.lastSeen = now;
    return true;
  }
}

/** Turns raw tracker output into a smoothed avatar pose. */
export class PoseFilter {
  constructor() {
    this.pose = { headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, blinkL: false, blinkR: false, mouthLevel: 0, talk: 0, t: 0, lost: false };
    this.reset();
  }

  /** Forget the held pose (e.g. when the webcam is switched off). */
  reset() {
    this.held = null;       // last good target pose, kept while the face is lost
    this.lostSince = 0;
    this.lastRaw = null; this.lastRawT = 0; this.suspect = 0; this.rejected = false; this.lastSeq = -1;
  }

  update(raw, settings, dt, now, seq = 0) {
    const tr = settings.tracking;
    const p = this.pose;
    p.t += dt;

    // At extreme angles MediaPipe sometimes returns one or two wildly wrong poses
    // just before losing the face. Ignore sudden jumps unless they persist.
    if (raw && seq !== this.lastSeq) {
      this.lastSeq = seq;
      const prev = this.lastRaw;
      const jump = prev && now - this.lastRawT < 400 &&
        Math.max(Math.abs(raw.yaw - prev.yaw), Math.abs(raw.pitch - prev.pitch), Math.abs(raw.roll - prev.roll)) > 0.6;
      if (jump && this.suspect < 3) { this.suspect++; this.rejected = true; }
      else { this.suspect = 0; this.rejected = false; this.lastRaw = raw; this.lastRawT = now; }
    }
    const good = raw && !this.rejected ? raw : null;

    let target, returning = false;
    if (good) {
      const n = tr.neutral, k = tr.headSensitivity, m = tr.mirror ? -1 : 1;
      const clamp = (v, a) => Math.max(-a, Math.min(a, v));
      target = {
        headYaw: clamp((good.yaw - n.yaw) * k * m, 1.3),
        headPitch: clamp((good.pitch - n.pitch) * k * (tr.pitchInvert ? -1 : 1), 0.9),
        headRoll: clamp((good.roll - n.roll) * k * m, 0.8),
        lean: clamp(-(good.x - n.x) * 0.012 * tr.lean * m, 0.35),
      };
      this.held = target;
      this.lostSince = 0;
      p.lost = false;
      // Blinks: snap, no smoothing. Mirror swaps which avatar eye responds.
      const th = tr.blinkThreshold;
      let L = good.blinkL > th, R = good.blinkR > th;
      if (!tr.winks) L = R = (good.blinkL + good.blinkR) / 2 > th;
      if (tr.mirror) [L, R] = [R, L];
      p.blinkL = L; p.blinkR = R;
    } else {
      // Face lost: stay where we were (optionally drift back to centre after a while).
      if (!this.lostSince) this.lostSince = now;
      p.lost = !!this.held;
      p.blinkL = p.blinkR = false;
      const ret = tr.returnAfter;
      if (this.held && (ret <= 0 || now - this.lostSince < ret * 1000)) target = this.held;
      else { target = { headYaw: 0, headPitch: 0, headRoll: 0, lean: 0 }; returning = !!this.held; }
    }

    // Frame-rate independent exponential smoothing, plus a turn-speed limit
    // so the head can never snap across in a single frame.
    const sm = Math.min(0.97, tr.smoothing);
    let a = 1 - Math.pow(sm, dt * 60 * 0.5 + 0.0001);
    if (returning) a *= 0.2;
    const maxStep = tr.maxSpeed * dt;
    for (const key of ['headYaw', 'headPitch', 'headRoll', 'lean']) {
      const step = (target[key] - p[key]) * a;
      const lim = key === 'lean' ? maxStep * 0.5 : maxStep;
      p[key] += Math.max(-lim, Math.min(lim, step));
    }
    return p;
  }
}
