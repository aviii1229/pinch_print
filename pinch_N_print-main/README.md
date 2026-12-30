# FrameFlow — Gesture Camera Studio

FrameFlow is a browser-based redesign of the earlier Pinch & Print photo booth. It changes the visual design, capture workflow, review experience and export system while keeping the idea of hands-free photography.

## Features

- **Gesture capture:** pinch with both hands to place a crop, hold steady for 1.25 seconds, open a hand and make a fist to trigger the shutter.
- **Hands-free review:** show one open palm for just over a second to add a shot, or hold one pinch to retake it.
- **Manual capture:** choose a frame shape and use the Capture button or Space key. Imported local images can also be used without a webcam.
- **Studio tools:** grid overlay, adjustable aspect ratio, four live effects, configurable delay and a capture preview.
- **Collection:** keep up to four photographs, remove unwanted shots or download an individual shot.
- **Collage output:** grid, vertical strip or landscape row, with optional title and background color. Export is available from the first photo.
- **Privacy:** camera processing, local image import and image export take place in the browser. MediaPipe is fetched from a CDN for hand detection; no backend is required.

## Run locally

From this directory, run:

```bash
python -m http.server 8000
```

Open http://localhost:8000 in Chrome or Edge. Enable the camera only when ready. Browser camera access generally requires localhost or HTTPS. If the hand-tracking CDN is unavailable, manual mode and photo import still work.

## Files

- `index.html` — semantic interface and controls
- `style.css` — responsive studio design
- `script.js` — gesture recognition, camera lifecycle, capture state, filters, and collage renderer
- `tests.js` — Node tests of crop geometry, gesture measurements, and collage placement
- `tests-ui.js` — mocked DOM smoke tests of manual capture, review, and collection controls

Run `node tests.js` and `node tests-ui.js` from this directory. The mocked tests do not replace physical-camera or browser layout testing.

## Project history and dependencies

This is a substantial redesign of the earlier Pinch & Print implementation, credited in the original repository README to **Aditya-hub28**. The prior version remains in Git history. The redesign uses MediaPipe Hands ([documentation](https://google.github.io/mediapipe/solutions/hands.html)) and the browser Canvas and MediaDevices APIs. No external font or image assets are required.
