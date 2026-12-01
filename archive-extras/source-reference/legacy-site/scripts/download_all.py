#!/usr/bin/env python3
"""
Download & organize everything from https://right-furniture.com/
Stdlib only. Polite, resumable (skips existing non-empty files), with retries.
Outputs inventory JSON for verification.
"""
import csv
import hashlib
import html as htmlmod
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://right-furniture.com"
ROOT = Path(__file__).resolve().parent.parent
HTML_DIR = ROOT / "01_html"
CSS_DIR = ROOT / "02_css"
JS_DIR = ROOT / "03_js"
IMG_DIR = ROOT / "04_images"
FONT_DIR = ROOT / "05_fonts"
DATA_DIR = ROOT / "06_products_data"
META_DIR = ROOT / "00_sitemaps_and_meta"
DESIGN_DIR = ROOT / "07_design"

UA = "Mozilla/5.0 (compatible; RightFurniture-Archive/1.0; +https://right-furniture.com/)"
TIMEOUT = 40
RETRIES = 3

inventory = {"pages": [], "css": [], "js": [], "images": [], "fonts": [], "other": [], "failed": []}

def fetch(url, binary=False):
    last = None
    for attempt in range(RETRIES):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
                data = r.read()
                ctype = r.headers.get("Content-Type", "")
                return data, ctype, r.status
        except Exception as e:
            last = e
            wait = 2 * (attempt + 1)
            print(f"  retry {attempt+1}/{RETRIES} {url} -> {e} (wait {wait}s)", flush=True)
            time.sleep(wait)
    raise last

def save(url, dest: Path, binary=False):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0:
        return "skipped"
    data, ctype, status = fetch(url, binary=binary)
    if binary:
        dest.write_bytes(data)
    else:
        dest.write_bytes(data)
    return f"saved {len(data)}B {ctype}"

def url_to_html_path(url: str) -> Path:
    p = urllib.parse.urlparse(url)
    path = p.path.strip("/") or "index"
    # /products/x -> products/x.html ; / -> index.html
    if path == "index":
        return HTML_DIR / "index.html"
    # keep extension if already .html/.md/.json/.xml
    if re.search(r"\.(html|md|json|xml|txt)$", path):
        return HTML_DIR / path
    return HTML_DIR / (path + ".html")

def safe_filename(url: str, fallback="file") -> str:
    p = urllib.parse.urlparse(url)
    name = Path(p.path).name or fallback
    name = urllib.parse.unquote(name)
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", name)
    if not name or name in (".", ".."):
        name = fallback
    return name

def dedupe_name(dest: Path, url: str) -> Path:
    """If dest exists with different content hash, append short hash."""
    if not dest.exists():
        return dest
    try:
        existing = dest.read_bytes()
        data, _, _ = fetch(url, binary=True)
        if hashlib.md5(existing).hexdigest() == hashlib.md5(data).hexdigest():
            return dest
        h = hashlib.md5(url.encode()).hexdigest()[:8]
        stem, suffix = dest.stem, dest.suffix
        return dest.with_name(f"{stem}_{h}{suffix}")
    except Exception:
        return dest

def collect_urls():
    urls = []
    # sitemaps already downloaded
    sm = ROOT / "_raw_sitemaps"
    for f in ["sitemap_products.xml", "sitemap_collections.xml", "sitemap_pages.xml", "sitemap_blogs.xml"]:
        text = (sm / f).read_text(encoding="utf-8", errors="ignore")
        for m in re.findall(r"<loc>([^<]+)</loc>", text):
            urls.append(m.strip())
    extra = [
        f"{BASE}/",
        f"{BASE}/collections/all",
        f"{BASE}/search",
        f"{BASE}/cart",
        f"{BASE}/policies/privacy-policy",
        f"{BASE}/policies/terms-of-service",
        f"{BASE}/policies/refund-policy",
        f"{BASE}/agents.md",
        f"{BASE}/.well-known/ucp",
        f"{BASE}/products.json?limit=250",
        f"{BASE}/collections.json",
    ]
    urls.extend(extra)
    # dedupe preserve order
    seen, out = set(), []
    for u in urls:
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out

def extract_assets(html_text: str, page_url: str):
    css, js, imgs, fonts = set(), set(), set(), set()
    # CSS
    for m in re.findall(r'<link[^>]+href="([^"]+)"', html_text):
        if ".css" in m:
            css.add(urllib.parse.urljoin(page_url, m))
    # JS
    for m in re.findall(r'<script[^>]+src="([^"]+)"', html_text):
        js.add(urllib.parse.urljoin(page_url, m))
    # IMG src + srcset
    for m in re.findall(r'<img[^>]+src="([^"]+)"', html_text):
        imgs.add(urllib.parse.urljoin(page_url, m))
    for m in re.findall(r'srcset="([^"]+)"', html_text):
        for part in m.split(","):
            u = part.strip().split(" ")[0]
            if u:
                imgs.add(urllib.parse.urljoin(page_url, u))
    # source src
    for m in re.findall(r'<source[^>]+src="([^"]+)"', html_text):
        imgs.add(urllib.parse.urljoin(page_url, m))
    # fonts woff
    for m in re.findall(r'https?://[^"\')\s]+\.(?:woff2?|ttf|otf)[^"\')\s]*', html_text):
        fonts.add(m)
    for m in re.findall(r'//[^"\')\s]+\.(?:woff2?|ttf|otf)[^"\')\s]*', html_text):
        fonts.add("https:" + m)
    return css, js, imgs, fonts

def main():
    for d in [HTML_DIR, CSS_DIR, JS_DIR, IMG_DIR, FONT_DIR, DATA_DIR, META_DIR, DESIGN_DIR]:
        d.mkdir(parents=True, exist_ok=True)
    urls = collect_urls()
    print(f"Pages to download: {len(urls)}", flush=True)
    all_css, all_js, all_imgs, all_fonts = set(), set(), set(), set()
    # 1. HTML pages
    for i, url in enumerate(urls, 1):
        dest = url_to_html_path(url)
        # products.json / collections.json go to meta + data dirs too
        print(f"[{i}/{len(urls)}] PAGE {url} -> {dest.relative_to(ROOT)}", flush=True)
        try:
            result = save(url, dest)
            print(f"  {result}", flush=True)
            inventory["pages"].append({"url": url, "local": str(dest.relative_to(ROOT)), "status": result})
            if "products.json" in url or "collections.json" in url:
                # also copy to meta/data
                pass
            # parse assets from html (skip json)
            if dest.suffix == ".html" and dest.exists():
                text = dest.read_text(encoding="utf-8", errors="ignore")
                c, j, im, f = extract_assets(text, url)
                all_css |= c; all_js |= j; all_imgs |= im; all_fonts |= f
        except Exception as e:
            print(f"  FAILED: {e}", flush=True)
            inventory["failed"].append({"url": url, "error": str(e)})
        time.sleep(0.4)

    # 2. CSS
    print(f"\nCSS assets: {len(all_css)}", flush=True)
    for url in sorted(all_css):
        name = safe_filename(url)
        dest = CSS_DIR / name
        print(f"CSS {url} -> {dest.name}", flush=True)
        try:
            r = save(url, dest)
            print(f"  {r}", flush=True)
            inventory["css"].append({"url": url, "local": str(dest.relative_to(ROOT)), "status": r})
            # parse CSS for fonts/images
            if dest.exists():
                text = dest.read_text(encoding="utf-8", errors="ignore")
                for m in re.findall(r'url\(([^)]+)\)', text):
                    u = m.strip().strip('"\'')
                    if u.startswith("data:"):
                        continue
                    full = urllib.parse.urljoin(url, u)
                    if re.search(r"\.(woff2?|ttf|otf)(\?|$)", full):
                        all_fonts.add(full)
                    elif re.search(r"\.(png|jpe?g|webp|svg|gif|avif)(\?|$)", full, re.I):
                        all_imgs.add(full)
        except Exception as e:
            print(f"  FAILED: {e}", flush=True)
            inventory["failed"].append({"url": url, "error": str(e)})
        time.sleep(0.3)

    # 3. JS
    print(f"\nJS assets: {len(all_js)}", flush=True)
    for url in sorted(all_js):
        name = safe_filename(url)
        dest = JS_DIR / name
        print(f"JS {url} -> {dest.name}", flush=True)
        try:
            r = save(url, dest)
            print(f"  {r}", flush=True)
            inventory["js"].append({"url": url, "local": str(dest.relative_to(ROOT)), "status": r})
        except Exception as e:
            print(f"  FAILED: {e}", flush=True)
            inventory["failed"].append({"url": url, "error": str(e)})
        time.sleep(0.3)

    # 4. Fonts
    print(f"\nFonts: {len(all_fonts)}", flush=True)
    for url in sorted(all_fonts):
        name = safe_filename(url)
        dest = FONT_DIR / name
        print(f"FONT {url} -> {dest.name}", flush=True)
        try:
            r = save(url, dest, binary=True)
            print(f"  {r}", flush=True)
            inventory["fonts"].append({"url": url, "local": str(dest.relative_to(ROOT)), "status": r})
        except Exception as e:
            print(f"  FAILED: {e}", flush=True)
            inventory["failed"].append({"url": url, "error": str(e)})
        time.sleep(0.3)

    # 5. Images from HTML + products.json + collections.json
    # Load products.json for full image list
    prod_json_path = HTML_DIR / "products.json"
    # The saved file is products.json.html? handle: url_to_html_path gives products.json (keeps .json)
    # Actually path is /products.json -> keeps .json, saved as 01_html/products.json
    prod_data = None
    coll_data = None
    for cand in [HTML_DIR / "products.json", HTML_DIR / "products.json.html"]:
        if cand.exists():
            try:
                prod_data = json.loads(cand.read_text(encoding="utf-8"))
                print(f"Loaded products.json from {cand} ({len(prod_data.get('products',[]))} products)", flush=True)
                break
            except Exception as e:
                print(f"products.json parse failed {cand}: {e}", flush=True)
    for cand in [HTML_DIR / "collections.json", HTML_DIR / "collections.json.html"]:
        if cand.exists():
            try:
                coll_data = json.loads(cand.read_text(encoding="utf-8"))
                break
            except Exception:
                pass

    product_images = {}  # handle -> [urls]
    if prod_data:
        for p in prod_data.get("products", []):
            handle = p.get("handle", "unknown")
            lst = []
            for im in p.get("images", []):
                src = im.get("src")
                if src:
                    lst.append(src)
                    all_imgs.add(src)
            product_images[handle] = lst
    if coll_data:
        for c in coll_data.get("collections", []):
            im = c.get("image")
            if im and im.get("src"):
                all_imgs.add(im["src"])

    print(f"\nImages total unique: {len(all_imgs)}", flush=True)
    # Download images: product images into per-product folders, others into site/
    downloaded = {}
    for url in sorted(all_imgs):
        # decide folder
        # find product handle if url in product_images values
        folder = IMG_DIR / "site"
        for handle, lst in product_images.items():
            if url in lst:
                folder = IMG_DIR / "products" / handle
                break
        else:
            if "/collections/" in url:
                folder = IMG_DIR / "collections"
        name = safe_filename(url)
        dest = folder / name
        print(f"IMG {url[:120]} -> {dest.relative_to(ROOT)}", flush=True)
        try:
            r = save(url, dest, binary=True)
            print(f"  {r}", flush=True)
            inventory["images"].append({"url": url, "local": str(dest.relative_to(ROOT)), "status": r})
            downloaded[url] = str(dest.relative_to(ROOT))
        except Exception as e:
            print(f"  FAILED: {e}", flush=True)
            inventory["failed"].append({"url": url, "error": str(e)})
        time.sleep(0.25)

    # 6. Copy sitemaps + meta into 00_
    sm = ROOT / "_raw_sitemaps"
    for f in sm.iterdir():
        dest = META_DIR / f.name
        if not dest.exists():
            dest.write_bytes(f.read_bytes())
            print(f"Meta copied {f.name}", flush=True)
    # copy products/collections json into meta + data
    for src in [HTML_DIR / "products.json", HTML_DIR / "collections.json"]:
        if src.exists():
            for d in [META_DIR, DATA_DIR]:
                dest = d / src.name
                if not dest.exists():
                    dest.write_bytes(src.read_bytes())
                    print(f"Copied {src.name} -> {dest}", flush=True)

    # 7. Write inventory
    inv_path = ROOT / "inventory.json"
    inv_path.write_text(json.dumps(inventory, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nInventory written: {inv_path} pages={len(inventory['pages'])} css={len(inventory['css'])} js={len(inventory['js'])} images={len(inventory['images'])} fonts={len(inventory['fonts'])} failed={len(inventory['failed'])}", flush=True)
    if inventory["failed"]:
        print("FAILED URLS:", flush=True)
        for f in inventory["failed"]:
            print(f" - {f['url']} :: {f['error']}", flush=True)

if __name__ == "__main__":
    main()
