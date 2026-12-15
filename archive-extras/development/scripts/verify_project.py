#!/usr/bin/env python3
"""Central checks for the storefront preview and archived source package."""
from __future__ import annotations

import csv
import hashlib
import json
import re
import struct
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
RUNTIME = ROOT / "runtime"
EXTRAS = ROOT / "archive-extras"
DEVELOPMENT = EXTRAS / "development"
WORKING_DOCS = DEVELOPMENT / "working-docs"
VERSION_SNAPSHOTS = EXTRAS / "version-snapshots"
SOURCE_REFERENCE = EXTRAS / "source-reference" / "legacy-site"
BACKEND = EXTRAS / "backend"


class ScriptCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.attrs: dict[str, str | None] | None = None
        self.parts: list[str] = []
        self.scripts: list[tuple[dict[str, str | None], str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "script":
            self.attrs = dict(attrs)
            self.parts = []

    def handle_data(self, data: str) -> None:
        if self.attrs is not None:
            self.parts.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "script" and self.attrs is not None:
            self.scripts.append((self.attrs, "".join(self.parts)))
            self.attrs = None
            self.parts = []


def fail(message: str) -> None:
    print(f"FAIL: {message}", file=sys.stderr)
    raise SystemExit(1)


def main() -> None:
    index = RUNTIME / "index.html"
    checkout = RUNTIME / "checkout.html"
    dashboard = RUNTIME / "dashboard.html"
    robots = RUNTIME / "robots.txt"
    seo_guide = EXTRAS / "documentation/SEO_READINESS_AND_LAUNCH_GUIDE.md"
    general_seo_playbook = EXTRAS / "documentation/GENERAL_SEO_READINESS_PLAYBOOK.md"
    cloudflare_runbook = EXTRAS / "documentation/CLOUDFLARE_PAGES_STAGING_RUNBOOK.md"
    payment_comparison = EXTRAS / "documentation/PAYMENT_PROVIDER_COMPARISON_AND_DECISION.md"
    backend_plan = EXTRAS / "documentation/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md"
    backend_contract = EXTRAS / "documentation/backend/RIGHT_FURNITURE_BACKEND_CONTRACT.md"
    backend_owner_decisions = EXTRAS / "documentation/backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md"
    plan_creation_playbook = EXTRAS / "documentation/PLAN_CREATION_PLAYBOOK.md"
    layout_readme = EXTRAS / "README.md"
    pages_workflow = ROOT / ".github/workflows/pages.yml"
    backend_workflow = ROOT / ".github/workflows/backend-foundation.yml"
    assets = RUNTIME / "assets"
    external_scripts = (
        assets / "vendor/three-bundle.js",
        assets / "product-catalog.js",
        assets / "product-details.js",
        assets / "product-tags.js",
        assets / "product-images/gallery.js",
        assets / "models/catalog.js",
        assets / "models/hashes.js",
        *sorted((assets / "scripts").glob("*.js")),
    )
    snapshot_dirs = (
        VERSION_SNAPSHOTS / "2026-11-29_05-36-54_Cairo",
        VERSION_SNAPSHOTS / "2026-11-29_15-17-11_Cairo",
        VERSION_SNAPSHOTS / "2026-11-29_15-56-47_Cairo",
        VERSION_SNAPSHOTS / "2026-11-29_16-29-22_Cairo",
        VERSION_SNAPSHOTS / "2026-11-29_22-25-20_Cairo",
        VERSION_SNAPSHOTS / "2026-11-29_23-28-35_Cairo",
        VERSION_SNAPSHOTS / "2026-11-30_01-03-22_Cairo",
        VERSION_SNAPSHOTS / "2026-11-30_21-11-40_Cairo",
        VERSION_SNAPSHOTS / "2026-11-30_22-01-46_Cairo",
        VERSION_SNAPSHOTS / "2026-12-01_03-54-10_Cairo",
        VERSION_SNAPSHOTS / "2026-12-01_04-12-35_Cairo",
        VERSION_SNAPSHOTS / "2026-12-01_04-28-22_Cairo",
        VERSION_SNAPSHOTS / "2026-12-01_05-55-48_Cairo",
        VERSION_SNAPSHOTS / "2026-11-29_11-41-53_Cairo",
        VERSION_SNAPSHOTS / "2026-11-29_20-09-01_Cairo",
        VERSION_SNAPSHOTS / "2026-11-29_20-44-43_Cairo",
    )
    pre_edit_snapshot = EXTRAS / "pre-edit-snapshots/2026-11-29_21-25-10_Cairo"
    root_contents = {path.name for path in ROOT.iterdir() if not path.name.startswith(".")}
    runtime_contents = {path.name for path in RUNTIME.iterdir()} if RUNTIME.is_dir() else set()
    if root_contents != {"runtime", "archive-extras"}:
        fail(f"repository root must contain only runtime/ and archive-extras/ outside Git metadata; found {sorted(root_contents)}")
    if runtime_contents != {"index.html", "checkout.html", "dashboard.html", "robots.txt", "assets"}:
        fail(f"runtime/ must contain only the static documents, staging robots policy, and assets; found {sorted(runtime_contents)}")
    if (ROOT / "new 3d models").exists():
        fail("temporary 'new 3d models' folder at repository root must be cleaned up after integrating into runtime/assets/models/")
    for required in (
        index, checkout, dashboard, robots, seo_guide, general_seo_playbook, cloudflare_runbook, payment_comparison, backend_plan, backend_contract, backend_owner_decisions, plan_creation_playbook, layout_readme, pages_workflow, backend_workflow,
        BACKEND / "package.json", BACKEND / "package-lock.json", BACKEND / "tsconfig.json", BACKEND / "tsconfig.build.json",
        BACKEND / ".env.example", BACKEND / "README.md", BACKEND / "DEPENDENCIES.md", BACKEND / "PERSISTENCE_RUNBOOK.md", BACKEND / "ACCESS_RUNBOOK.md", BACKEND / "P4_WORKFLOW_RUNBOOK.md", BACKEND / "P5_ORDER_COD_RUNBOOK.md", BACKEND / "P6_INSTAPAY_PROOF_RUNBOOK.md", BACKEND / "P7_PAYMOB_HOSTED_CHECKOUT_RUNBOOK.md", BACKEND / "P8_WORKSPACE_PUBLIC_FLOW_RUNBOOK.md",
        BACKEND / "migrations/0001_core_schema.sql", BACKEND / "migrations/0002_invariants.sql", BACKEND / "migrations/0003_roles.sql", BACKEND / "migrations/0004_consultation_workflow_invariants.sql", BACKEND / "migrations/0005_p6_proof_invariants.sql", BACKEND / "migrations/0006_p7_card_gateway_invariants.sql", BACKEND / "migrations/0007_l4_transfer_reference_immutable.sql", BACKEND / "migrations/0008_l4_manual_instructions_snapshot.sql",
        BACKEND / "src/app.ts", BACKEND / "src/config.ts", BACKEND / "src/database-boundary.ts", BACKEND / "src/http-host.ts", BACKEND / "src/timestamp.ts", BACKEND / "src/persistence/migrations.ts", BACKEND / "src/persistence/idempotency.ts",
        BACKEND / "src/security/admin-security.ts", BACKEND / "src/security/admin-logging.ts", BACKEND / "src/security/admin-shell.ts",
        BACKEND / "src/workflows/p4-config.ts", BACKEND / "src/workflows/p4-validation.ts", BACKEND / "src/workflows/p4-repository.ts", BACKEND / "src/workflows/p4-public.ts", BACKEND / "src/workflows/p4-admin.ts",
        BACKEND / "src/workflows/p5-catalog.ts", BACKEND / "src/workflows/p5-config.ts", BACKEND / "src/workflows/p5-validation.ts", BACKEND / "src/workflows/p5-quote-token.ts", BACKEND / "src/workflows/p5-repository.ts", BACKEND / "src/workflows/p5-public.ts", BACKEND / "src/workflows/p5-admin.ts", BACKEND / "src/workflows/p6-capability.ts", BACKEND / "src/workflows/p6-image.ts", BACKEND / "src/workflows/p6-store.ts", BACKEND / "src/workflows/p6-repository.ts", BACKEND / "src/workflows/p6-workflow.ts", BACKEND / "src/workflows/p6-validation.ts", BACKEND / "src/workflows/p6-admin.ts",
        BACKEND / "src/workflows/p7-config.ts", BACKEND / "src/workflows/p7-paymob.ts", BACKEND / "src/workflows/p7-repository.ts", BACKEND / "src/workflows/p7-workflow.ts", BACKEND / "src/workflows/p7-webhook.ts",
        BACKEND / "src/workspace/p8-contract.ts", BACKEND / "src/workspace/p8-admin-client.ts", BACKEND / "src/workspace/p8-public-flow.ts", BACKEND / "src/workspace/p8-workspace.ts",
        BACKEND / "src/adapters/node.ts", BACKEND / "src/adapters/worker.ts", BACKEND / "src/adapters/admin-node.ts", BACKEND / "src/adapters/admin-worker.ts", BACKEND / "src/adapters/p4-node.ts", BACKEND / "src/adapters/p4-worker.ts", BACKEND / "src/adapters/p5-node.ts", BACKEND / "src/adapters/p5-worker.ts", BACKEND / "src/adapters/p6-node.ts", BACKEND / "src/adapters/p6-worker.ts",
        BACKEND / "test/config.test.ts", BACKEND / "test/database-boundary.test.ts", BACKEND / "test/http-contract.test.ts", BACKEND / "test/adapter-parity.test.ts", BACKEND / "test/source-boundary.test.ts", BACKEND / "test/p4-workflows.test.ts", BACKEND / "test/p5-orders.test.ts", BACKEND / "test/p6-proofs.test.ts", BACKEND / "test/p7-paymob.test.ts", BACKEND / "test/p8-workspace.test.ts",
        BACKEND / "test/admin-security.test.ts", BACKEND / "test/admin-adapter-parity.test.ts", BACKEND / "test/migration-and-recovery.test.ts", BACKEND / "test/invariants.test.ts",
        BACKEND / "test/support/access-fixtures.ts", BACKEND / "test/support/p4-fixtures.ts", BACKEND / "test/support/p5-fixtures.ts", BACKEND / "test/support/p6-fixtures.ts", BACKEND / "test/support/pglite.ts", BACKEND / "test/support/synthetic-backup.ts",
        WORKING_DOCS / "AGENT_RULES.md",
        WORKING_DOCS / "CHUNKING_MECHANISM.md",
        WORKING_DOCS / "CODE_ASSET_REUSE_MECHANISM.md",
        *(d / "SNAPSHOT_MANIFEST.json" for d in snapshot_dirs),
        pre_edit_snapshot / "SNAPSHOT_MANIFEST.json",
        assets / "brand/favicon-original.svg",
        assets / "brand/favicon.svg", assets / "brand/favicon.png",
        assets / "brand/apple-touch-icon.png",
        assets / "brand/logo-original.svg", assets / "brand/logo.svg", assets / "brand/logo-dark.svg",
        assets / "intro/product-cutout-showcase-manifest.json",
        *(assets / "intro" / "product-cutouts" / f"{product_id}.webp" for product_id in ("right-sofa", "flick", "couchy", "ety", "tri")),
        assets / "product-images/manifest.csv",
        assets / "room-covers/manifest.csv",
        assets / "product-images/gallery.json", assets / "models/catalog.json",
        assets / "product-tags.json", DEVELOPMENT / "scripts/build_pdp_image_variants.py", *external_scripts,
    ):
        if not required.is_file() or required.stat().st_size == 0:
            fail(f"required file missing or empty: {required.relative_to(ROOT)}")
    for snap_dir in (*snapshot_dirs, pre_edit_snapshot):
        snap_manifest = json.loads((snap_dir / "SNAPSHOT_MANIFEST.json").read_text(encoding="utf-8"))
        for entry in snap_manifest.get("files", []):
            snap_file = snap_dir / entry["path"]
            if not snap_file.is_file():
                fail(f"missing archived snapshot file: {snap_file.relative_to(ROOT)}")
            raw_snap = snap_file.read_bytes()
            if len(raw_snap) != entry["bytes"] or hashlib.sha256(raw_snap).hexdigest() != entry["sha256"]:
                fail(f"archived snapshot integrity mismatch: {snap_file.relative_to(ROOT)}")
    subprocess.run([sys.executable, str(DEVELOPMENT / "scripts/build_public_styles.py"), "--check"], check=True)
    html = subprocess.check_output(["node", str(DEVELOPMENT / "tests/support/public-document.js"), "index.html"], text=True)
    for page in (index, checkout, dashboard):
        page_html = page.read_text(encoding="utf-8")
        for href in (
            'href="assets/brand/favicon.svg"',
            'href="assets/brand/favicon.png"',
            'href="assets/brand/apple-touch-icon.png"',
        ):
            if href not in page_html:
                fail(f"{page.name} is missing favicon reference {href}")

    try:
        with (assets / "product-images/manifest.csv").open(encoding="utf-8", newline="") as manifest_file:
            image_rows = list(csv.DictReader(manifest_file))
        for row in image_rows:
            image_path = RUNTIME / row["asset_path"]
            if not image_path.is_file() or image_path.suffix.lower() != ".jpeg":
                fail(f"missing or incorrectly named product image: {row['asset_path']}")
            expected_stem = f"{row['product_id']}-{row['description']}"
            if image_path.stem != expected_stem:
                fail(f"product image filename does not match manifest: {row['asset_path']}")
            if hashlib.sha256(image_path.read_bytes()).hexdigest() != row["sha256"]:
                fail(f"product image hash mismatch: {row['asset_path']}")
        if len(image_rows) != 28:
            fail(f"expected 28 unique product images, found {len(image_rows)}")
        for bad_meta in assets.rglob("*"):
            if bad_meta.name in (".DS_Store", "__MACOSX") or bad_meta.name.startswith("._"):
                fail(f"forbidden OS metadata file in assets: {bad_meta.relative_to(ROOT)}")
            if "gemini_generated_image" in bad_meta.name.lower():
                fail(f"unrenamed Gemini_Generated_Image file in assets: {bad_meta.relative_to(ROOT)}")
        cutout_intro = json.loads((assets / "intro/product-cutout-showcase-manifest.json").read_text(encoding="utf-8"))
        cutout_products = cutout_intro.get("products", [])
        expected_cutout_ids = ("right-sofa", "flick", "couchy", "ety", "tri")
        expected_cutout_sources = {
            "right-sofa": ("476daad1-3cb4-422c-a09f-0d57ed3227a9_removalai_preview.png", "9b02e88aa346ee8d45dcb22837a6ee11ca66f2010068e8775cc8060cf38b80a5"),
            "flick": ("5914c331-cb53-48ea-8d23-654ee4e01519_removalai_preview.png", "594ce147c6bfbe947e6f0264fd460d135e3a259f02666495bf97e5c67d3a1e43"),
            "couchy": ("5e99274a-fbfe-4255-95bc-fde030ec4b69_removalai_preview.png", "e03fc9a6aa8ea68df6f7a6a27dbe67385e8c88d977ce62d874da8b3028673895"),
            "ety": ("d757da1b-69a0-41e2-bf73-26c483270c8a_removalai_preview.png", "62437f2e37b0801541f5e6addb9d2c02fa7f8a6e8e8082105ec650f8fe14c705"),
            "tri": ("85a81c7c-d53a-4a53-abe3-6698f4efe4de_removalai_preview.png", "42ed7c2113bccb74956095f92dae98c2731f020348f802f76ab96f7eb8e737d6"),
        }
        if (
            cutout_intro.get("intro") != "product-cutout-showcase-v1"
            or cutout_intro.get("format") != "webp"
            or cutout_intro.get("desktopAndMobileAssets") != "same responsive product cutouts"
            or tuple(entry.get("id") for entry in cutout_products) != expected_cutout_ids
        ):
            fail("assets/intro/product-cutout-showcase-manifest.json must define the five supplied responsive product-cutout WebPs in order")
        for entry in cutout_products:
            product_id = entry["id"]
            expected_path = f"assets/intro/product-cutouts/{product_id}.webp"
            image_path = RUNTIME / entry.get("asset", "")
            if entry.get("asset") != expected_path or not image_path.is_file():
                fail(f"missing or incorrectly named product-cutout intro asset: {expected_path}")
            image_bytes = image_path.read_bytes()
            if (
                image_bytes[:4] != b"RIFF"
                or image_bytes[8:12] != b"WEBP"
                or image_bytes[12:16] != b"VP8X"
                or not image_bytes[20] & 0x10
                or len(image_bytes) != entry.get("bytes")
                or hashlib.sha256(image_bytes).hexdigest() != entry.get("sha256")
            ):
                fail(f"product-cutout intro WebP byte/hash integrity mismatch: {expected_path}")
            image_size = [1 + int.from_bytes(image_bytes[24:27], "little"), 1 + int.from_bytes(image_bytes[27:30], "little")]
            source_data = entry.get("sourceData", {})
            provenance = entry.get("provenance", {})
            crop = provenance.get("crop", {})
            expected_source_file, expected_source_sha = expected_cutout_sources[product_id]
            if (
                image_size != entry.get("pixelSize")
                or source_data.get("w") != image_size[0]
                or source_data.get("h") != image_size[1]
                or not isinstance(source_data.get("tone"), list)
                or not isinstance(source_data.get("base"), dict)
                or provenance.get("sourceFile") != expected_source_file
                or provenance.get("sourceSha256") != expected_source_sha
                or provenance.get("uploadArchive", {}).get("originalName") != "no background.zip.txt"
                or provenance.get("uploadArchive", {}).get("sha256") != "e4930bcba3b9b97cba326d2f6a308a0ea31f5eb56a5632d6b51afdfb6a2bc930"
                or crop.get("width") != image_size[0]
                or crop.get("height") != image_size[1]
                or crop.get("alphaThresholdPercent") != 5
                or crop.get("safetyBorderPixels") != 23
            ):
                fail(f"product-cutout intro dimensions, alpha, or supplied-image provenance mismatch: {expected_path}")
            if expected_path not in html or not re.search(
                rf'{{ id: "{re.escape(product_id)}", src: "{re.escape(expected_path)}", w: {image_size[0]}, h: {image_size[1]},', html
            ):
                fail(f"index.html must preload and wire product-cutout {expected_path} with matching dimensions")
        if "data:image/webp;base64" in html.lower():
            fail("index.html must reference the localized product-cutout WebPs rather than carrying base64 imagery")
        with (assets / "room-covers/manifest.csv").open(encoding="utf-8", newline="") as rc_manifest_file:
            room_rows = list(csv.DictReader(rc_manifest_file))
        if len(room_rows) != 3 or [r["room_section"].lower() for r in room_rows] != ["living", "bedroom", "dining"]:
            fail("room-covers/manifest.csv must define Living, Bedroom, and Dining covers in order")
        for rrow in room_rows:
            rc_path = RUNTIME / rrow["asset_path"]
            rc_slug = rrow["room_section"].lower()
            if not rc_path.is_file() or rc_path.suffix.lower() != ".jpeg":
                fail(f"missing or non-jpeg room cover asset: {rrow['asset_path']}")
            if not rc_path.stem.startswith(f"{rc_slug}-") or len(rc_path.stem) <= len(rc_slug) + 3:
                fail(f"room cover must follow <section-name>-<short-description>.jpeg naming: {rrow['asset_path']}")
            rc_bytes = rc_path.read_bytes()
            if not rc_bytes.startswith(b"\xff\xd8\xff") or len(rc_bytes) != int(rrow["bytes"]) or hashlib.sha256(rc_bytes).hexdigest() != rrow["sha256"]:
                fail(f"room cover byte/hash/JPEG integrity mismatch: {rrow['asset_path']}")
            if rrow["asset_path"] not in html:
                fail(f"index.html must wire room cover {rrow['asset_path']} into #rm")
        tags = json.loads((assets / "product-tags.json").read_text(encoding="utf-8"))
        if tags.get("languages") != ["en", "ar"] or len(tags.get("products", [])) != 7:
            fail("product tags must cover all seven products in English and Arabic")
        if {product.get("id") for product in tags["products"]} != {row["product_id"] for row in image_rows}:
            fail("product tags and image manifest must cover the same product IDs")
        if any(not product.get("tags", {}).get("en") or not product.get("tags", {}).get("ar") for product in tags["products"]):
            fail("each product must have useful English and Arabic search terms")
        favicon = ET.parse(assets / "brand/favicon.svg").getroot()
        favicon_text = (assets / "brand/favicon.svg").read_text(encoding="utf-8")
        if (
            favicon.get("viewBox") != "0 0 1024 1024"
            or '<circle cx="512" cy="512" r="512" fill="#ffffff"' not in favicon_text
            or 'data-glyph="Inter-800-R"' not in favicon_text
            or 'fill="#000000"' not in favicon_text
            or 'fill-rule="evenodd"' not in favicon_text
        ):
            fail("favicon.svg must render a 1024x1024 #ffffff circle with the optically centered #000000 Inter 800 'R' vector glyph")
        for icon_name, expected_size in (("favicon.png", 512), ("apple-touch-icon.png", 180)):
            png = (assets / "brand" / icon_name).read_bytes()
            if (
                not png.startswith(b"\x89PNG\r\n\x1a\n")
                or struct.unpack(">II", png[16:24]) != (expected_size, expected_size)
                or png[25] != 6
            ):
                fail(f"invalid or non-RGBA PNG dimensions for {icon_name}")
        logo_orig_sha = hashlib.sha256((assets / "brand/logo-original.svg").read_bytes()).hexdigest()
        if logo_orig_sha != "9e1d56224ea63ec7df2080ad2a2f6b850844bd656c0a73db699d103838b806c5":
            fail("assets/brand/logo-original.svg must remain preserved byte-for-byte")
        for logo_name in ("logo.svg", "logo-dark.svg"):
            logo_root = ET.parse(assets / "brand" / logo_name).getroot()
            logo_text = (assets / "brand" / logo_name).read_text(encoding="utf-8")
            if logo_root.get("viewBox") != "20 14 1524 307" or "#ffffff" in logo_text.lower():
                fail(f"assets/brand/{logo_name} must use cropped viewBox='20 14 1524 307' without #ffffff fringe paths")
        gallery_json = json.loads((assets / "product-images/gallery.json").read_text(encoding="utf-8"))
        gallery_js_raw = (assets / "product-images/gallery.js").read_text(encoding="utf-8")
        gallery_js = json.loads(gallery_js_raw.split("=", 1)[1].strip().rstrip(";"))
        if gallery_json != gallery_js:
            fail("gallery.js must match gallery.json single source of truth")
        for pid, gentry in gallery_json.items():
            closeup = gentry.get("closeup", "")
            if not closeup or not (RUNTIME / closeup).is_file() or closeup == gentry.get("hero"):
                fail(f"{pid} must define a valid distinct closeup image in gallery.json")
            if not gentry.get("thumbPos") or not gentry.get("thumbOrigin") or float(gentry.get("thumbScale", 0)) < 1:
                fail(f"{pid} must define thumbnail crop framing in gallery.json")
        model_catalog = json.loads((assets / "models/catalog.json").read_text(encoding="utf-8"))
        model_js_raw = (assets / "models/catalog.js").read_text(encoding="utf-8")
        model_js = json.loads(model_js_raw.split("=", 1)[1].strip().rstrip(";"))
        if model_catalog.get("products") != model_js:
            fail("models/catalog.js must match models/catalog.json products")
        hashes_raw = (assets / "models/hashes.js").read_text(encoding="utf-8")
        hashes_js = json.loads(hashes_raw.split("=", 1)[1].strip().rstrip(";"))
        model_files = model_catalog.get("files", [])
        if len(model_files) != 22 or len(hashes_js) != 22:
            fail(f"expected 22 model files in catalog.json and hashes.js, found {len(model_files)} / {len(hashes_js)}")
        for model_entry in model_files:
            model_path = assets / "models" / model_entry["file"]
            if not model_path.is_file():
                fail(f"missing model file: {model_path.relative_to(ROOT)}")
            blob = model_path.read_bytes()
            if len(blob) != model_entry["bytes"]:
                fail(f"model byte-size mismatch: {model_entry['file']}")
            if hashlib.sha256(blob).hexdigest() != model_entry["sha256"]:
                fail(f"model sha256 mismatch: {model_entry['file']}")
            if hashes_js.get(f"assets/models/{model_entry['file']}") != model_entry["sha256"][:10]:
                fail(f"models/hashes.js cache-busting hash mismatch: {model_entry['file']}")
            if model_entry["format"] == "glb" and not blob.startswith(b"glTF"):
                fail(f"invalid GLB header: {model_entry['file']}")
            if model_entry["format"] == "usdz" and not blob.startswith(b"PK"):
                fail(f"invalid USDZ archive header: {model_entry['file']}")
        arch_3d_manifest_path = SOURCE_REFERENCE / "3d_models/MANIFEST.json"
        if not arch_3d_manifest_path.is_file():
            fail("missing archive/3d_models/MANIFEST.json for archived old & new 3D models")
        arch_3d = json.loads(arch_3d_manifest_path.read_text(encoding="utf-8"))
        if arch_3d.get("active_set") != "older_original":
            fail("archive/3d_models/MANIFEST.json must mark older_original as active_set")
        old_entries = arch_3d.get("older_original", {}).get("files", [])
        new_entries = arch_3d.get("newer_replacement", {}).get("files", [])
        raw_entries = arch_3d.get("newer_replacement", {}).get("raw_uploads", [])
        if len(old_entries) != 6 or len(new_entries) != 6 or len(raw_entries) != 2:
            fail("archive/3d_models/MANIFEST.json must archive all 6 older, 6 newer normalized, and 2 raw uploaded 3D model files")
        for a_entry in (*old_entries, *new_entries, *raw_entries):
            a_path = ROOT / a_entry["archive_path"]
            if not a_path.is_file():
                fail(f"missing archived 3D model file: {a_entry['archive_path']}")
            a_blob = a_path.read_bytes()
            if len(a_blob) != a_entry["bytes"] or hashlib.sha256(a_blob).hexdigest() != a_entry["sha256"]:
                fail(f"archived 3D model hash/size mismatch: {a_entry['archive_path']}")
        for old_entry in old_entries:
            if old_entry.get("active_path") != f"runtime/assets/models/{old_entry['file']}":
                fail(f"archived 3D active path must point to runtime/assets/models: {old_entry['file']}")
            active_blob = (assets / "models" / old_entry["file"]).read_bytes()
            if hashlib.sha256(active_blob).hexdigest() != old_entry["sha256"]:
                fail(f"active assets/models/{old_entry['file']} must match older_original archived model")
            new_match = next((n for n in new_entries if n["file"] == old_entry["file"]), None)
            if not new_match or new_match["sha256"] == old_entry["sha256"]:
                fail(f"archive/3d_models must preserve distinct older and newer versions of {old_entry['file']}")
    except (OSError, KeyError, ValueError, json.JSONDecodeError, ET.ParseError, struct.error) as exc:
        fail(f"asset inventory validation failed: {exc}")

    if html.count('id="sb"') != 1 or html.count('id="sb2"') != 1:
        fail("expected exactly one integrated and one floating search input")
    if html.count('aria-label="Search"') != 2 or html.count('aria-label="Search furniture"') != 2:
        fail("both search buttons and comboboxes must retain accessible names")
    if '<meta name="viewport"' not in html or "@media" not in html:
        fail("viewport metadata or responsive CSS is missing")
    if 'e.key=="Escape"' not in html:
        fail("keyboard Escape handling for closing search/dialogs is missing")
    if html.count('id="searchResults"') != 1 or 'id="rs"' in html or 'id="rs2"' in html:
        fail("search must use one shared result panel, not duplicated result lists")
    if html.count('aria-controls="searchResults"') != 2:
        fail("both search inputs must control the one shared results panel")
    checkout_html = subprocess.check_output(["node", str(DEVELOPMENT / "tests/support/public-document.js"), "checkout.html"], text=True)
    dashboard_html = dashboard.read_text(encoding="utf-8")
    robots_text = robots.read_text(encoding="utf-8")
    policy_dialog = re.search(r'<dialog class="rf-policy-dialog" id="rfPolicyDialog".*?</dialog>', html, re.S)
    policy_ids = ("delivery-policy", "returns-policy", "warranty-policy", "privacy-policy", "terms-policy")
    policy_contract = (
        policy_dialog
        and '<section id="policies"' not in html
        and '<meta name="description" content="Explore RIGHT FURNITURE premium solid natural wood furniture, with a 1-year warranty.">' in html
        and '<meta name="robots" content="noindex,nofollow,noarchive">' in html
        and '<meta name="robots" content="noindex,nofollow,noarchive">' in checkout_html
        and '<link rel="canonical"' not in html
        and '<link rel="canonical"' not in checkout_html
        and 'User-agent: *' in robots_text
        and 'Allow: /' in robots_text
        and 'Disallow: /' not in robots_text
        and all(f'id="{policy_id}"' in policy_dialog.group(0) for policy_id in policy_ids)
        and all(
            f'href="#{policy_id}" data-rf-action="openPolicyDialog" data-rf-policy="{policy_id}"' in html
            for policy_id in policy_ids
        )
        and all(text in policy_dialog.group(0) for text in (
            "The fixed shipping fee is EGP 1,000.",
            "Customers may inspect the item before accepting shipment.",
            "support is available for 14 days, with repair, replacement, or refund",
            "1-year warranty",
            "+20 1222290290",
        ))
        and not re.search(r"(?:currently in staging|No connected customer-data flow|change-of-mind|free-reason)", policy_dialog.group(0), re.I)
        and "mailto:" not in policy_dialog.group(0)
        and "@" not in policy_dialog.group(0)
        and "Furniture delivered across Egypt" not in html
        and "Across Egypt" not in html
    )
    if not policy_contract:
        fail("the static staging site must keep public policy content in the footer-opened dialog, use phone-only support, and preserve the noindex SEO posture without a production canonical")
    if re.search(r"(?<!\.)\b(?:demo|preview|prototype)\b", checkout_html, re.I):
        fail("checkout.html must not contain demo, preview, or prototype copy")
    if re.search(r"(?<!\.)\b(?:demo|preview|prototype)\b", html, re.I):
        fail("index.html must not contain demo, preview, or prototype copy")
    for doc_name, doc_text in (("index.html", html), ("checkout.html", checkout_html)):
        if "co-sec-note" in doc_text or re.search(r"PCI-compliant payment provider|For security,\s*card payments redirect", doc_text, re.I):
            fail(f"{doc_name} must not contain the removed PCI redirect security note")
    if '<section id="coView" hidden aria-label="Your cart">' not in html or "function openCheckout(" not in html or "function closeCheckout(" not in html:
        fail("index.html must embed the single-page cart review with openCheckout/closeCheckout")
    if 'location.replace("./"+(location.search||"")+"#checkout")' not in checkout_html:
        fail("checkout.html must act as an instant query-preserving redirect bridge to ./#checkout")
    if (
        'id="sec-order-help">Order assistance' not in html
        or 'href="tel:+201222290290">Call +20 1222290290' not in html
        or re.search(r'(?:checkoutForm|checkoutSubmitBtn|checkoutUnavailable|name="paymentMethod")', html)
        or re.search(r'(?:Online orders are not connected|Checkout is not connected|not sent or saved|Checkout unavailable)', html)
    ):
        fail("the cart review must direct customers to phone assistance without collecting checkout, payment, or request data")
    if html.count('src="assets/brand/logo.svg"') < 3 or html.count('src="assets/brand/logo-dark.svg"') < 4:
        fail("index.html must wire assets/brand/logo.svg on light surfaces and assets/brand/logo-dark.svg on dark surfaces")
    if "rf-crumb" in html or "rf-crumb-brand" in html:
        fail("product overlay (#ov) must not render any brand logo or .rf-crumb bar")
    if dashboard_html.count('src="assets/brand/logo.svg"') < 1 or 'src="assets/brand/logo.svg"' not in checkout_html:
        fail("dashboard.html and checkout.html must wire assets/brand/logo.svg")
    dashboard_contract = (
        '<title>RIGHT FURNITURE · Staff workspace</title>' in dashboard_html
        and '<meta name="robots" content="noindex,nofollow">' in dashboard_html
        and '<h1 id="workspace-title">Staff workspace</h1>' in dashboard_html
        and 'Secure connection required' in dashboard_html
        and 'authorised staff access and the secure backend connection are configured' in dashboard_html
        and all(f'<h2>{area}</h2>' in dashboard_html for area in ("Orders", "Customers", "Custom calls", "Analytics"))
        and 'No records are displayed or stored in this page.' in dashboard_html
        and not re.search(r"(?:demo|preview|sample)", dashboard_html, re.I)
        and not re.search(r"(?:const PRODUCTS|const ORDERS|const CUSTOMERS|const CONSULTATIONS|API\.|fetch\(|localStorage|sessionStorage|type=\"password\"|<input|<button|DASHBOARD_PREVIEW_MODE)", dashboard_html, re.I)
    )
    if not dashboard_contract:
        fail("dashboard.html must remain a zero-record staff-workspace shell with no public mock data, fake login, or backend wiring")
    p8_source = "\n".join((BACKEND / "src" / "workspace" / name).read_text(encoding="utf-8") for name in (
        "p8-contract.ts", "p8-admin-client.ts", "p8-public-flow.ts", "p8-workspace.ts",
    ))
    if re.search(r"(?:fetch\(|XMLHttpRequest|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|process\.env|Deno\.env)", p8_source, re.I):
        fail("P8 workspace/public-flow contracts must remain injected, unmounted, and free of browser persistence or environment reads")
    if "/api/v1/" in html or "/api/v1/" in checkout_html or "/api/v1/" in dashboard_html:
        fail("static runtime documents must not be wired to P8 or any backend API route before P9/P0b activation")
    if gallery_json.get("right-bed", {}).get("hero") != "assets/product-images/right-bed/right-bed-mattress-front.jpeg":
        fail("right-bed hero image must use right-bed-mattress-front.jpeg")
    intro_main = re.search(r'<main id="intro"[^>]*>(.*?)</main>', html, re.S)
    intro_style = re.search(r'<style id="rf-intro-styles">(.*?)</style>', html, re.S)
    intro_source_start = html.find("/* Scoped intro (#intro): supplied Product Cutout Showcase")
    intro_source_end = html.find("\n/* shop */", intro_source_start)
    intro_source = html[intro_source_start:intro_source_end] if intro_source_start >= 0 and intro_source_end >= 0 else ""
    if (
        not intro_main
        or not intro_style
        or not intro_source
        or '<header class="hero"' in html
        or 'id="hc"' in html
        or "const HERO_IDS=" in html
        or "function showHero(" in html
        or "DESKTOP_POOL" in html
        or "MOBILE_POOL" in html
        or "wheelLocked" in html
        or "intro-brand" in html
        or "intro-card" in html
        or 'class="rf-cutout-sr">Right Furniture featured collection</h1>' not in intro_main.group(1)
        or any(token in intro_main.group(1) for token in ("introLiquidCanvas", "intro-fb", "intro-text", "intro-button", "intro-ring", "<canvas", "<article"))
    ):
        fail("storefront must use the supplied no-copy product-cutout #intro rather than the replaced print, wheel, or liquid-morph hero")
    intro_css = intro_style.group(1)
    if (
        'const meta = document.createElement("small")' in intro_source
        or "info.append(meta, description, footer)" in intro_source
        or "info.append(description, footer);" not in intro_source
        or "#intro .rf-cutout-info small" in intro_css
    ):
        fail("intro captions must show editorial description/action only, not catalog type or finish metadata")
    required_cutout_css = (
        "height:100svh",
        "min-height:min(560px,100svh)",
        "touch-action:pan-y",
        "--cutout-stage-header:",
        "--cutout-stage-footer:",
        "--cutout-rail-size:clamp(36px,3vw,42px)",
        "#intro .rf-cutout-word {",
        "#intro .rf-cutout-product {",
        "#intro .rf-cutout-shadow {",
        "#intro .rf-cutout-thumbnails {",
        "#intro .rf-cutout-controls {",
        "@media (max-aspect-ratio:9/10)",
    )
    if (
        any(value not in intro_css for value in required_cutout_css)
        or "whenHeroReady: () => heroReady" not in intro_source
        or "Promise.all([fontsReady, ...products.map(product => decodeImage(product.src))])" not in intro_source
        or "await waitCriticalVisuals();" not in html
        or "setTimeout(hideSplash,3500)" in html
        or "waitCriticalVisuals(750)" in html
        or "cursor:none" in intro_css
        or any(token in intro_source for token in ("canvas", "WebGL", "THREE", "data:image", "scattered-prints", "room-1.webp"))
    ):
        fail("product-cutout intro must retain its local responsive product imagery, splash-readiness promise, scoped depth physics, and normal cursor")
    if (
        any(token not in intro_css for token in (
            "--cutout-inset-block-start:", "--cutout-inset-inline-end:", "--cutout-inset-block-end:", "--cutout-inset-inline-start:",
            "#intro .rf-cutout-thumbnails { position:absolute; top:50%; right:var(--cutout-inset-inline-end);",
            "#intro .rf-cutout-controls { position:absolute; bottom:var(--cutout-inset-block-end); left:50%;",
            "#intro .rf-cutout-thumbnails { right:auto; bottom:calc(var(--cutout-inset-block-end) + 48px); left:50%; flex-direction:row; transform:translateX(-50%); }",
            "#intro .rf-cutout-controls { right:auto; bottom:var(--cutout-inset-block-end); left:50%; width:max-content; transform:translateX(-50%); justify-content:center; }",
            "@media (max-width:700px)",
            "#intro .rf-cutout-thumbnails { display:none; }",
            "#intro::before { content:none; }",
            "opacity:.30",
            'button[aria-current="true"] { opacity:.62',
        ))
        or "top:58%" in intro_css
        or re.search(r"#intro::before\s*\{[^}]*rgba\(255,255,255", intro_css, re.I)
    ):
        fail("intro must keep crisp copy, a quiet desktop rail, hidden phone thumbnails, centered controls, and safe-area bounds without clipping")
    if 'src="assets/product-tags.js"' not in html or "function normalizeSearchText(" not in html or "function productSearchTags(" not in html:
        fail("index.html must load assets/product-tags.js and normalize EN + AR hidden search tags")
    tags_json = json.loads((assets / "product-tags.json").read_text(encoding="utf-8"))
    tags_js_raw = (assets / "product-tags.js").read_text(encoding="utf-8")
    tags_js_match = re.search(r"window\.RF_PRODUCT_TAGS\s*=\s*(\{.*\})\s*;?\s*$", tags_js_raw, re.S)
    if not tags_js_match or json.loads(tags_js_match.group(1)) != tags_json:
        fail("assets/product-tags.js must stay byte-for-byte in sync with assets/product-tags.json")
    tag_products = {p["id"]: p["tags"] for p in tags_json.get("products", [])}
    if set(tag_products) != {"right-sofa", "flick", "right-bed", "couchy", "ety", "drobe-3", "tri"} or any(
        not tag_products[pid].get("en") or not tag_products[pid].get("ar") for pid in tag_products
    ):
        fail("assets/product-tags.json must provide non-empty English and Arabic hidden tags for all 7 products")
    if (
        '<section id="subscribe" aria-labelledby="subscribeTitle">' not in html
        or 'For questions about the collection, delivery, or a tailored piece, speak with RIGHT FURNITURE.' not in html
        or '<a class="btn acc" href="tel:+201222290290">Call +20 1222290290</a>' not in html
        or re.search(r'(?:id="nlPhone"|submitSubscribe\(|subscribeForm|rf-subscribers)', html)
    ):
        fail("the collection-help panel must use a direct phone link rather than a disconnected subscription form")
    rooms_at = html.find('<section id="rooms"')
    shop_at = html.find('<section id="shop"')
    custom_at = html.find('<section id="custom"')
    newsletter_at = html.find('<section id="subscribe" aria-labelledby="subscribeTitle"><div class="nl rv"><div class="nl-copy"><h2 id="subscribeTitle">Rooms worth coming home to.</h2>')
    custom_dialog = re.search(r'<dialog class="rf-consultation" id="rfCustomDialog".*?</dialog>', html, re.S)
    custom_runtime_start = html.find('let customFocusReturn=null;function openCustomConsultation()')
    custom_runtime_end = html.find('/* all products: same site, shop section only, curtain transition */', custom_runtime_start)
    custom_runtime = html[custom_runtime_start:custom_runtime_end] if custom_runtime_start >= 0 and custom_runtime_end > custom_runtime_start else ""
    custom_markup_match = re.search(r'<section id="custom".*?</section>', html, re.S)
    custom_markup = custom_markup_match.group(0) if custom_markup_match else ""
    if (
        not (rooms_at >= 0 and rooms_at < shop_at < custom_at < newsletter_at)
        or '<section id="custom"' not in html[shop_at:newsletter_at]
        or html.count('<section id="custom"') != 1
        or 'section{padding:110px var(--pad) 0;max-width:1440px;margin:auto}' not in html
        or '.rf-custom{position:relative;isolation:isolate;overflow:hidden;border:1px solid rgba(184,146,58,.34);border-radius:22px;background:var(--tint);color:var(--ink);padding:clamp(28px,5vw,56px);display:grid;grid-template-columns:minmax(0,1fr) auto' not in html
        or '.rf-custom::before{content:"";position:absolute;inset:12px;border:1px solid rgba(184,146,58,.22)' not in html
        or '.rf-custom-actions{display:flex;flex-wrap:wrap;gap:10px}.rf-custom-actions .btn{height:50px;min-height:50px;flex:0 0 auto;background:var(--ink)}' not in html
        or re.search(r'\.rf-custom-actions\{[^}]*border-(?:left|top):', html)
        or '#custom{max-width:none;margin:0;padding:110px 0 0}' in html
        or re.search(r'\.rf-custom\{[^}]*background:var\(--ink\)', html)
        or 'body.allp #top,body.allp #rooms,body.allp #custom,body.allp #subscribe,body.allp .more{display:none}' not in html
        or html.count('href="#custom"') != 3
        or custom_markup.count('<button') != 1
        or 'data-rf-action="openCustomConsultation">Talk to our team' not in custom_markup
        or any(token in custom_markup for token in ('rf-custom-path', 'Request a design call'))
        or not custom_dialog
        or 'aria-describedby="rfConsultationDescription"' not in custom_dialog.group(0)
        or 'id="rfConsultationCall" href="tel:+201222290290">Call +20 1222290290' not in custom_dialog.group(0)
        or re.search(r'(?:<form|<input|type="submit"|fetch\(|localStorage|not connected|not sent|not saved)', custom_dialog.group(0), re.I)
        or not custom_runtime
        or re.search(r'(?:fetch\(|localStorage|JSON\.stringify|RF_CUSTOM_CONSULTATION_ENDPOINT)', custom_runtime)
        or 'data-rf-action="openCustomConsultation" data-rf-product="${p.id}"' not in html
    ):
        fail("Custom Furniture & Spaces must sit above the collection-help panel, expose one direct phone conversation action, and avoid collecting a disconnected request")
    if re.search(r'(?:call|appointment).{0,40}(?:confirmed|scheduled)|(?:confirmed|scheduled).{0,40}(?:call|appointment)', custom_dialog.group(0), re.I):
        fail("the custom conversation dialog must not claim a confirmed or scheduled call")
    if 'class="d3"' in html or ".d3{" in html or '<span class="d3">' in html:
        fail("shop product cards must not render the .d3 '3D' badge")
    if "const ROOM_COVERS=" not in html or "ROOM_COVERS.map(" not in html:
        fail("#rm room category cards must render from ROOM_COVERS")
    if "rf-pdp-split" in html or "const RF_DEFAULT_SPLIT=60" not in html or "rfSplitPct=RF_DEFAULT_SPLIT;" not in html:
        fail("product overlay split handle must reset to RF_DEFAULT_SPLIT (60%) on every openP without sessionStorage persistence")
    product_style = re.search(r'<style id="rf-product-checkout">(.*?)</style>', html, re.S)
    pcss = product_style.group(1) if product_style else ""
    if not pcss or not re.search(r"\.rf-product-layout\{[^}]*--rf-split:60%;--rf-rpad:[^;]+;--rf-sbw:0px;[^}]*height:100dvh", pcss) or ".rf-3d-stage #dvi{display:none}" not in pcss:
        fail("product overlay must lock viewport height to 100dvh, define --rf-split:60% and --rf-rpad/--rf-sbw width tokens, and keep 3D stage frameless")
    if any(tok in html for tok in ("rf-pdp-top", "rfThumbCount", "rf-thumb-count", "rf-prof-note", "rfProfNote", "rf-scale-note", "rf-finish-chip", "rf-finish-swatch", ">Gallery<")):
        fail("product overlay must remain ultra-minimal without top menu bar, Gallery/counter text, callout boxes, or standalone Finish swatch chip")
    if not re.search(r"\.rf-product-body\{[^}]*grid-template-columns:minmax\(340px,var\(--rf-split,60%\)\) 18px minmax\(340px,1fr\)", pcss) or 'id="rfSplitHandle"' not in html or 'role="separator"' not in html:
        fail("desktop product overlay must use a resizable 2-column grid with default 60% split and an accessible #rfSplitHandle separator")
    if (
        not re.search(r"\.rf-left-col\{[^}]*height:100%;margin:0;max-width:none;width:auto;overflow:hidden", pcss)
        or not re.search(r"\.rf-right-col\{[^}]*height:100%;margin:0;max-width:none;width:auto;overflow:hidden", pcss)
        or not re.search(r"\.rf-card-sec\{[^}]*margin:0;max-width:none;padding-top:0;padding-inline:0", pcss)
        or not re.search(r"\.rf-buy-dock\{flex:none;max-width:none", pcss)
        or not re.search(r"\.rf-main-stage\{[^}]*flex:1 1 auto;min-height:0", pcss)
    ):
        fail("PDP grid sections must reset the storefront section margin/max-width/padding leak so both columns stretch and right-card sections stay flush")
    if not re.search(r"\.rf-gallery-thumbs\{[^}]*display:flex;[^}]*overflow-x:auto;overflow-y:hidden", pcss):
        fail("product thumbnails must render as a clean horizontal selector strip underneath the main stage")
    if (
        not re.search(r"\.rf-gallery-frame\{[^}]*border:0;border-radius:0;background:transparent;display:flex;align-items:center;justify-content:center;overflow:hidden", pcss)
        or not re.search(r"\.rf-gallery-frame img#rfGalleryImage\{[^}]*border:0;border-radius:0;background:transparent;box-shadow:none;object-fit:contain", pcss)
        or "rfGalleryBg" in html
        or "function fitProductPhoto(" not in html
        or 'id="rfStageViewport"' not in html
    ):
        fail("primary photo & 3D stage must render frameless, borderless, uncropped, and without background color inside #rfStageViewport")
    if not re.search(r"\.rf-stage-bar\{[^}]*display:flex;align-items:center", pcss):
        fail("product overlay Photo/3D toggle bar (.rf-stage-bar) must sit cleanly above #rfStageViewport")
    if (
        "m.userData.sz=s" not in html
        or "const RF_DEFAULT_SPLIT=60,RF_3D_FILL_W=.8,RF_3D_FILL_H=.82" not in html
        or "sw*.5/(t*a*RF_3D_FILL_W)" not in html
        or "sh*.5/(t*RF_3D_FILL_H)" not in html
    ):
        fail("product 3D stage must use named conservative frustum-fill constants from model bounds and the live stage aspect ratio")
    if (
        "function waitCriticalVisuals(" not in html
        or '<script src="assets/vendor/three-bundle.js">' in html
        or "function ensureThree()" not in html
        or 's.src="assets/vendor/three-bundle.js"' not in html
        or 'src="assets/models/hashes.js"' not in html
    ):
        fail("index.html must lazy-load three-bundle.js via ensureThree(), load models/hashes.js, and gate splash dismissal on waitCriticalVisuals")
    open_product = re.search(r"function openP\(i,el\)\{[^\n]+", html)
    visible_photo_contract = (
        "function productImageProgression(image)" in html
        and "pdp480Webp,image.pdp800Webp,image.webp" in html
        and 'heroProgression=WEBP_OK&&typeof productImageProgression==="function"?productImageProgression(heroImage):[]' in html
        and 'id="rfGalleryImage" src="${heroUrl}" width="${heroImage.w||1200}" height="${heroImage.h||900}"' in html
        and 'afterPaint=typeof requestAnimationFrame==="function"?requestAnimationFrame:fn=>fn()' in html
        and "const queueUpgrade=state=>" in html
        and "const candidate=new Image()" in html
        and 'candidate.fetchPriority="low"' in html
        and 'candidate.onload=()=>Promise.resolve(typeof candidate.decode==="function"&&candidate.decode())' in html
        and "state.id!==requestId" in html
        and 'img.fetchPriority=current===0?"high":"auto"' in html
        and 'img.loading="eager"' in html
        and 'img.addEventListener("error",recover)' in html
        and 'recovering=true;requestId++;progression=null;img.srcset="";img.sizes="";img.classList.remove("rf-quality-upgrading");img.src=x.src' in html
        and "RF_PDP_IMAGE_SIZES" not in html
        and "function productImageSrcset" not in html
        and "function bindProductHeroWarmers" not in html
        and "function scheduleGalleryNeighborWarm" not in html
    )
    if not visible_photo_contract or not open_product or "ensureThree" in open_product.group(0):
        fail("the PDP must serve its light WebP first, promote only already-loaded medium/full candidates in sequence, retain an eager high-priority hero with JPEG recovery, avoid speculative gallery/card prefetching, and keep 3D off the Photo-stage critical path")
    for slug, g_entry in gallery_json.items():
        for wkey in ("heroWebp", "cardWebp"):
            wp = RUNTIME / g_entry.get(wkey, "")
            if not wp.is_file() or not wp.read_bytes().startswith(b"RIFF"):
                fail(f"missing or invalid WebP derivative {wkey} for {slug}: {wp}")
        for im_entry in g_entry.get("images", []):
            responsive_paths = {}
            for wkey in ("pdp480Webp", "pdp800Webp", "webp", "thumbWebp"):
                wp = RUNTIME / im_entry.get(wkey, "")
                if not wp.is_file() or not wp.read_bytes().startswith(b"RIFF"):
                    fail(f"missing or invalid gallery WebP {wkey} for {slug}: {wp}")
                responsive_paths[wkey] = wp
            if (
                responsive_paths["pdp480Webp"].stat().st_size >= responsive_paths["pdp800Webp"].stat().st_size
                or responsive_paths["pdp800Webp"].stat().st_size >= responsive_paths["webp"].stat().st_size
            ):
                fail(f"{slug} responsive PDP candidates must become progressively lighter: {im_entry.get('src')}")
    for rc_stem in ("living-sunlit-lounge-suite", "bedroom-sunlit-suite-bed-wardrobe", "dining-sunlit-beechwood-table-set"):
        for suf in (".webp", ".card.webp"):
            rc_wp = assets / "room-covers" / f"{rc_stem}{suf}"
            if not rc_wp.is_file() or not rc_wp.read_bytes().startswith(b"RIFF"):
                fail(f"missing or invalid room-cover WebP derivative: {rc_wp}")
    if not re.search(r'\.rf-main-stage\[data-stage-mode="3d"\] \.rf-stage-orbs\{[^}]*opacity:1', pcss) or 'class="rf-stage-orb rf-ar-orb"' not in html:
        fail("switching to 3D must animate a circular AR button into view beside the Photo/3D toggle")
    if (
        not re.search(r"\.rf-details-card\{flex:1 1 auto;min-height:0;width:100%;padding:[^;]*var\(--rf-rpad\)[^;]*;overflow-y:auto", pcss)
        or 'id="rfProfList"' not in html
        or 'id="rfDimBars"' not in html
        or 'rf-detail-craft' not in html
        or 'id="rfSpecFinish"' not in html
        or "function syncRightDockWidth()" not in html
    ):
        fail("right-column details section must span 100% uniform width (--rf-rpad + syncRightDockWidth), render full-width Dimensions & Craft profile gold bars, and list Finish in Specifications")
    if not re.search(r"\.rf-buy-dock\{flex:none;max-width:none;overflow:hidden;margin:10px calc\(var\(--rf-rpad\) \+ var\(--rf-sbw,0px\)\) [^;]+ var\(--rf-rpad\)", pcss) or 'id="rfBuyDock"' not in html or 'data-product-id="' not in html or 'data-variant-id="' not in html:
        fail("right-column bottom buying card (#rfBuyDock) must align pixel-for-pixel with #rfDetailsCard (--rf-rpad + --rf-sbw) and expose backend-ready product/variant data attributes")
    if not re.search(r"@media\(max-width:859px\)[\s\S]*?\.rf-split-handle\{display:none\}[\s\S]*?\.rf-buy-dock\{[^}]*position:sticky;bottom:0", pcss):
        fail("mobile product overlay (<860px) must hide the desktop split handle and dock #rfBuyDock cleanly at the bottom")
    if 'id="rfStageToggle"' not in html or 'id="rf3dSplash"' not in html or "pv=new V(c,1,1);pv.autoFloor=1;" not in html:
        fail("product overlay must include Photo/3D toggle, 3D loading splash screen, and Intro-grade VSM shadows")
    shared_style = re.search(r'<style id="rf-shared-menu-search">(.*?)</style>', html, re.S)
    if not shared_style or "#searchResults.rs{z-index:120" not in shared_style.group(1):
        fail("shared search panel must stack above the dimming overlay/floating nav")
    if html.count('class="rf-menu__panel" data-rf-menu-panel') != 2 or html.count('class="rf-menu__trigger" type="button" data-rf-menu-trigger') != 2:
        fail("both nav surfaces must render the shared category dropdown component")
    if html.count("function categoryMenuMarkup()") != 1 or html.count('handle:"right-beds"') != 1:
        fail("category menu data must have one shared source of truth")
    if any(token in html for token in (
        'handle:"right-bedsides"', 'label:"RIGHT BEDSIDES"', 'handle:"right-dressers"',
        'label:"RIGHT DRESSERS"', 'handle:"next-day-delivery"', 'label:"NEXT-DAY DELIVERY"',
    )):
        fail("category navigation must not advertise empty, next-day, or otherwise unconfirmed collections")
    floating_nav = re.search(r'<nav id="nav"[^>]*>(.*?)</nav>', html, re.S)
    hero_nav = re.search(r'<div class="ht">.*?<nav>(.*?)</nav>', html, re.S)
    if not floating_nav or not hero_nav or any(
        '<a href="#shop">Shop</a>' not in nav or 'aria-label="Categories"' not in nav
        for nav in (floating_nav.group(1), hero_nav.group(1))
    ):
        fail("Shop must remain a standalone link and Categories a separate dropdown on both navs")
    if html.count("function matchingProducts(term)") != 1 or html.count("function searchResultMarkup(m)") != 1:
        fail("search matcher/renderer must each have one shared implementation")

    style_match = re.search(r"<style>(.*?)</style>", html, re.S)
    if not style_match:
        fail("linked application stylesheet projection not found")
    css = style_match.group(1)
    nl_rules = re.findall(r"\.nl\s*\{([^{}]*)\}", css)
    footer_rules = re.findall(r"footer\s*\{([^{}]*)\}", css)
    root_rule = re.search(r":root\s*\{([^{}]*)\}", css)
    if not nl_rules or not footer_rules or not root_rule:
        fail("could not inspect mailing-list/footer/root color rules")
    nl_background_rules = [rule for rule in nl_rules if "background:" in rule]
    footer_background_rules = [rule for rule in footer_rules if "background:" in rule]
    if not nl_background_rules or not footer_background_rules:
        fail("mailing-list/footer background declarations are missing")
    if "background:var(--ink)" not in nl_background_rules[-1] or "background:var(--ink)" not in footer_background_rules[-1]:
        fail("mailing-list and final footer backgrounds must use the same --ink token")
    if not re.search(r"--ink:\s*#0a0a0a\b", root_rule.group(1)):
        fail("expected black-and-gold --ink token definition to remain present")
    if (
        "#coView[hidden]{display:none!important}" not in html
        or "html{min-height:100%;background:var(--ink);scroll-behavior:smooth;scroll-padding-top:90px;overscroll-behavior-y:none}" not in css
        or "body{min-height:100dvh;" not in css
        or "overscroll-behavior-y:none" not in css
        or "body.cop>footer#why{display:none!important}" not in html
        or "footer>.fi{display:block}" not in css
        or ".fi{max-width:1440px;margin:auto;padding:clamp(56px,8vw,110px) var(--pad) min(12px,env(safe-area-inset-bottom,0px))}" not in css
        or "padding:56px 0 clamp(16px,2vw,24px)" not in css
        or ".fi .fb{align-items:flex-start;padding:42px 0 16px}" not in css
        or ".wh{display:block;max-width:760px;padding-bottom:44px}" not in css
        or "display:flex;flex-direction:column;align-items:flex-start;gap:0;min-width:0;background:var(--ink)" not in css
        or "aspect-ratio:1;border-radius:50%;display:grid;place-items:center;flex:0 0 58px" not in css
        or re.search(r"footer\s+div\s*\{", css)
    ):
        fail("checkout and footer contracts must keep the terminal canvas contained and the Why-us component geometry independently scoped")

    workflow = pages_workflow.read_text(encoding="utf-8")
    for required_line in (
        "branches: [main]", "actions/configure-pages@v5",
        "actions/upload-pages-artifact@v4", "actions/deploy-pages@v4",
    ):
        if required_line not in workflow:
            fail(f"Pages workflow is missing expected configuration: {required_line}")
    if "cp -R runtime/. _site/" not in workflow or "archive-extras/ is never published" not in workflow:
        fail("Pages workflow must publish runtime/ only and exclude archive-extras/")

    executable: list[tuple[str, str]] = []
    for page in (index, checkout, dashboard):
        collector = ScriptCollector()
        collector.feed(page.read_text(encoding="utf-8"))
        page_scripts = [
            (page.name, code) for attrs, code in collector.scripts
            if not attrs.get("src") and attrs.get("type", "").lower() in ("", "text/javascript", "application/javascript", "module")
        ]
        # dashboard.html is deliberately a zero-record, no-client-state workspace
        # shell until an authorised server-hosted workspace exists. The storefront
        # and checkout bridge remain the only static documents with executable JS.
        if page_scripts:
            fail(f"inline executable scripts must be extracted in {page.name}")
        if not collector.scripts and page is not dashboard:
            fail(f"no external executable scripts found in {page.name}")
        executable.extend(page_scripts)
    with tempfile.TemporaryDirectory(prefix="rf-js-check-") as temp_dir:
        for index_number, (page_name, code) in enumerate(executable):
            script_path = Path(temp_dir) / f"{page_name}-inline-{index_number}.js"
            script_path.write_text(code, encoding="utf-8")
            result = subprocess.run(["node", "--check", str(script_path)], capture_output=True, text=True)
            if result.returncode:
                fail(f"inline JavaScript syntax check failed in {page_name}: {result.stderr.strip()[:1200]}")
    for external_script in external_scripts:
        result = subprocess.run(["node", "--check", str(external_script)], capture_output=True, text=True)
        if result.returncode:
            fail(f"external JavaScript syntax check failed in {external_script.relative_to(ROOT)}: {result.stderr.strip()[:1200]}")

    print(f"PASS: {len(executable)} inline and {len(external_scripts)} external JavaScript blocks parse successfully")
    subprocess.run([sys.executable, str(SOURCE_REFERENCE / "scripts/verify_inventory.py")], check=True)
    test_files = [
        DEVELOPMENT / "tests/public-styles.test.js",
        DEVELOPMENT / "tests/public-scripts.test.js",
        DEVELOPMENT / "tests/public-actions.test.js",
        DEVELOPMENT / "tests/public-presentation.test.js",
        DEVELOPMENT / "tests/public-warranty.test.js",
        DEVELOPMENT / "tests/repository-layout.test.js",
        DEVELOPMENT / "tests/cloudflare-read-only.test.js",
        DEVELOPMENT / "tests/search.test.js",
        DEVELOPMENT / "tests/navigation.test.js",
        DEVELOPMENT / "tests/hero-slider.test.js",
        DEVELOPMENT / "tests/checkout.test.js",
        DEVELOPMENT / "tests/product-details.test.js",
        DEVELOPMENT / "tests/dashboard.test.js",
        DEVELOPMENT / "tests/backend-plan.test.js",
        DEVELOPMENT / "tests/free-tier-feasibility.test.js",
    ]
    subprocess.run(["node", "--test", *(str(path.relative_to(ROOT)) for path in test_files)], cwd=ROOT, check=True)
    subprocess.run(["npm", "--prefix", str(BACKEND.relative_to(ROOT)), "run", "verify"], cwd=ROOT, check=True)
    subprocess.run(["npm", "--prefix", str(BACKEND.relative_to(ROOT)), "run", "test:public-browser"], cwd=ROOT, check=True)
    subprocess.run(["npm", "--prefix", str(BACKEND.relative_to(ROOT)), "run", "test:checkout-browser"], cwd=ROOT, check=True)
    subprocess.run(["npm", "--prefix", str(BACKEND.relative_to(ROOT)), "run", "test:package-browser"], cwd=ROOT, check=True)
    print("PASS: runtime, archive, storefront, and local backend-contract project checks complete")


if __name__ == "__main__":
    main()
