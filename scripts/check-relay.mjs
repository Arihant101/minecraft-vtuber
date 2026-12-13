// node scripts/check-relay.mjs: relayed poses are skipped while the model is still.
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The package is CommonJS for Node, so load a .mjs copy of the browser module.
const copy = new URL('./.relay-check.mjs', import.meta.url);
fs.copyFileSync(new URL('../src/relay.js', import.meta.url), copy);
const { CloudLink, poseMoved } = await import(copy).finally(() => fs.rmSync(copy));

const arm = () => ({ q: [0, 0, 0, 1], qe: [0, 0, 0, 1], w: 1, seen: true });
const pose = (o = {}) => ({ type: 'pose', headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, blinkL: false, blinkR: false,
  mouthLevel: 0, talk: 0, arms: { left: arm(), right: arm() }, ...o });

assert.equal(poseMoved(pose(), pose()), false);
assert.equal(poseMoved(pose(), pose({ headYaw: 0.005 })), false);
assert.equal(poseMoved(pose(), pose({ headYaw: 0.05 })), true);
assert.equal(poseMoved(pose(), pose({ blinkL: true })), true);
assert.equal(poseMoved(pose(), pose({ expr: { gx: 0.01 } })), false);
assert.equal(poseMoved(pose({ expr: { gx: 0 } }), pose({ expr: { gx: 0.4 } })), true);
const raised = pose(); raised.arms.right.q = [0.3, 0, 0, 0.95];
assert.equal(poseMoved(pose(), raised), true);
assert.equal(poseMoved(pose(), pose({ arms: { left: arm(), right: null } })), true);

// A link with a fake Supabase client and clock; count the messages it relays.
let now = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
const ch = { on: () => ch, subscribe: () => ch, track: async () => {} };
const link = new CloudLink({ channel: () => ch }, 'k', 'control', () => {});
let sent = 0;
link.connected = true;
link.signal = () => sent++;
const relay = (p, t) => { now = t; link.relayMsg.pose = p; link.flushRelay('pose'); };
relay(pose(), 0);                     assert.equal(sent, 1);
relay(pose(), 500);                   assert.equal(sent, 1, 'still: skipped');
relay(pose({ headYaw: 0.005 }), 1000); assert.equal(sent, 1, 'jitter: skipped');
relay(pose(), 3100);                  assert.equal(sent, 2, 'keep-alive');
relay(pose({ mouthLevel: 1 }), 3600); assert.equal(sent, 3, 'talking: sent');
console.log('ok: relay skips still poses');
