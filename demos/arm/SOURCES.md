# Source audit

Read on 2026-11-17. Public repository:
[OriginalGoodUsername/6dof-robotic-arm](https://github.com/OriginalGoodUsername/6dof-robotic-arm).
Pinned commit: `20e1c670d8b7517192a35fd73d08442de6557039`.
The source files and recursive tree are pinned to that commit.

| Source at the pinned commit | Used here |
| --- | --- |
| [arm.py, lines 27-28 and 155-165](https://github.com/OriginalGoodUsername/6dof-robotic-arm/blob/20e1c670d8b7517192a35fd73d08442de6557039/arm.py#L155) | Linear joint interpolation. `kinematics.js:interpolate` uses the same fraction; `parameters.js` computes duration from the source's steps and delay. The browser samples by elapsed time, not serial commands. |
| [calibrate.py, lines 30-39](https://github.com/OriginalGoodUsername/6dof-robotic-arm/blob/20e1c670d8b7517192a35fd73d08442de6557039/calibrate.py#L30) | Shoulder zero is horizontal, positive lifts; elbow and wrist zero are in line, negative folds down. |
| [calibration.json, lines 2-18](https://github.com/OriginalGoodUsername/6dof-robotic-arm/blob/20e1c670d8b7517192a35fd73d08442de6557039/calibration.json#L2) and [arm.py, lines 86-103](https://github.com/OriginalGoodUsername/6dof-robotic-arm/blob/20e1c670d8b7517192a35fd73d08442de6557039/arm.py#L86) | Calibration coefficients and servo command clamp are used to calculate angle bounds. They are electrical command bounds, not proven mechanical clearance limits. Shoulder pair shares one kinematic joint. |
| [control3d.py, line 60](https://github.com/OriginalGoodUsername/6dof-robotic-arm/blob/20e1c670d8b7517192a35fd73d08442de6557039/control3d.py#L60) | Base slider bounds reused as demo bounds. These are UI limits, not measured physical stops. |
| [gamepad_arm.py, lines 6-12 and 38](https://github.com/OriginalGoodUsername/6dof-robotic-arm/blob/20e1c670d8b7517192a35fd73d08442de6557039/gamepad_arm.py#L6) | Six controls represent base, coupled shoulder, elbow, wrist pitch, wrist roll and grip. The wrist axis and opening-angle mapping remain estimates. |
| `vault/resume.md`, arm entry; website `media/photo_10.webp` | Build identity, blue printed plates, black turntable, paired shoulder servos and gripper appearance. The drawing is an illustrative model, not copied CAD. |

`arm.py:17` and `control3d.py:17` import `kinematics`, but **kinematics.py is absent**
from the recursive public tree. Link lengths, joint-clearance tests and the IK
implementation cannot be recovered from that release. No MATLAB file is present;
the available viewer is Matplotlib.

The new solver is a standard analytical tool-pitch search plus constrained cyclic
coordinate descent (CCD). It solves position with the first four controls and
preserves roll and grip. It refines multiple candidate poses under bounds and
returns the nearest solution it finds. This is not a global-optimum proof.
The missing Python solver was not ported.

The model uses thick fork shells, a vented base,
recessed servo cases, curved toothed jaws and swept servo wiring from both hardware photos.
The images have no calibrated scale. Pixel ratios and sampled sRGB colours are
recorded in `out/photo-measurements.json`; SI dimensions remain visual estimates.
The public calibration gives shoulder/elbow/wrist mappings. Uncalibrated roll and
grip mappings now state the assumed full 0..180 degree servo command ranges.
Roll spans -90..90 model degrees; the paired-jaw opening spans 0..90 model degrees.
This opening conversion is an illustrative coupling, not a recovered gear ratio.

Lengths and shell geometry in `src/parameters.js` / `src/model.js` are estimates.
`../out/parameters-report.json` is calculated by `../tools/report_parameters.mjs`.
There is no collision checking,
load model, servo feedback, full orientation IK or connection to hardware.

three.js r180, OrbitControls and RoomEnvironment are vendored for local preview, with their MIT
license in `../vendor/three/LICENSE`. Embeds reuse the host's r180 import map.
The local Barlow fonts retain their OFL file and are not required by the embed.

## Appearance sources

`REALISM.md` inventories visible parts and separates counted features from hidden
estimates. `../references/arm-photos/` pins the two full-resolution public photos
against the existing repository tree's Git blob hashes. The software screenshot
photo_11 does not establish any additional mechanical dimensions.

The nominal standard-servo size comes from [TowerPro MG996R](https://towerpro.com.tw/product/mg996r/).
The concealed stepper envelope uses [Pololu's NEMA-17 specification](https://www.pololu.com/product/1200/specs).
These are dimensional references, not identification of Vraj's exact part numbers.
Horns, fork offsets, jaw links and concealed fastener positions are photo estimates.
No electrical ratings or hardware performance claims follow from these references.

The renderer uses sRGB samples converted by three.js to linear PBR colours, a local
PMREM RoomEnvironment, ACES tone mapping and a shadow plane. The lighting addon is
pinned to r180 with its source/hash in `../vendor/three/room-environment.json`.
The photo-pose comparisons are visual reconstructions outside the existing elbow
command range. Neither the UI limits nor the source calibration was expanded.
