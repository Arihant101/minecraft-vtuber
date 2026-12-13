// Downloads the tracking models into models/ so they ship inside the app (run at build time,
// on the developer's machine; the app itself never downloads anything). Skips files already there.
const fs = require('fs');
const path = require('path');

const BASE = 'https://storage.googleapis.com/mediapipe-models';
const MODELS = {
  'face_landmarker.task': `${BASE}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
  'pose_landmarker_lite.task': `${BASE}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
  'pose_landmarker_full.task': `${BASE}/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
};
const DIR = path.join(__dirname, '..', 'models');

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  for (const [name, url] of Object.entries(MODELS)) {
    const file = path.join(DIR, name);
    if (fs.existsSync(file) && fs.statSync(file).size > 0) { console.log(`have ${name}`); continue; }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    fs.writeFileSync(file + '.tmp', Buffer.from(await res.arrayBuffer()));
    fs.renameSync(file + '.tmp', file);
    console.log(`got ${name}`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
