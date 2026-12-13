// node scripts/check-face.mjs: face tracking drives the right side and direction of the designed face.
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The package is CommonJS for Node, so load a .mjs copy of the browser module.
const copy = new URL('./.face-check.mjs', import.meta.url);
fs.copyFileSync(new URL('../src/tracking.js', import.meta.url), copy);
const { PoseFilter } = await import(copy).finally(() => fs.rmSync(copy));

const tracking = (mirror) => ({
  mirror, winks: true, detectBlinks: true, blinkThreshold: 0.5, smoothing: 0.6, maxSpeed: 10, headSensitivity: 1,
  pitchInvert: false, lean: 1, returnAfter: 0, neutral: { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0 },
});
// You look to your own left and up, raise your left eyebrow, smile, and half-close your left eye.
const raw = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0, jaw: 0, blinkL: 0.5, blinkR: 0,
  gazeX: 0.3, gazeY: 0.2, browL: 0.3, browR: 0, smile: 0.3 };
const run = (mirror) => {
  const f = new PoseFilter();
  let p;
  for (let i = 0; i < 60; i++) p = f.update(raw, { tracking: tracking(mirror) }, 1 / 60, i * 16, i);
  return p.expr;
};

let p;
// Mirror on (default): like a mirror, your left side shows on the viewer's left = the avatar's right.
let e = run(true);
assert.ok(e.gx < -0.5, `mirrored gaze goes to the viewer's left: ${e.gx}`);
assert.ok(e.gy > 0.3, `gaze up: ${e.gy}`);
assert.ok(e.browR > 0.5 && Math.abs(e.browL) < 0.01, `mirrored brow on the avatar's right: ${e.browL} / ${e.browR}`);
assert.ok(e.lidR > 0.9 && e.lidL < 0.01, `mirrored lid on the avatar's right: ${e.lidL} / ${e.lidR}`);
assert.ok(e.smile > 0.5, `smile: ${e.smile}`);
// Mirror off: your left is the avatar's left.
e = run(false);
assert.ok(e.gx > 0.5, `unmirrored gaze: ${e.gx}`);
assert.ok(e.browL > 0.5 && e.lidL > 0.9, `unmirrored brow / lid on the avatar's left: ${e.browL} / ${e.lidL}`);
// Eyelids stay open at rest: just under the threshold when not calibrated, or at the calibrated resting value.
const lidAt = (blink, neutral = {}) => {
  const f = new PoseFilter(), tr = { ...tracking(true), neutral: { ...tracking(true).neutral, ...neutral } };
  let p;
  for (let i = 0; i < 60; i++) p = f.update({ ...raw, blinkL: blink, blinkR: blink }, { tracking: tr }, 1 / 60, i * 16, i);
  return p.expr.lidL;
};
assert.ok(lidAt(0.3) < 0.01, `uncalibrated resting eyelid 0.3 stays open: ${lidAt(0.3)}`);
assert.ok(lidAt(0.42, { blinkL: 0.42, blinkR: 0.42 }) < 0.01, 'calibrated narrow eyes stay open');
assert.ok(lidAt(0.5, { blinkL: 0.42, blinkR: 0.42 }) > 0.9, 'and still shut at the threshold');
// One-eye tracking (accessibility): the chosen eye drives both avatar eyes, and the other is ignored,
// whatever Mirror and winks are set to.
const one = (oneEye, values, { mirror = true, winks = true, neutral = {} } = {}) => {
  const f = new PoseFilter(), tr = { ...tracking(mirror), winks, neutral: { ...tracking(mirror).neutral, ...neutral } };
  let p;
  for (let i = 0; i < 60; i++) p = f.update({ ...raw, ...values }, { tracking: tr, accessibility: { oneEye } }, 1 / 60, i * 16, i);
  return p;
};
// Left eye open and looking to your left; the right side reads shut and looking the other way.
const eyes = { blinkL: 0, blinkR: 0.9, gazeX: 0, gazeY: 0, gazeLX: 0.4, gazeLY: 0.2, gazeRX: -0.4, gazeRY: -0.2 };
for (const mirror of [true, false]) for (const winks of [true, false]) {
  const opts = { mirror, winks }, at = `mirror ${mirror}, winks ${winks}`;
  p = one('left', eyes, opts);
  assert.deepEqual([p.blinkL, p.blinkR], [false, false], `open left eye keeps both open (${at})`);
  assert.ok(p.expr.lidL < 0.01 && p.expr.lidR < 0.01, `lids open (${at})`);
  assert.ok(p.expr.gx * (mirror ? -1 : 1) > 0.5 && p.expr.gy > 0.3, `gaze from the left eye (${at})`);
  p = one('right', eyes, opts);
  assert.deepEqual([p.blinkL, p.blinkR], [true, true], `shut right eye closes both (${at})`);
  assert.ok(p.expr.lidL > 0.9 && p.expr.lidR > 0.9, `lids shut (${at})`);
  assert.ok(p.expr.gx * (mirror ? -1 : 1) < -0.5 && p.expr.gy < -0.3, `gaze from the right eye (${at})`);
}
// Calibration uses the chosen eye's resting values; an older calibration without per-eye gaze still works.
p = one('left', eyes, { neutral: { blinkL: 0, blinkR: 0.9, gazeLX: 0.4, gazeLY: 0.2 } });
assert.ok(Math.abs(p.expr.gx) < 0.01 && Math.abs(p.expr.gy) < 0.01, 'calibrated resting gaze is centred');
p = one('left', eyes, { neutral: { gazeX: 0.4, gazeY: 0.2 } });
assert.ok(Math.abs(p.expr.gx) < 0.01 && Math.abs(p.expr.gy) < 0.01, 'older calibration falls back to the two-eye gaze');
console.log('ok: face tracking sides and directions');
