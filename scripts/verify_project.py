#!/usr/bin/env python3
"""Central checks for the storefront preview and archived source package."""
from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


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
    index = ROOT / "index.html"
    dashboard = ROOT / "dashboard.html"
    backend_plan = ROOT / "docs/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md"
    pages_workflow = ROOT / ".github/workflows/pages.yml"
    readme = ROOT / "README.md"
    for required in (index, dashboard, backend_plan, pages_workflow, readme):
        if not required.is_file() or required.stat().st_size == 0:
            fail(f"required file missing or empty: {required.relative_to(ROOT)}")
    if readme.read_text(encoding="utf-8").strip() != "https://ahmed-sleem.github.io/right-furniture/":
        fail("repository README must contain only the requested preview URL")

    html = index.read_text(encoding="utf-8")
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
    shared_style = re.search(r'<style id="rf-shared-menu-search">(.*?)</style>', html, re.S)
    if not shared_style or "#searchResults.rs{z-index:120" not in shared_style.group(1):
        fail("shared search panel must stack above the dimming overlay/floating nav")
    if html.count('class="rf-menu__panel" data-rf-menu-panel') != 2 or html.count('class="rf-menu__trigger" type="button" data-rf-menu-trigger') != 2:
        fail("both nav surfaces must render the shared category dropdown component")
    if html.count("function collectionMenuMarkup()") != 1 or html.count('handle:"right-beds"') != 1:
        fail("category menu data must have one shared source of truth")
    if html.count("function matchingProducts(term)") != 1 or html.count("function searchResultMarkup(m)") != 1:
        fail("search matcher/renderer must each have one shared implementation")

    style_match = re.search(r"<style>(.*?)</style>", html, re.S)
    if not style_match:
        fail("inline application stylesheet not found")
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
    if not re.search(r"--ink:\s*#14120f\b", root_rule.group(1)):
        fail("expected light-theme --ink token definition to remain present")

    workflow = pages_workflow.read_text(encoding="utf-8")
    for required_line in ("branches: [main]", "actions/configure-pages@v5", "actions/upload-pages-artifact@v4", "actions/deploy-pages@v4", "cp index.html dashboard.html _site/"):
        if required_line not in workflow:
            fail(f"Pages workflow is missing expected configuration: {required_line}")

    collector = ScriptCollector()
    collector.feed(html)
    executable = [
        code for attrs, code in collector.scripts
        if not attrs.get("src") and attrs.get("type", "").lower() in ("", "text/javascript", "application/javascript", "module")
    ]
    if not executable:
        fail("no inline executable scripts found")
    with tempfile.TemporaryDirectory(prefix="rf-js-check-") as temp_dir:
        for index_number, code in enumerate(executable):
            script_path = Path(temp_dir) / f"inline-{index_number}.js"
            script_path.write_text(code, encoding="utf-8")
            result = subprocess.run(["node", "--check", str(script_path)], capture_output=True, text=True)
            if result.returncode:
                fail(f"inline JavaScript syntax check failed: {result.stderr.strip()[:1200]}")

    print(f"PASS: {len(executable)} inline JavaScript blocks parse successfully")
    subprocess.run([sys.executable, str(ROOT / "archive/scripts/verify_inventory.py")], check=True)
    subprocess.run(["node", "--test", "tests/search.test.js", "tests/navigation.test.js", "tests/hero-slider.test.js"], cwd=ROOT, check=True)
    print("PASS: storefront project checks complete")


if __name__ == "__main__":
    main()
