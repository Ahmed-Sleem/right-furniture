#!/usr/bin/env python3
"""Extract design tokens + page structure into 07_design/."""
import json, re
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
DESIGN = ROOT/"07_design"
DESIGN.mkdir(exist_ok=True)
html = (ROOT/"01_html"/"index.html").read_text(encoding="utf-8", errors="ignore")
styles = re.findall(r"<style[^>]*>(.*?)</style>", html, re.S)
theme_style = styles[0] if styles else ""

def rgb_to_hex(rgb):
    try:
        r,g,b = [int(x) for x in rgb.split(",")]
        return f"#{r:02X}{g:02X}{b:02X}"
    except Exception:
        return rgb

# Parse color schemes
schemes = {}
for m in re.finditer(r"\.(color-scheme-\d+)\s*\{([^}]*)\}", theme_style):
    name, body = m.group(1), m.group(2)
    if name in schemes:
        continue  # keep first definition; later 'body, .color-scheme-*' rule would overwrite
    d = {}
    for vm in re.finditer(r"(--[\w-]+):\s*([^;]+);", body):
        k, v = vm.group(1), vm.group(2).strip()
        d[k] = v
    if d:
        schemes[name] = d

# Parse :root tokens (last :root block)
roots = re.findall(r":root\s*\{([^}]*)\}", theme_style)
root_body = roots[-1] if roots else ""
tokens = {}
for vm in re.finditer(r"(--[\w-]+):\s*([^;]+);", root_body):
    tokens[vm.group(1)] = vm.group(2).strip()

# Fonts
fonts = {
    "family": "Trirong, serif",
    "body": {"family": tokens.get("--font-body-family","Trirong, serif"), "weight": tokens.get("--font-body-weight","700"), "style": tokens.get("--font-body-style","normal"), "scale": tokens.get("--font-body-scale","1.0")},
    "heading": {"family": tokens.get("--font-heading-family","Trirong, serif"), "weight": tokens.get("--font-heading-weight","400"), "style": tokens.get("--font-heading-style","normal"), "scale": tokens.get("--font-heading-scale","1.0")},
    "files": sorted([p.name for p in (ROOT/"05_fonts").iterdir()]) if (ROOT/"05_fonts").exists() else [],
    "font_face": "Trirong 400 normal, 700 normal, 700 italic (woff2+woff, font-display: swap) — see 01_html/index.html <style> and 05_fonts/"
}

# Homepage sections
sections = sorted(set(re.findall(r'id="(shopify-section-[^"]+)"', html)))
# Nav
nav = sorted(set(re.findall(r'href="(/collections/[^"]+)"', html)))

out = {
    "source": "https://right-furniture.com/ (Shopify Dawn theme t/3) — extracted 2026-11-28 from 01_html/index.html inline <style> + 02_css/base.css",
    "platform": "Shopify, theme Dawn (t/3), locale en-EG, currency EGP",
    "fonts": fonts,
    "color_schemes": schemes,
    "color_schemes_hex": {k: {kk: (rgb_to_hex(vv) if re.match(r"^\d+,\d+,\d+$", vv) else vv) for kk,vv in v.items()} for k,v in schemes.items()},
    "tokens": tokens,
    "homepage_sections": sections,
    "nav_collections": nav,
    "css_files": sorted([p.name for p in (ROOT/"02_css").iterdir()]),
    "js_files": sorted([p.name for p in (ROOT/"03_js").iterdir()]),
}
(DESIGN/"design-tokens.json").write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")

# CSS variables file (single source of truth per AGENT_RULES §0.3)
css_lines = ["/* Right Furniture — design tokens extracted from live site (Shopify Dawn t/3). Source of truth: 07_design/design-tokens.json */", ":root {"]
for k in sorted(tokens):
    css_lines.append(f"  {k}: {tokens[k]};")
css_lines.append("}")
for name in sorted(schemes):
    css_lines.append(f"\n.{name} {{")
    for k in sorted(schemes[name]):
        css_lines.append(f"  {k}: {schemes[name][k]};")
    css_lines.append("}")
(DESIGN/"design-tokens.css").write_text("\n".join(css_lines)+"\n", encoding="utf-8")

# DESIGN.md
md = []
md.append("# Right Furniture — Web Design Documentation")
md.append("")
md.append("Extracted from the live site on 2026-11-28. Platform: **Shopify (Dawn theme, t/3)**, locale `en-EG`, currency **EGP (LE)**.")
md.append("Raw sources: `01_html/index.html` (inline `<style>` theme settings), `02_css/base.css` + 45 other CSS files, `05_fonts/` (Trirong).")
md.append("Machine-readable tokens: `design-tokens.json` + `design-tokens.css` (single source of truth — change there, not in components).")
md.append("")
md.append("## Brand")
md.append("")
md.append("- **Store name:** Right Furniture")
md.append("- **Tagline (meta description):** \"Simplifying Complexity through, right, simple & smooth furniture for Minimalist Homes.\"")
md.append("- **Hero headline (homepage):** \"MINIMALIST DESIGNS WITH **RELIABLE QUALITY**\"")
md.append("- **Logo:** `RF_LOGO_trnsprt2_75665338-b304-40fa-bc75-1c15ad5f4926.png` — see `04_images/site/`")
md.append("- **Vendor on all products:** Right Furniture")
md.append("")
md.append("## Typography")
md.append("")
md.append(f"- **Family (body + heading):** {fonts['family']}")
md.append(f"- **Body weight:** {fonts['body']['weight']} (bold), scale {fonts['body']['scale']}")
md.append(f"- **Heading weight:** {fonts['heading']['weight']}, scale {fonts['heading']['scale']}")
md.append("- **Files (6):** Trirong 400 normal, 700 normal, 700 italic — each in woff2 + woff. See `05_fonts/`.")
md.append("- **Type scale (from base.css):** h1 3rem→4rem, h2 2rem→2.4rem, h3 1.7rem→1.8rem (desktop), body 1.5rem, letter-spacing .06rem.")
md.append("")
md.append("## Color schemes (5, from theme settings)")
md.append("")
md.append("| Scheme | Background | Foreground | Button | Button text | Link |")
md.append("|--------|------------|------------|--------|-------------|------|")
for name in sorted(schemes):
    s = schemes[name]
    bg = s.get("--color-background","")
    fg = s.get("--color-foreground","")
    btn = s.get("--color-button","")
    btnt = s.get("--color-button-text","")
    link = s.get("--color-link","")
    md.append(f"| {name} | `{bg}` ({rgb_to_hex(bg)}) | `{fg}` ({rgb_to_hex(fg)}) | `{btn}` ({rgb_to_hex(btn)}) | `{btnt}` ({rgb_to_hex(btnt)}) | `{link}` ({rgb_to_hex(link)}) |")
md.append("")
md.append("- **Scheme 1 (default/light):** bg #EFECEC, fg #252525, button #2C332F.")
md.append("- **Scheme 2:** white bg #FFFFFF.")
md.append("- **Scheme 3:** olive bg #716A56, light fg.")
md.append("- **Scheme 4 (footer):** black bg #000000.")
md.append("- **Scheme 5:** deep green bg #3F5147.")
md.append("- **Reviews (Judge.me):** primary #108474 (teal-green), star #108474.")
md.append("- **Light-only interface** (no dark mode) — matches Ahmed's preference in github_repos_rules.md.")
md.append("")
md.append("## Layout & spacing tokens")
md.append("")
md.append(f"- **Page width:** {tokens.get('--page-width','120rem')} (max 1200px), margin {tokens.get('--page-width-margin','0rem')}")
md.append(f"- **Section spacing:** desktop {tokens.get('--spacing-sections-desktop','0px')}, mobile {tokens.get('--spacing-sections-mobile','0px')} (sections control their own padding)")
md.append(f"- **Grid gaps:** desktop {tokens.get('--grid-desktop-horizontal-spacing','20px')}×{tokens.get('--grid-desktop-vertical-spacing','20px')}, mobile {tokens.get('--grid-mobile-horizontal-spacing','10px')}×{tokens.get('--grid-mobile-vertical-spacing','10px')}")
md.append(f"- **Radii:** buttons {tokens.get('--buttons-radius','6px')}, inputs {tokens.get('--inputs-radius','6px')}, cards {tokens.get('--product-card-corner-radius','0.6rem')}, media {tokens.get('--media-radius','6px')}, badges {tokens.get('--badge-corner-radius','0.6rem')}")
md.append(f"- **Variant pills radius:** {tokens.get('--variant-pills-radius','40px')}")
md.append("")
md.append("## Navigation (header menu)")
md.append("")
for n in nav:
    md.append(f"- `{n}`")
md.append("")
md.append("Header order on site: RIGHT BEDS, RIGHT BEDSIDES, RIGHT CHAIRS, RIGHT SOFAS (right-couches), RIGHT WARDROBES, RIGHT DRESSERS, plus RIGHT DINING SETS (right-tables) and NEXT-DAY DELIVERY in footer/collection cards.")
md.append("")
md.append("## Homepage structure (sections in order)")
md.append("")
for s in sections:
    md.append(f"- `{s}`")
md.append("")
md.append("In page order: announcement bar → header → collage (category cards: CHAIRS, SOFAS, BEDS, DINING SETS, WARDROBES, DRESSERS) → featured collection (product grid) → rich text → newsletter → footer (color-scheme-4 black).")
md.append("")
md.append("## Page types")
md.append("")
md.append("| Type | URL pattern | Count | Notes |")
md.append("|------|-------------|-------|-------|")
md.append("| Home | `/` | 1 | Collage + featured products |")
md.append("| Product | `/products/{handle}` | 35 | Gallery, variant picker, price, Judge.me reviews, description |")
md.append("| Collection | `/collections/{handle}` | 9 (+ all) | Facets/filters, product grid |")
md.append("| Page | `/pages/{handle}` | 2 | contact, about-us |")
md.append("| Blog | `/blogs/news` | 1 index | No articles in sitemap (empty) |")
md.append("| Policy | `/policies/{handle}` | 3 | privacy, terms, refund (shipping 404) |")
md.append("| Utility | `/search`, `/cart`, `/collections/all` | 3 | Shopify dynamic — static HTML only |")
md.append("")
md.append("## Components (CSS/JS inventory)")
md.append("")
md.append(f"- **CSS (46 files):** base + component-* (card, cart, facets, slideshow, search, etc.) + section-* + template-collection. Full list in `design-tokens.json`.")
md.append(f"- **JS (29 files):** global, product-form/info, media-gallery, facets, cart, predictive-search, etc. Full list in `design-tokens.json`.")
md.append("- **Apps:** Judge.me reviews (`shopify_v2.css`, `loader.js`), Shopify Shop Pay / portable wallets, perf-kit.")
md.append("")
md.append("## Responsive / accessibility notes (from base.css)")
md.append("")
md.append("- Breakpoints: 750px (tablet), 990px (desktop). `small-hide` <750px, `medium-hide` 750–989px, `large-up-hide` ≥990px.")
md.append("- Focus: `--focused-base-outline: .2rem solid rgba(foreground,.5)` with offset .3rem.")
md.append("- Motion: durations .1s–.5s+, `prefers-reduced-motion` respected (`.motion-reduce`).")
md.append("- Skip link: `.skip-to-content-link` → `#MainContent`.")
md.append("")
(DESIGN/"DESIGN.md").write_text("\n".join(md), encoding="utf-8")
print(f"Wrote {DESIGN/'design-tokens.json'}, design-tokens.css, DESIGN.md")
print(f"Schemes: {list(schemes.keys())}, tokens: {len(tokens)}, sections: {len(sections)}")
