# Robotic hand demo source audit

The control mapping is a JavaScript port of Vraj Patel's public
[gesture-controlled-robotic-hand](https://github.com/OriginalGoodUsername/gesture-controlled-robotic-hand/tree/80f30f31ec63007c7914e50a3d9050ce8e832071)
at commit `80f30f31ec63007c7914e50a3d9050ce8e832071`, inspected 2026-11-17.
The unchanged source snapshots and recursive tree are in `references/hand-repo/`.
The Node tests verify their Git blob hashes against the pinned tree.

## What was ported

| Source at the pinned commit | Browser port |
| --- | --- |
| [`src/main.py:49-56`](https://github.com/OriginalGoodUsername/gesture-controlled-robotic-hand/blob/80f30f31ec63007c7914e50a3d9050ce8e832071/src/main.py#L49-L56) | Connections drawn over the camera preview |
| [`src/main.py:58-79`](https://github.com/OriginalGoodUsername/gesture-controlled-robotic-hand/blob/80f30f31ec63007c7914e50a3d9050ce8e832071/src/main.py#L58-L79) | Channel names, calibrated open/closed positions, EMA factors, step limit, endpoint snap and missing-hand hold |
| [`src/main.py:95-156`](https://github.com/OriginalGoodUsername/gesture-controlled-robotic-hand/blob/80f30f31ec63007c7914e50a3d9050ce8e832071/src/main.py#L95-L156) | `landmarksToServo`: tip/wrist distance relative to knuckle/wrist distance; thumb distance and knuckle-line side test; wrist command from horizontal wrist position |
| [`src/main.py:203-236`](https://github.com/OriginalGoodUsername/gesture-controlled-robotic-hand/blob/80f30f31ec63007c7914e50a3d9050ce8e832071/src/main.py#L203-L236) | `smoothServo`, `smoothLandmarks` and `stepTracking`: exact operation order, integer truncation, 15-frame hold then return toward open |
| [`firmware/hand_control/hand_control.ino:8-20`](https://github.com/OriginalGoodUsername/gesture-controlled-robotic-hand/blob/80f30f31ec63007c7914e50a3d9050ce8e832071/firmware/hand_control/hand_control.ino#L8-L20) and [lines 54-58](https://github.com/OriginalGoodUsername/gesture-controlled-robotic-hand/blob/80f30f31ec63007c7914e50a3d9050ce8e832071/firmware/hand_control/hand_control.ino#L54-L58) | PCA9685 channel order and 0..180 degree command clamp; the browser sends no serial commands or PWM |

Channel order is wrist, pinky, ring, middle, index and thumb. The source's open
angles are `[90, 0, 0, 180, 180, 90]`; closed angles are
`[90, 180, 180, 0, 0, 0]`. Middle and index run in the opposite direction to
pinky and ring. These are command degrees, not measured mechanical joint angles.
The thumb's camera calibration spans 0..90 degrees although the firmware's
command range is 0..180 degrees on every channel.

## Preserved behavior and browser scope

- Wrist position in the unmirrored camera image controls its servo. The source
  does not estimate anatomical wrist orientation. Preview mirroring must not
  change the landmarks used by the mapping.
- Distances use normalized X/Y, without compensating for camera aspect ratio.
  Detection quality, framing and hand proportions therefore affect the result.
- The thumb closes whenever its tip crosses the index-to-pinky knuckle line.
  This also closes the thumb in the recorded open-hand test. The test records
  that limitation instead of changing the source to suit a pose name.
- EMA uses integer truncation and snaps near 0 and 180 after the step limit.
  Intermediate values can settle below their target. Snapping can exceed the
  nominal step limit. These source behaviors remain intact.
- Missing tracking holds the last command for 15 processed frames, then eases
  toward open. Frame duration depends on detector throughput. This is not a
  measured latency claim and no browser behavior is sent to real hardware.
- `clampServo` replaces non-finite values with each channel's open value. Invalid
  landmark frames count as missing tracking. Those are browser error guards.
- `servoToCurl` converts source command endpoints into a normalized display curl.
  Three-segment joint motion and geometry are visual estimates, not linkage CAD
  or measured servo-to-joint calibration. The purple printed form is based on
  the supplied `../website/media/photo_12.webp` photo.

The public hand repository contains no license file. This port is made for its
owner's requested project demo. No license is asserted for Vraj's source.

## Model geometry

The model uses proportions from photo_12 and the distinct overhead hardware
photo already extracted into the portfolio. It retains rotation about the forearm
axis. The visible joint coupling is fitted to their folded fingers; servo mapping,
command directions and camera smoothing remain unchanged. These are modelling defaults,
not measured dimensions or linkage calibration. The public mapping remains
the source of this port.

The browser regression identifies the physical index from rendered world
positions: it is the upper digit closest to the thumb across the palm. Point
leaves only that finger extended. Each labelled slider is also checked against
the physical digit it moves. CH3 Middle at 0 is curled; CH4 Index at 180 is open.
Front-view evidence and computed positions
are saved under the unit's `out/` folder.

The new shell has a curved front opening, lower cable outlet and paired visible
servo cases. Shaped fingers retain separate joint origins, tendon guides and end
bores. The black palm, blue thumb servo, controller boards and main coloured leads
follow the photos. Hidden servos, board revisions, the pack and cable paths are
approximations. No part number or electrical rating is inferred from their appearance.
`hand/REALISM.md` records the parts inventory, source dimensions used as proxies,
sampled colours and remaining differences. `hand/out/compare-photo_12.png` and
`hand/out/compare-hardware.png` compare the actual model with distinct photographs.
The public webcam AUTO/MANUAL screenshots are software evidence, not extra robot views.

Bought-part envelopes use the maker's [MG996R](https://towerpro.com.tw/product/mg996r/),
[SG90](https://towerpro.com.tw/product/sg90-analog/) and
[Uno Rev3](https://store.arduino.cc/products/arduino-uno-rev3) dimensions as labelled
proxies. No exact servo brand or Arduino revision is established by either photo.
The overhead photo comes from `../portfolio/images/robotic-hand-hardware.jpeg`;
its existing provenance is `source/VrajPatel_Porfolio.pdf`, page 8, xref 43, figure 13.
The copied image and pinned public photos are hashed in `hand/out/photo-sources.json`.

## Recorded fixtures

`hand/tests/fixtures/upstream/` preserves Google's recorded expected landmarks:
`expected_right_up_hand_landmarks.prototxt` (open), `fist_landmarks.pbtxt` and
`pointing_up_landmarks.pbtxt` (point). Sources are pinned to MediaPipe commit
`ec3a4947ae02ee6f05ac79502f325777a110b613` under
[`mediapipe/tasks/testdata/vision`](https://github.com/google-ai-edge/mediapipe/tree/ec3a4947ae02ee6f05ac79502f325777a110b613/mediapipe/tasks/testdata/vision).
The Apache 2.0 license is included at `hand/tests/fixtures/LICENSE`.

`tools/record_hand_fixtures.py` transcribes those records into `recorded.json`
without inventing or editing landmarks. It extracts the original pure mapping
function and smoothing loop from the pinned Python AST and executes them as
the independent oracle. Each pose has six expected servo commands and a trace
of 24 smoothing frames. The script runs without MediaPipe, camera or serial
imports. Node tests verify exact equality, plus malformed input, calibration
directions, mirrored/scaled fingers and tracking loss. Constructed edge cases
are explicitly separate from the recorded pose fixtures.

MediaPipe browser files, model provenance and byte counts are recorded alongside
the vendored assets. The website handoff lists the exact runtime copy set.
