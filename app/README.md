# TwinFit — Digital Twin Fashion Store

A clothing store where you **try clothes on your own digital twin from home**, and where every change to the store is **tested on an operations twin before customers see it**.

Course: BIS 602 Software & Systems Quality · Project brief **BIS-CT-35-EC (P171)** — "Mini Digital Twin: Sync, Forecast and Test a Change on the Twin", e-commerce variant.

## Run it
- Double-click **`Open TwinFit.bat`** (one folder up). It starts a small server on http://localhost:8765 that only this computer can reach, and opens the store. Keep its window open while you use TwinFit. Nothing is installed and nothing goes online.
- Double-clicking `index.html` also works, but MediaPipe cannot load from a file, so photos are read with the basic outline method only.
- Demo scenes for presenting: `index.html?demo=twin` (twin built from sample photos), `?demo=shop`, `?demo=clash`, `?demo=product`, `?demo=heat`, `?demo=ops`, `?demo=biz`, `?demo=qa`
- Headless tests (CI quality gate): `node tools/run_tests.js` → 41 pass + 2 browser-only (all 43 pass in the Quality Lab tab)

## Customer journey
1. **Shop** opens first: an online store with a fitting room. The store shows a sample twin until you build yours.
2. **My Twin**: type your height, add front / side / back photos (upload or camera, or the sample photos), press **Build my twin**. The photos are read on the device: MediaPipe finds the person and 33 body points (shoulders, hips, feet…) → measurements at those points → twin. If MediaPipe can't load or finds no one, the basic outline method takes over. An optional **face close-up** (or the head in the front photo) gives the twin **your own face**: MediaPipe Face Landmarker marks 478 face points, the face is turned upright, cut along its outline and placed on the twin's head. **Use a plain face** removes it. Without a photo face the twin gets a drawn face, and the shopper picks hair style (short, long, curly, bun, buzz cut, bald), beard and glasses, like the avatar makers in social apps. A notice asks whether you want to change the numbers; the numbers read from photos are **yellow**, numbers you change turn **teal**.
3. **Try on**: every piece goes on your twin; a top, trousers and a jacket are worn together. A second top (or a dress with trousers) is still put on, but a red warning says the pieces don't fit together and asks you to take one off. **Add look to bag** stays locked until you do.
4. **Staff area** (top right): Store Twin, Business Case, Quality Lab, Course Map.

## Two twins
| Twin | Type (CM lecture, slide 68) | What it does |
|---|---|---|
| **Customer body twin** | Component twin | Measurements → parametric avatar; garments drawn at real size; per-region ease, fit score, size pick, return risk |
| **Store operations twin** | Process / system twin | Sensor → API → Holt smoothing → 75-min forecast → what-if on a copy of production → quality gates → release or block |

## Files
| File | Role |
|---|---|
| `js/data.js` | Catalogue, size charts, ease rules, synthetic datasets (seeded), releases |
| `js/ml.js` | Least-squares regression, MAE/MSE/RMSE/R², Gaussian Naive Bayes, confusion-matrix metrics |
| `js/algorithms.js` | Insertion sort, max-heap / heap sort / top-K, BFS |
| `js/fit.js` | Fit engine + input validation + outfit clash rules |
| `js/body3d.js` | The 3D body from the measurements: elliptical cross-sections whose perimeters equal the shopper's chest, waist and hips; 3D clothes sized by each garment's size chart |
| `js/human.js` | The realistic body: shapes the MakeHuman mesh by sex and BMI, relaxes the pose, then solves its chest, waist and hips to the shopper's tape (within 1%); scans it into rings the clothes are fitted to |
| `js/human_mesh.js` | Generated (1.25 MB) by `tools/build_human.js` (sources and hashes: `tools/HUMAN_SOURCES.md`) from the MakeHuman base mesh and body-shape targets (CC0 1.0); without it the app falls back to the simpler `body3d.js` body |
| `js/drape.js` | Cloth drape solver (Position Based Dynamics): each garment settles on the body and on the layers under it - smoothing without shrinking, stretch limit, gravity, collision through a grid of the body's triangles - instead of copying every bump of the skin |
| `js/drape_model.js` | The learned drape (AI): a regression model trained on the solver's own results by `tools/train_drape.js`; it puts the cloth near where it will settle, so the solver needs 6 steps instead of 16 |
| `js/twin3d.mjs` | The 3D fitting room (WebGL, Three.js): lit body and clothes, photo face on the head, hair styles, fit map; drag to turn, Front / Side / Back / 360° |
| `js/avatar.js` | The 2D twin drawing (used for thumbnails, and as the fallback when 3D is unavailable): body parts as shaded tubes, hands, shoes, face (photo or drawn), hair styles, beard, glasses; clothes with seams, folds and fabric details, sized by the charts |
| `js/scan.js` | Twin from photos: MediaPipe pose + person mask (landmark-anchored bands), fallback segmentation (BFS), ellipse circumferences, weight regression |
| `vendor/three/` | Three.js 0.186.1 (MIT), vendored and hash-checked (see `VENDOR.md`); runs offline |
| `vendor/mediapipe/` | MediaPipe Tasks Vision 1.1.0 + pose and face models, vendored and hash-checked (see `VENDOR.md`); runs offline |
| `tools/serve.ps1` | Local server used by `Open TwinFit.bat` (localhost only, correct types for `.wasm` / `.mjs`) |
| `js/twin.js` | Store world, sensor, twin (sync & forecast error), what-if, 4R resilience |
| `js/economics.js` | NPV, payback, ROI, BCR, sensitivity, break-even, Carbon$ |
| `js/tests.js` | 48 tests (unit / integration / system / acceptance) traced to 15 requirements |
| `js/app.js`, `js/charts.js`, `css/styles.css` | UI |

All data is synthetic and illustrative. Photos and body data never leave the browser (localStorage, deletable).
