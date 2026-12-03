# Three.js (vendored, runs offline)

Used by `js/twin3d.mjs` to draw the 3D twin and its clothes in the browser (WebGL).

| File | Source | SHA-256 |
|---|---|---|
| `three.module.js` | npm `three` **0.186.1** (MIT, published by the project lead `mrdoob`) | `9052042d676cb0fdc1ddfefe193053f34b7ac0513a616fdac4535d49987812ea` |
| `three.core.js` | same package | `9edde002b066a9a05676a6127f67735b62baf399bdea529f2f7e31657da769e6` |
| `OrbitControls.js` | same package, `examples/jsm/controls/` | `3d79d07ecb686b4e5d93232eedab255331c1beef711e13164eaa1f68655a5f2b` |
| `LICENSE` | same package | |

Supply-chain checks done when adding (December 2026):
- npm tarball integrity matched the registry's SHA-512 (`sha512-blFeqb49…Cb8jA==`).
- 0.186.1 chosen over the newest 0.187.0: public since September 2026, so it has had time to be checked by others.
- No install scripts, no dependencies. The two files only link to GitHub documentation; the loaders that can fetch files are not used.
- `OrbitControls.js` imports `'three'`; `index.html` maps that name to this folder with an import map.

The 3D body is built from the twin's measurements in `js/body3d.js`; no third-party body model is used.
