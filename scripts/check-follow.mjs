// node scripts/check-follow.mjs: "Camera follows your face" keeps the camera's place relative to the face as you turn.
import * as THREE from 'three';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The package is CommonJS for Node, so load a .mjs copy of the browser module.
const copy = new URL('./.follow-check.mjs', import.meta.url);
fs.copyFileSync(new URL('../src/scene.js', import.meta.url), copy);
const { headTurn, anchorView, placeView } = await import(copy).finally(() => fs.rmSync(copy));

const near = (a, b, what) => assert.ok(a.distanceTo(b) < 0.01, `${what}: ${a.toArray()} vs ${b.toArray()}`);
const pivot = new THREE.Vector3(0, 24, 0), cam = new THREE.Vector3(3, 28, 40), target = new THREE.Vector3(1, 27, 0);
const start = headTurn({ headYaw: 0.3, headPitch: 0.1 });
const view = anchorView(cam, target, pivot, start);

// Turned on: the camera stays where it was.
const pos = new THREE.Vector3(), tgt = new THREE.Vector3();
placeView(view, pivot, start, pos, tgt);
near(pos, cam, 'camera moved when follow turned on');
near(tgt, target, 'target moved when follow turned on');

// You turn: same distance from the face, and the face sees the camera from the same angle.
const turned = headTurn({ headYaw: -0.8, headPitch: -0.2 });
placeView(view, pivot, turned, pos, tgt);
const face = new THREE.Vector3(0, 4, 4);   // a point on the face, relative to the head pivot
const fromFace = (q, c) => c.clone().sub(face.clone().applyQuaternion(q).add(pivot)).applyQuaternion(q.clone().invert());
near(fromFace(turned, pos), fromFace(start, cam), 'camera did not turn with the face');
console.log('ok: camera follows the face');
