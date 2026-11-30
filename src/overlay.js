// Draws the face-tracking result on top of the webcam preview.
import { FaceLandmarker } from '@mediapipe/tasks-vision';

const F = FaceLandmarker;
const FEATURES = [
  F.FACE_LANDMARKS_FACE_OVAL, F.FACE_LANDMARKS_LIPS,
  F.FACE_LANDMARKS_LEFT_EYE, F.FACE_LANDMARKS_RIGHT_EYE,
  F.FACE_LANDMARKS_LEFT_EYEBROW, F.FACE_LANDMARKS_RIGHT_EYEBROW,
];
const IRISES = [F.FACE_LANDMARKS_LEFT_IRIS, F.FACE_LANDMARKS_RIGHT_IRIS];

function lines(ctx, lm, conns, w, h) {
  ctx.beginPath();
  for (const { start, end } of conns) {
    const a = lm[start], b = lm[end];
    if (!a || !b) continue;
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
  }
  ctx.stroke();
}

/**
 * style: 'mesh' | 'contours' | 'points' | 'off'
 * lost: draw the last known face as an orange "ghost" (pose is being held).
 */
export function drawOverlay(canvas, video, landmarks, { style, lost }) {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  if (!landmarks || style === 'off') return;

  const lw = Math.max(1, w / 320);
  const main = lost ? 'rgba(255,170,80,0.85)' : 'rgba(127,212,196,0.95)';
  const faint = lost ? 'rgba(255,170,80,0.25)' : 'rgba(127,212,196,0.3)';
  ctx.lineJoin = ctx.lineCap = 'round';
  if (lost) ctx.setLineDash([6 * lw, 5 * lw]);

  if (style === 'points') {
    ctx.fillStyle = main;
    for (const p of landmarks) ctx.fillRect(p.x * w - lw / 2, p.y * h - lw / 2, lw * 1.2, lw * 1.2);
  } else {
    if (style === 'mesh') { ctx.strokeStyle = faint; ctx.lineWidth = lw * 0.6; lines(ctx, landmarks, F.FACE_LANDMARKS_TESSELATION, w, h); }
    ctx.strokeStyle = main; ctx.lineWidth = lw * 1.6;
    for (const c of FEATURES) lines(ctx, landmarks, c, w, h);
    ctx.strokeStyle = lost ? main : '#f2c57c';
    for (const c of IRISES) lines(ctx, landmarks, c, w, h);
  }

  // Head direction: from the middle of the face out through the nose tip.
  const nose = landmarks[1], l = landmarks[234], r = landmarks[454];
  if (nose && l && r) {
    const cx = (l.x + r.x) / 2, cy = (l.y + r.y) / 2;
    const dx = (nose.x - cx) * 3, dy = (nose.y - cy) * 3;
    ctx.setLineDash([]);
    ctx.strokeStyle = lost ? main : '#ff5d6c';
    ctx.lineWidth = lw * 2.5;
    ctx.beginPath();
    ctx.moveTo(nose.x * w, nose.y * h);
    ctx.lineTo((nose.x + dx) * w, (nose.y + dy) * h);
    ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath(); ctx.arc((nose.x + dx) * w, (nose.y + dy) * h, lw * 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.setLineDash([]);
}
