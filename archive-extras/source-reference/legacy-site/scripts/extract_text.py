#!/usr/bin/env python3
"""Extract readable text (title, headings, paragraphs, links, prices) per HTML page into 08_text/."""
import html as htmlmod, re
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
HTML = ROOT/"01_html"
OUT = ROOT/"08_text"
OUT.mkdir(exist_ok=True)

def clean(s):
    s = htmlmod.unescape(s)
    s = re.sub(r"\s+", " ", s).strip()
    return s

def extract(path: Path):
    t = path.read_text(encoding="utf-8", errors="ignore")
    title = re.search(r"<title>(.*?)</title>", t, re.S)
    title = clean(re.sub(r"<[^>]+>", "", title.group(1))) if title else ""
    desc = re.search(r'<meta name="description" content="([^"]*)"', t)
    desc = htmlmod.unescape(desc.group(1)) if desc else ""
    # remove script/style
    t2 = re.sub(r"<script.*?</script>", " ", t, flags=re.S|re.I)
    t2 = re.sub(r"<style.*?</style>", " ", t2, flags=re.S|re.I)
    headings = []
    for m in re.finditer(r"<h([1-6])[^>]*>(.*?)</h\1>", t2, re.S|re.I):
        txt = clean(re.sub(r"<[^>]+>", " ", m.group(2)))
        if txt:
            headings.append((m.group(1), txt))
    paras = []
    for m in re.finditer(r"<p[^>]*>(.*?)</p>", t2, re.S|re.I):
        txt = clean(re.sub(r"<[^>]+>", " ", m.group(1)))
        if len(txt) > 20:
            paras.append(txt)
    links = sorted(set(re.findall(r'href="(/[^"]+)"', t2)))
    # prices
    prices = sorted(set(re.findall(r"LE\s*[\d,]+\.?\d*\s*EGP", t2)))
    return title, desc, headings, paras, links, prices

count = 0
for f in sorted(HTML.rglob("*.html")):
    rel = f.relative_to(HTML)
    title, desc, headings, paras, links, prices = extract(f)
    out = OUT/rel.with_suffix(".md")
    out.parent.mkdir(parents=True, exist_ok=True)
    lines = [f"# {title or rel}", "", f"- **Source file:** `01_html/{rel}`", f"- **Meta description:** {desc or '[none]'}", ""]
    if headings:
        lines += ["## Headings", ""]
        for lvl, txt in headings[:60]:
            lines.append(f"- H{lvl}: {txt}")
        lines.append("")
    if paras:
        lines += ["## Body text (paragraphs >20 chars, first 80)", ""]
        for p in paras[:80]:
            lines.append(p)
            lines.append("")
    if prices:
        lines += ["## Prices found", ""]
        for p in prices:
            lines.append(f"- {p}")
        lines.append("")
    if links:
        lines += ["## Internal links", ""]
        for l in links[:100]:
            lines.append(f"- `{l}`")
        lines.append("")
    out.write_text("\n".join(lines), encoding="utf-8")
    count += 1
print(f"Wrote {count} text files to {OUT}")
