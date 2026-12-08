# Minecraft VTuber Engine

Webcam face and arm tracking that drives a 3D voxel model built from any Minecraft skin.

## Images
<img width="92" height="80" alt="image" src="https://github.com/user-attachments/assets/fd60c484-dc3f-41b7-8514-1bd04814c425" />
<img width="120" height="80" alt="image" src="https://github.com/user-attachments/assets/eafa9cbd-6fe8-44a0-8ac4-7f2d9d412561" />
<img width="60" height="80" alt="image" src="https://github.com/user-attachments/assets/b40a3961-f3f7-4953-ab58-ebafadf1cfad" />
<img width="120" height="80" alt="image" src="https://github.com/user-attachments/assets/14dfa413-58ae-456d-98e7-da8efba5872e" />
<img width="120" height="80" alt="image" src="https://github.com/user-attachments/assets/0592ae00-1aea-41c3-95f1-8f397b822f93" />



<img width="2529" height="1350" alt="image" src="https://github.com/user-attachments/assets/a177f481-4ecb-45d1-bc90-542a954ee5c8" />




## Installation

### Requirements
- **[Node.js](https://nodejs.org/) 18 or newer.** It's used only to install the libraries and run a small local web server. Choose the LTS installer, and check it worked with `node --version`.
- **Google Chrome or Microsoft Edge.** Other browsers haven't been tested.
- **A webcam.** A **microphone** is optional, for mouth movement.
- **An internet connection for the first run**, to download the libraries and, unless you download them yourself (see below), the tracking models.

### Steps
1. **Get the code.** Clone the repository, or download it as a ZIP and extract it somewhere, for example `Documents\Minecraft VTuber`.
   ```
   git clone <repository-url> "Minecraft VTuber"
   cd "Minecraft VTuber"
   ```
2. **Install the libraries** (three.js, MediaPipe and lil-gui go into `node_modules/`):
   ```
   npm install
   ```
   On Windows you can skip this step, because `start.bat` runs it automatically every time it starts.
3. **Optional: download the tracking models for offline use.** Without them the app downloads the models from Google each time it starts. Run these from the project folder:
   ```
   mkdir models
   curl -L -o models/face_landmarker.task https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
   curl -L -o models/pose_landmarker_lite.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
   curl -L -o models/pose_landmarker_full.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task
   ```
   In Windows PowerShell, the default on Windows 10 and 11, type `curl.exe` instead of `curl`; there, `curl` runs a different command. Command Prompt, macOS and Linux use `curl` as shown.

### Running it
- **Windows:** double-click **`start.bat`**. It starts the server and opens the app in its own Chrome or Edge window. That window keeps running at full speed when a fullscreen game covers it (see *Fullscreen games* below). It uses its own browser profile, stored in `data/browser`, so the first time it asks again for camera and mic permission.
- **Any system:** run `npm start`, then open http://localhost:8417.

Keep the terminal window open while you use the app, and press Ctrl+C in it to stop. The first time you start the webcam and microphone, the browser asks for permission. Click **Allow**.

You must open the page through the server. Opening `index.html` directly won't work, because browsers only allow webcam access on `localhost` or `https`.

### Updating
Pull or download the new version, run `npm install` again, then restart. Your settings, skin, painted faces and background are stored in the browser, so they're kept.

### Troubleshooting
- **`EADDRINUSE` error when starting:** another copy is probably already running, so close that terminal window. Or use a different port: `PORT=9000 npm start` (macOS/Linux) or `set PORT=9000 && npm start` (Windows Command Prompt).
- **Webcam permission denied:** click the camera icon in the address bar, allow the camera and the microphone, then reload.
- **Webcam is black or won't start:** another app (OBS, Discord, Zoom, Teams) may be using it. Close that app, or in OBS use the browser window instead of capturing the webcam directly.
- **"Face tracking failed to load":** you're offline and the models aren't in `models/`. Connect to the internet once, or download them (step 3).
- **Fullscreen games (e.g. Minecraft) stop the tracking:** when a window is covered, Windows tells the browser it's hidden, and the browser slows down or pauses that page, including the webcam. Open the app with `start.bat`, whose window is launched with that turned off. If you open the app in a normal browser tab instead, put it on a second monitor, or play in windowed or borderless mode. If Windows or another app does switch the webcam off, the app reconnects to it by itself.
- **Low FPS:** see *Performance* under *Using it*, and make sure hardware acceleration is on in your browser settings.

## Using it
- **Skin:** drag a skin PNG onto the page, use *Upload skin PNG*, or type a username and click *Load skin from username*. 64×64, legacy 64×32 and HD skins all work. Slim arms are detected automatically.
- **Cape:** *Cape → Choose cape…* opens a menu of the official capes (Migrator, Vanilla, MINECON, Mojang and more) with previews and a search box. *Upload cape PNG…* uses your own: 64×32 (vanilla layout) and HD multiples, 46×22 (OptiFine) and 22×17 all work. *Hang angle* and *Swing* control how the cape sits and how much it swings when you turn. Official capes are downloaded from Mojang's servers when you first pick or preview them and cached in `data/capes/` (only capes on the list are downloaded, so the cache stays small); the list also picks up new capes from MineSkin's catalog, and any cape that can't be downloaded is hidden. Dropping a cape PNG onto the page works for 46×22 and 22×17 capes; a 64×32 cape is the same size as an old-style skin, so it loads as a skin. Use *Upload cape PNG…* for those.
- **Nametag:** *Nametag → Show nametag* puts a Minecraft-style name above the head. It shows your *Minecraft username* from the Skin section (or "Player" if that is empty); type something into *Override text* to show a different name. *Font* switches between a Minecraft-style pixel font (Monocraft) and a clean font. *Attach mode* chooses whether it always faces the camera, turns with the head, or is fixed to the head in 3D. *Text sharpness* only changes how crisp the text is, not its size (use *Size* for that).
- **Tracking:** *Face tracking → Start webcam*, look straight at the camera, then click *Calibrate* (or press **C**). The webcam preview shows what the tracker sees: white dots along your face outline, eyes, brows and lips, and a red arrow for head direction. The dots turn orange while the face is lost.
- **Arms & hands:** the arms have a fake elbow (*Model → Bendable elbows*). One pixel row of the arm stretches over the bend, and *Elbow joint row* picks which row. Body tracking aims the upper arm from your shoulder to your elbow and bends the forearm toward your wrist. Rotating your hand twists the forearm. With elbows off, the whole arm is one rigid block pointing at your wrist. When an arm leaves the frame it eases back to its idle pose, so sit far enough back that your arms are visible if you want to use them. Tracked arms are drawn in blue on the webcam preview.
- **Losing the face** (for example, turning too far): the model holds its last pose until tracking comes back, then turns smoothly back. One-frame tracking glitches are ignored, and *Max head turn speed* limits how fast the head can move. Set *Face lost: re-centre after* if you'd rather it drift back to centre after some seconds.
- **Faces:** *Expressions → Open face editor* lets you paint the head's front for each state: **Normal**, **Eyes closed**, **Talking** and **Loud**. Painted squares replace the skin there, and empty squares show the skin. Starter faces are guessed from your skin, and the model shows the face you're editing while you paint.
- **Mouth:** in *Mouth (mic + face)*, choose a *Mouth source*: mic only, face tracking only, **either** (mic or face can open it; the default) or **must agree** (it opens only when the mic hears you *and* your mouth is open, so background noise and keyboard clicks are ignored). If one input isn't available, for example your face leaves the frame, the other one is used. The meter shows a mic bar and a face bar, each with white and red marks for its *talking* and *loud* thresholds. Set the mic's talking mark just above your background noise.
- **Blinks** come from the webcam. Turn on *Separate eyes (winks)* so each half of the *Eyes closed* face closes on its own.
- **Look:** *Model* has voxel size, outer-layer style and depth, and shading. *Lighting* has exposure, ambient and sky light, and add/remove lights with colour, intensity, position and shadows.
- **Performance:** turn on *Performance → Show FPS counter* to see render FPS, tracking FPS, what your webcam actually delivers, and how many milliseconds the face and body trackers take. *Fast preset* applies the cheap options in one click. You can also ask for a 60 fps webcam, run arm tracking every 2nd or 3rd frame, lower the render resolution, cap the render FPS and set shadow quality. Keep the browser window visible while streaming, because browsers slow down hidden windows.
- **Background:** *Scene & camera → Background → Image / video*. Upload any image (PNG, JPG, GIF, WebP) or a looping video, or paste an image URL. You can choose fill, fit, stretch, centre or tile, and add blur and darken. Dropping a file onto the page works too: skin-sized PNGs (64×64 or 64×32) load as the skin, and anything else becomes the background. The background is saved in the browser and included in exported settings files.
- **H** hides all UI. Drag to orbit, scroll to zoom, right-drag to pan.

## Streaming with OBS

### Browser Source (recommended)
The app has two pages that stay in sync through the local server:
- **Control page**, http://localhost:8417, in Chrome or Edge. It runs your webcam, mic and tracking and has all the settings.
- **Overlay page**, http://localhost:8417/overlay, in OBS. It shows only the model, with a transparent background, and follows the control page live.

Setup:
1. Start the app and open the control page. Get the webcam (and mic) running, and set everything up there.
2. In OBS: **Sources → + → Browser**.
   - **URL:** `http://localhost:8417/overlay`. The panel's *OBS (Browser Source) → Copy overlay URL* copies it for you.
   - **Width/Height:** your canvas size, e.g. `1920` × `1080`.
   - Leave **Shutdown source when not visible** and **Refresh browser when scene becomes active** unchecked.
3. The control page's *OBS* section should now say **1 connected ✔**.

Notes:
- **Keep the control page running while you stream.** It does the tracking. Open it with `start.bat` so it keeps tracking under a fullscreen game. Minimised or covered, it tracks at about 30 fps.
- **Changes show up live:** skin, faces, lighting, camera angle, background and so on. Drag the camera in the control page to frame the shot.
- **Background:** OBS gets a transparent background by default, so your OBS scene shows behind the model. Untick *Transparent background in OBS* to use the app's colour or image background instead.
- **No webcam access in OBS:** OBS never touches your webcam for this, so it doesn't fight Discord or Zoom for the camera.
- **Shared storage:** settings, skin, painted faces and background are also stored by the server in `data/`. That's how OBS, which has its own separate browser storage, gets them.

### Window Capture (alternative)
Set the background to **Green screen** (or an image), press **H** to hide the UI, and add a **Window Capture** of the browser window in OBS. With green screen, add a **Chroma Key** filter.

The webcam and mic turn back on automatically if they were on last time. Use *Save / load settings* to export everything to a file, including the skin and background.

## Files
- `src/model.js`: turns the skin into voxel geometry and rigs it. The head is rebuilt for each expression
- `src/faces.js` / `src/editor.js`: expression faces and the pixel editor
- `src/audio.js`: mic level and the mouth open/loud gate
- `src/tracking.js`: webcam, MediaPipe Face Landmarker and Pose Landmarker, plus head-pose smoothing
- `src/arms.js`: body landmarks to arm rotations (upper arm, elbow hinge, hand twist)
- `src/skin.js`: skin loading, legacy conversion, slim detection and the built-in placeholder skin
- `src/cape.js` / `src/capepicker.js` / `src/capes.json`: cape loading, the cape menu and the built-in list of official capes
- `src/scene.js`: renderer, camera, background and lights
- `src/background.js`: background image/video, stored in IndexedDB
- `src/sync.js`: shared state and the live link between the control page and OBS overlays
- `server.js`: local web server; stores shared state in `data/` and relays tracking to overlays over a WebSocket
- `src/ui.js`: the settings panel
- `src/nametag.js`: the nametag above the head
- `assets/fonts/Monocraft.ttf`: the Minecraft-style nametag font, [Monocraft](https://github.com/IdreesInc/Monocraft) by Idrees Hassan, licensed under the SIL Open Font License 1.1 (see `assets/fonts/Monocraft-LICENSE.txt`)
- `models/*.task`: the face and body tracking models. They're not in git; if they're missing the app downloads them from Google
