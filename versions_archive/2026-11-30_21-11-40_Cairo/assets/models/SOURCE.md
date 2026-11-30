# 3D model / AR assets

Imported at the owner's request from [Ahmed-Sleem/3d-furniture](https://github.com/Ahmed-Sleem/3d-furniture), source commit `aba7341e19aed82eb4950b729de4cd858f210a43`, with high-resolution studio replacements for `right-sofa` (`right-sofa.glb` / `.usdz`) and `couchy` (`couchy.glb` / `.usdz`, `couchy-200.glb` / `.usdz`) uploaded by the owner on `main` (`1c272e2`, `aa7512e`) and normalized into self-contained `assets/models/` meters (`Y=0` floor, `+Z` front, `EXT_texture_webp` + `KHR_mesh_quantization` `.glb` and Quick Look `.usdz`). This repository has no LICENSE file; the owner controls both repositories and explicitly requested reuse.

- `.glb` files power the existing Three.js WebGL product viewer and Android Scene Viewer/WebXR path.
- `.usdz` files support Apple Quick Look AR.
- `catalog.json` contains the exact source-to-product/variant mapping and SHA-256 inventory.
- `catalog.js` exposes the same mapped model URLs to the static storefront.

Do not replace or regenerate the source model geometry without owner direction.
