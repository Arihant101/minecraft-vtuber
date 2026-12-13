// node scripts/check-poses.mjs: every built-in pose points the arms where it says.
import * as THREE from 'three';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The package is CommonJS for Node, so load a .mjs copy of the browser module.
const copy = new URL('./.poses-check.mjs', import.meta.url);
fs.copyFileSync(new URL('../src/poses.js', import.meta.url), copy);
const { POSES, aim, PosePlayer } = await import(copy).finally(() => fs.rmSync(copy));

const DOWN = new THREE.Vector3(0, -1, 0);
const q = new THREE.Quaternion(), qe = new THREE.Quaternion();
const close = (a, b, what) => assert.ok(a.distanceTo(b) < 1e-4, `${what}: got ${a.toArray()}, want ${b.toArray()}`);
for (const p of POSES) {
  for (const t of [0, 0.3, 1.7]) {
    const { upper, fore } = p.right(t);
    aim(upper, fore, true, q, qe);
    close(DOWN.clone().applyQuaternion(q), upper.clone().normalize(), `${p.id} upper arm`);
    close(DOWN.clone().applyQuaternion(qe).applyQuaternion(q), fore.clone().normalize(), `${p.id} forearm`);
    aim(upper, fore, false, q, qe);
    assert.ok(Number.isFinite(q.x) && qe.equals(new THREE.Quaternion()), `${p.id} no-elbow arm`);
  }
}
// Switching a pose on, then off, blends in and fully out.
const player = new PosePlayer();
const settings = { tracking: { bodyFollow: 0.3 }, model: { elbows: true } };
const pose = () => ({ headYaw: 0, headRoll: 0, lean: 0, mouthLevel: 0, arms: { left: { q: new THREE.Quaternion(), qe: new THREE.Quaternion(), w: 0 }, right: { q: new THREE.Quaternion(), qe: new THREE.Quaternion(), w: 0 } } });
player.toggle('behindHead');
let p;
for (let i = 0; i < 30; i++) p = player.apply(pose(), settings, 1 / 60, i / 60);
assert.equal(p.arms.left.w, 1); assert.equal(p.arms.right.w, 1); assert.equal(p.mouthLevel, 2);
player.toggle('behindHead');
for (let i = 0; i < 30; i++) p = player.apply(pose(), settings, 1 / 60, i / 60);
assert.equal(p.arms.left.w, 0); assert.equal(p.mouthLevel, 0); assert.equal(player.def, null);
// The tracked pose is the filter's state, reused every frame: a pose must not change it.
const tracked = pose();
player.toggle('wave');
for (let i = 0; i < 60; i++) p = player.apply(tracked, settings, 1 / 60, i / 60);
assert.equal(tracked.headRoll, 0);
assert.ok(Math.abs(p.headRoll + 0.15) < 1e-9, `wave head tilt ${p.headRoll}`);
console.log(`ok: ${POSES.length} poses`);
