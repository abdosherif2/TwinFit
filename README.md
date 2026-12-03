# TwinFit: Digital Twin Fashion Store

An online clothing store where shoppers **try clothes on a digital twin of their own body**, and where **every change to the store is tested on a digital twin of the store** before customers see it.

BIS 602 Software & Systems Quality project by **Abdelrahman Sherif Fouad**.
Supervisor: Assoc. Prof. Mohamed Abd Elfattah.
Project brief: **BIS-CT-35-EC (P171)**, "Mini Digital Twin: Sync, Forecast and Test a Change on the Twin", e-commerce variant.

![Store operations twin](docs/screenshots/ops.png)

## Run it

1. Download the repository (**Code → Download ZIP**) and unzip it.
2. On Windows, double-click **`Open TwinFit.bat`**. It starts a small local server on `http://localhost:8765` (this computer only) and opens the store. Keep its window open while you use TwinFit.
3. Nothing is installed and nothing goes online. All libraries (Three.js, MediaPipe) are bundled in `app/vendor/`.

On other systems, serve the `app` folder with any static server, for example `npx serve app` or `python -m http.server 8765 --directory app`, then open `http://localhost:8765`.

Demo scenes: `index.html?demo=shop`, `?demo=product`, `?demo=ops`, `?demo=biz`, `?demo=qa`.

## What is inside

| Twin | What it does |
|---|---|
| **Customer body twin** | Measurements or photos → a 3D twin of the shopper → each garment is fitted per body region with a fit score, best size and return risk |
| **Store operations twin** | Sensor → Holt smoothing → 75-minute forecast → test a release on a copy of production → quality gates → release or block |

Staff tabs (top right of the store): **Store Twin**, **Business Case** (NPV, payback, sensitivity, break-even), **Quality Lab** (48 tests traced to 15 requirements, defect log of 13 defects found and fixed), and **Course Map**.

## How the clothes sit on the body

Each garment starts as the body's skin pushed out by the size chart's ease. A cloth solver (`app/js/drape.js`, Position Based Dynamics, the same physical terms the neural draping models SNUG and HOOD learn from) then settles it. Bumps are smoothed out, the fabric may not stretch, loose fabric falls, and nothing ends up inside the body or the layer under it. A small learned model (`app/js/drape_model.js`, trained by `app/tools/train_drape.js` on the solver's own results) predicts where each point will settle. The solver therefore needs 6 steps instead of 16.

## Tests

```
node app/tools/run_tests.js
```

The result is 46 passed and 2 skipped. The 2 skipped tests need a browser canvas and pass in the Quality Lab tab.

Key results (synthetic data, fixed seeds):

| Measure | Result | Target |
|---|---|---|
| Twin sync error | 4.4 % | < 10 % |
| 75-min forecast error | 12.2 % | < 15 % |
| Body-measurement RMSE | 1.2–4.2 cm | < 5 cm |
| Orders lost in a 2 h gateway outage, with failover vs without | 54 vs 579 | < 30 % |
| Learned drape: mean distance from where the solver settles the cloth, on 4 bodies not used in training (start → model) | 5.9 mm → 1.9 mm | ≥ 50 % closer |
| 3-year NPV / payback | $350k / 0.64 years | NPV > 0 |

## Documents

- [`docs/TwinFit_Project_Report.pdf`](docs/TwinFit_Project_Report.pdf): the full project report (method, design, quality evidence, business case, roadmap).
- [`docs/TwinFit_Lectures_Applied.pdf`](docs/TwinFit_Lectures_Applied.pdf): how each course lecture was applied in the project, with evidence.
- [`app/README.md`](app/README.md): the role of every source file.

## Privacy and data

Body photos and measurements never leave the browser. They are kept in local storage and can be deleted. All datasets in the app are synthetic and generated from fixed seeds, so every number can be reproduced.

## Third-party components

Three.js (MIT), MediaPipe Tasks Vision (Apache 2.0) and the MakeHuman base mesh (CC0 1.0). Versions, sources and hashes are listed in `app/vendor/*/VENDOR.md` and `app/tools/HUMAN_SOURCES.md`.
