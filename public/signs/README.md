# INCLUDE lesson recordings

The selected original files are in `raw/`. `raw/SOURCES.md` lists the original INCLUDE paths and license. `raw/TAKES.json` records the selected filenames, crop and trim parameters, and the scores for the three candidates. The lesson videos are cropped, trimmed, muted, and re-encoded derivatives.

## Landmark format

Each `data/<sign_id>.json` contains the sign ID, display name, original source path, frame rate, duration in seconds, inferred `handsUsed`, frames, and keyframes. Time `t` is in seconds from the start of the processed video. Frames start at zero and follow the 30 fps video clock.

- `left` and `right` are 21 MediaPipe world landmark triplets in meters for hand shape and orientation.
- `leftImage`, `rightImage`, and `pose` use a shared coordinate system. The shoulder midpoint is the origin. Values are in shoulder widths measured in normalized image coordinates, with positive x to image right and positive y down. Hand depth is anchored to the pose wrist. Hand and pose values are smoothed with separate One Euro filters.
- Missing hand or pose detections are `null`. The exporter stores empty keyframes on initial extraction. The editor saves draft markers locally and exports them as objects with a `t` in seconds.

To regenerate, install MediaPipe Tasks and OpenCV in a Python environment, install FFmpeg, and supply MediaPipe's Hand Landmarker and Pose Landmarker Lite models as `hand.task` and `pose.task`.

```sh
python scripts/prepare-signs.py /path/to/include/signs/raw /path/to/models
```

Open `/editor` to scrub a clip, step by frame, mark or delete keyframes, and download its JSON.
