#!/usr/bin/env python3
"""Build responsive PDP WebP candidates and keep the gallery JSON/JS manifests aligned.

Run from any directory:
    python3 archive-extras/development/scripts/build_pdp_image_variants.py

The large, existing `webp` image stays the quality ceiling. 480w and 800w
candidates let the browser select a single appropriately sized PDP image via
`srcset` rather than downloading several quality steps in sequence.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
RUNTIME = ROOT / "runtime"
GALLERY_JSON = RUNTIME / "assets/product-images/gallery.json"
GALLERY_JS = RUNTIME / "assets/product-images/gallery.js"
WIDTHS = (480, 800)


def relative(path: Path) -> str:
    return path.relative_to(RUNTIME).as_posix()


def identify_width(path: Path) -> int:
    result = subprocess.run(
        ["identify", "-format", "%w", str(path)],
        check=True,
        capture_output=True,
        text=True,
    )
    return int(result.stdout)


def main() -> None:
    if not shutil.which("convert") or not shutil.which("identify"):
        raise SystemExit("ImageMagick convert and identify are required to build PDP image variants")

    gallery = json.loads(GALLERY_JSON.read_text(encoding="utf-8"))
    built = 0
    for product in gallery.values():
        for image in product["images"]:
            source = RUNTIME / image["src"]
            if not source.is_file():
                raise SystemExit(f"missing source image: {source}")
            for width in WIDTHS:
                output = source.with_name(f"{source.stem}.pdp-{width}.webp")
                subprocess.run(
                    [
                        "convert",
                        str(source),
                        "-resize",
                        f"{width}x",
                        "-strip",
                        "-quality",
                        "84",
                        "-define",
                        "webp:method=6",
                        str(output),
                    ],
                    check=True,
                )
                actual_width = identify_width(output)
                if actual_width != width:
                    raise SystemExit(f"{output} must be {width}px wide, got {actual_width}px")
                image[f"pdp{width}Webp"] = relative(output)
                built += 1

    payload = json.dumps(gallery, ensure_ascii=False, indent=2) + "\n"
    GALLERY_JSON.write_text(payload, encoding="utf-8")
    GALLERY_JS.write_text("window.RF_PRODUCT_GALLERIES = " + payload + ";\n", encoding="utf-8")
    print(f"Built {built} responsive PDP WebP files across {len(gallery)} products")


if __name__ == "__main__":
    main()
