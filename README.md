# Minecraft VTuber

Webcam face tracking that drives a 3D voxel model built from any Minecraft skin.

## Run it
Double-click **`start.bat`**, or run `npm start` and open http://localhost:8417.
(The webcam only works when the page is served from localhost, so opening `index.html` directly won't work.)

## Using it
- **Skin:** drag a skin PNG onto the page, use *Upload skin PNG*, or type a username and click *Load skin from username*. 64×64, legacy 64×32 and HD skins all work. Slim arms are detected automatically.
- **Tracking:** *Face tracking → Start webcam*, look straight at the camera, then click *Calibrate* (or press **C**). The webcam preview shows what the tracker sees: a teal face outline and a red arrow for head direction. The outline turns orange and dashed while the face is lost.
- **Arms & hands:** the arms have a fake elbow (*Model → Bendable elbows*). One pixel row of the arm stretches over the bend, and *Elbow joint row* picks which row. Body tracking aims the upper arm from your shoulder to your elbow and bends the forearm toward your wrist. Rotating your hand twists the forearm. With elbows off, the whole arm is one rigid block pointing at your wrist. When an arm leaves the frame it eases back to its idle pose, so sit far enough back that your arms are visible if you want to use them. Tracked arms are drawn in blue on the webcam preview.
- **Losing the face** (for example, turning too far): the model holds its last pose until tracking comes back, then turns smoothly back. One-frame tracking glitches are ignored, and *Max head turn speed* limits how fast the head can move. Set *Face lost: re-centre after* if you'd rather it drift back to centre after some seconds.
- **Faces:** *Expressions → Open face editor* lets you paint the head's front for each state: **Normal**, **Eyes closed**, **Talking** and **Loud**. Painted squares replace the skin there, and empty squares show the skin. Starter faces are guessed from your skin, and the model shows the face you're editing while you paint.
- **Mouth:** in *Mouth (mic + face)*, choose a *Mouth source*: mic only, face tracking only, **either** (mic or face can open it; the default) or **must agree** (it opens only when the mic hears you *and* your mouth is open, so background noise and keyboard clicks are ignored). If one input isn't available, for example your face leaves the frame, the other one is used. The meter shows a mic bar and a face bar, each with white and red marks for its *talking* and *loud* thresholds. Set the mic's talking mark just above your background noise.
- **Blinks** come from the webcam. Turn on *Separate eyes (winks)* so each half of the *Eyes closed* face closes on its own.
- **Look:** *Model* has voxel size, outer-layer style and depth, and shading. *Lighting* has exposure, ambient and sky light, and add/remove lights with colour, intensity, position and shadows.
- **Performance:** turn on *Performance → Show FPS counter* to see render FPS, tracking FPS, what your webcam actually delivers, and how many milliseconds the face and body trackers take. *Fast preset* applies the cheap options in one click. You can also ask for a 60 fps webcam, run arm tracking every 2nd or 3rd frame, lower the render resolution, cap the render FPS and set shadow quality. Keep the browser window visible while streaming, because browsers slow down hidden windows.
- **H** hides all UI. Drag to orbit, scroll to zoom, right-drag to pan.

## Streaming with OBS
1. Set *Scene & camera → Background* to **Green screen** and press **H** to hide the UI.
2. In OBS, add a **Window Capture** of the browser window, then add a **Chroma Key** filter (green).

The webcam and mic turn back on automatically if they were on last time. Settings, painted faces and your skin are saved in the browser automatically. Use *Save / load settings* to export them as a file, which includes the skin.

## Files
- `src/model.js`: turns the skin into voxel geometry and rigs it. The head is rebuilt for each expression
- `src/faces.js` / `src/editor.js`: expression faces and the pixel editor
- `src/audio.js`: mic level and the mouth open/loud gate
- `src/tracking.js`: webcam, MediaPipe Face Landmarker and Pose Landmarker, plus head-pose smoothing
- `src/arms.js`: body landmarks to arm rotations (upper arm, elbow hinge, hand twist)
- `src/skin.js`: skin loading, legacy conversion, slim detection and the built-in placeholder skin
- `src/scene.js`: renderer, camera, background and lights
- `src/ui.js`: the settings panel
- `models/*.task`: the face and body tracking models. They're not in git; if they're missing the app downloads them from Google
