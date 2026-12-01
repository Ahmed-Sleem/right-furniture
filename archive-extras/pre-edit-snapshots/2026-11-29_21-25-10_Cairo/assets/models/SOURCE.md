# 3D model / AR assets

Imported at the owner's request from [Ahmed-Sleem/3d-furniture](https://github.com/Ahmed-Sleem/3d-furniture), source commit `aba7341e19aed82eb4950b729de4cd858f210a43`, and normalized into self-contained `assets/models/` meters (`Y=0` floor, `+Z` front, `EXT_texture_webp` + `KHR_mesh_quantization` `.glb` and Quick Look `.usdz`). Both the original (`older_original/`) and later replacement (`newer_replacement/`) 3D model sets for `couchy` and `right-sofa` are preserved in `archive/3d_models/` (`archive/3d_models/MANIFEST.json`), with active storefront usage reverted to the original `older_original/` models. This repository has no LICENSE file; the owner controls both repositories and explicitly requested reuse.

- `.glb` files power the existing Three.js WebGL hero & product viewers and Android Scene Viewer/WebXR path.
- `.usdz` files support Apple Quick Look AR.
- `catalog.json` contains the exact source-to-product/variant mapping and SHA-256 inventory.
- `catalog.js` exposes the same mapped model URLs to the static storefront.
- `hashes.js` provides 10-character SHA-256 query tags (`?v=...`) for automatic cache-busting when models change.

Do not replace or regenerate the source model geometry without owner direction.
