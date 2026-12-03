# MediaPipe (vendored, runs offline)

Used by `js/scan.js` to find the person and 33 body landmarks in each photo, and 478 face landmarks for the twin's face, on the device.
Nothing is sent to any server; these files are loaded from this folder.

| File | Source | SHA-256 |
|---|---|---|
| `vision_bundle.mjs` | npm `@mediapipe/tasks-vision` **1.1.0** (Google, Apache-2.0) | `9d5fc9ef74b22329cf9aa88dc543956d192b8c254210b187271614713eb5b10c` |
| `wasm/vision_wasm_internal.js` | same package | `7c652617b5bef832f42878ce8c5f752b0724bca6054e4bc1013a37d4b1949723` |
| `wasm/vision_wasm_internal.wasm` | same package | `782eda3ec1f414fdb4f1d66a8b59093eb4d5ab437e06117796abf05962d68eef` |
| `pose_landmarker_full.task` | `storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/` (Google, Apache-2.0) | `4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad` |
| `face_landmarker.task` (face model, v1, May 2023) | `storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/` (Google, Apache-2.0) | `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff` |

Supply-chain checks done when adding (December 2026):
- npm tarball integrity matched the registry's SHA-512 (`sha512-ZJqh0wMK…6cg==`).
- Version 1.1.0 chosen over the newest 1.2.3: it had been public for two months and was published by a long-standing maintainer.
- The package has no install scripts and no dependencies; the bundle contains no network addresses except documentation links.
- Both models are zips of TFLite files (the face model also holds one `.binarypb` geometry file); no pickles, so loading them cannot run code.
- The face model is pinned to version 1 (not `latest`) so the file cannot change under the same address.

To update: download a newer version, check its integrity the same way, replace the files and update this table.
MediaPipe licence: Apache License 2.0, https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE
