# Pinned MediaPipe runtime

This directory contains unmodified official `@mediapipe/tasks-vision` **0.10.21**
files and the official **HandLandmarker full float16, version 1** model bundle.
All runtime paths must resolve to this site's own origin. Nothing here is loaded
until the visitor requests camera mode.

Use `HandLandmarker.createFromOptions()` with an explicit `WasmFileset`:

```js
{
  wasmLoaderPath: new URL('wasm/vision_wasm_nosimd_internal.js', assetBase).href,
  wasmBinaryPath: new URL('wasm/vision_wasm_nosimd_internal.wasm', assetBase).href
}
```

Choose `baseOptions.delegate: 'CPU'`. This intentionally ships one compatible
no-SIMD pair. It avoids shipping a second WASM build. Inference runs in a worker
so slower devices can keep the controls responsive. CommonJS, source maps and
TypeScript declarations are omitted. No vendor source was edited or minified
again. The unmodified bundle references a source map that is not needed at run
time and is not shipped.

`LICENSE` is the full upstream Apache 2.0 license and notices. `package.json`
declares the package license. `hand-model-card.pdf`, page 2, states that the hand
detector and tracker models are licensed under Apache License, Version 2.0.

Provenance:

- [Pinned npm tarball](https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz)
- [Versioned hand model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task)
- [Official hand model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Hand%20Tracking%20%28Lite_Full%29%20with%20Fairness%20Oct%202021.pdf)
- [Pinned upstream license](https://github.com/google-ai-edge/mediapipe/blob/ec3a4947ae02ee6f05ac79502f325777a110b613/LICENSE)
- [Official Web API guide](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker?tab=Web)

Run `python -B tools/vendor_hand.py` from the unit root to reproduce the official
assets. The script verifies the npm archive's SHA-512 integrity, the model's
SHA-256 and the model card/license digests before writing. Individual sizes and
SHA-256 values are recorded in `out/hand-vendor-audit.json`. Runtime bytes:
17,609,615. Official downloaded assets including metadata, license and model
card: 17,980,582 bytes. This README is local provenance and additional to that
downloaded-asset total.
