#!/usr/bin/env python3
"""Offline public CSS/font/classic-script artifacts. Historical command name; one asset pipeline."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from html.parser import HTMLParser


class PublicActions(HTMLParser):
    """Repository guard, not a general JS parser/sanitizer; real DOM and CSP also tested."""
    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            assert name.lower() != 'style', 'Inline public style attribute'
            assert not re.fullmatch(r'on[a-z]+', name.lower()), 'Inline public event attribute'
            if name.lower() in ('href', 'src', 'action', 'formaction'):
                assert not re.sub(r'[\x00-\x20]', '', value or '').lower().startswith('javascript:'), 'Executable public URL'

    handle_startendtag = handle_starttag


class PublicStyles(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        assert tag.lower() != 'style', 'Inline public style element'
        if tag.lower() == 'link':
            assert len(attributes) == len(attrs), 'Duplicate link attributes'
            rel = attributes.get('rel', '').lower().split()
            href = attributes.get('href', '')
            if 'stylesheet' in rel:
                self.links.append(attributes)
            assert not ('preconnect' in rel or 'dns-prefetch' in rel) or not href.startswith(('https:', '//')), 'External font connection hint'


ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / 'archive-extras/frontend'
RUNTIME = ROOT / 'runtime'


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def emit_assets(output, emitted, check, kind):
    if not check:
        output.mkdir(exist_ok=True)
    expected_output = {name for name, _ in emitted.values()}
    for name, data in emitted.values():
        path = output / name
        if check:
            assert path.read_bytes() == data, f'Stale {"CSS" if kind == "styles" else "script"} bytes: {name}'
        else:
            path.write_bytes(data)
    if not check:
        for path in output.iterdir():
            if path.name not in expected_output:
                assert path.is_file(), f'Unexpected public {kind} directory: {path}'
                path.unlink()
    assert {p.name for p in output.iterdir()} == expected_output, f'Missing/stale emitted {kind}'


class PublicScripts(HTMLParser):
    """Inspect raw deployed script tags, not a semantic test projection."""
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.scripts = []
        self.active = None

    def handle_starttag(self, tag, attrs):
        if tag.lower() == 'script':
            assert self.active is None and len(dict(attrs)) == len(attrs), 'Duplicate/nested script attributes'
            self.active = [self.get_starttag_text(), dict(attrs), '']

    def handle_data(self, data):
        if self.active is not None:
            self.active[2] += data

    def handle_endtag(self, tag):
        if tag.lower() == 'script':
            assert self.active is not None, 'Unexpected script closing tag'
            self.scripts.append(self.active)
            self.active = None

    def handle_startendtag(self, tag, attrs):
        assert tag.lower() != 'script', 'Self-closing script element'


def build_scripts(check):
    registry = json.loads((SOURCE / 'public-scripts.json').read_text())
    expected_dependencies = [
        'assets/product-images/gallery.js', 'assets/models/catalog.js', 'assets/models/hashes.js',
        'assets/product-details.js', 'assets/product-tags.js', 'assets/product-catalog.js',
    ]
    assert registry['pages'] == {
        'index.html': [{'src': src} for src in expected_dependencies] + [{'key': 'storefront'}],
        'checkout.html': [{'key': 'bridge'}], 'dashboard.html': [],
    }, 'Public script order registry'
    assert list(registry['scripts']) == ['storefront', 'bridge'], 'Public script keys'
    assert {p.name for p in (SOURCE / 'scripts').iterdir()} == {'storefront.js', 'bridge.js'}, 'Missing/stale canonical scripts'
    assert [item['src'] for item in registry['dependencies']] == expected_dependencies + ['assets/vendor/three-bundle.js'], 'Public script dependencies'
    for dependency in registry['dependencies']:
        data = (RUNTIME / dependency['src']).read_bytes()
        assert len(data) == dependency['bytes'] and sha256(data) == dependency['sha256'], f'Public dependency bytes: {dependency["src"]}'
        assert dependency['load'] == ('lazy' if '/vendor/' in dependency['src'] else 'parser'), 'Public dependency load mode'
    emitted = {}
    for key in registry['scripts']:
        data = (SOURCE / 'scripts' / f'{key}.js').read_bytes()
        assert not re.search(r'\.cssText\s*=|setAttribute\s*\(\s*[\"\']style[\"\']', data.decode(), re.I), 'Public style-string sink'
        PublicActions().feed(data.decode())
        emitted[key] = (f'{key}.{sha256(data)}.js', data)
    emit_assets(RUNTIME / 'assets/scripts', emitted, check, 'scripts')
    for page, order in registry['pages'].items():
        path = RUNTIME / page
        html = path.read_text()
        PublicActions().feed(html)
        parsed = PublicScripts()
        parsed.feed(html)
        assert parsed.active is None, f'Unclosed public script: {page}'
        matches = list(re.finditer(r'<script\b[^>]*>[\s\S]*?</script>', html))
        assert len(matches) == len(parsed.scripts) == len(order), f'Unexpected public scripts: {page}'
        for match, (tag, attrs, body), item in zip(matches, parsed.scripts, order):
            assert attrs.get('src') and body == '', f'Inline public script body: {page}'
            if 'src' in item:
                desired = f'<script src="{item["src"]}"></script>'
                assert match.group(0) == desired, f'Invalid public dependency tag/order: {page}'
            else:
                key = item['key']
                desired = f'<script data-rf-script="{key}" src="assets/scripts/{emitted[key][0]}"></script>'
                if check:
                    assert match.group(0) == desired, f'Invalid public script link/order/attributes: {page}/{key}'
                else:
                    assert set(attrs) == {'src', 'data-rf-script'} and attrs['data-rf-script'] == key, f'Invalid public script slot: {page}/{key}'
                    html = html.replace(match.group(0), desired, 1)
        if not check:
            path.write_text(html)
    print(f'Public scripts {"verified" if check else "built"}: 2 classic scripts, 7 registered dependencies; offline.')


def build(check=False):
    registry = json.loads((SOURCE / 'public-styles.json').read_text())
    manifest = json.loads((SOURCE / 'fonts.json').read_text())
    fonts = RUNTIME / 'assets/fonts'
    assert [(p['name'], p['version'], p['integrity']) for p in manifest['packages']] == [
        ('@fontsource-variable/inter', '5.3.2', 'sha512-uCZvVMkXSHx/ZIfx4ahVFFH1iyI+Lm2utPI5X12NXXfoAjWBm50tC6N9clm5vBrAl0Fm0sa5Vrnr1qYGcEs67A=='),
        ('@fontsource/cormorant-garamond', '5.3.1', 'sha512-p4s1hwOL1LRi3yttsa53gytDm1PwcBI7ImJ5K/IRtLOxajZCCaQKLsNPE6VBs4e2YL3WkB6vEMon5ocHqPeO6w=='),
    ], 'Pinned font package provenance'
    expected_fonts = set()
    for package in manifest['packages']:
        name = package['license']
        assert Path(name).name == name and name.startswith('LICENSE-')
        data = (fonts / name).read_bytes()
        assert sha256(data) == package['licenseSha256'], f'Font license hash: {name}'
        assert b'SIL OPEN FONT LICENSE Version 1.1' in data, f'Font license: {name}'
        assert package['url'].startswith('https://registry.npmjs.org/') and package['integrity'].startswith('sha512-')
        expected_fonts.add(name)
    faces = []
    assert len(manifest['faces']) == 6, 'Expected Latin/Latin-ext Inter and normal/italic Cormorant faces'
    for face in manifest['faces']:
        name = face['file']
        assert Path(name).name == name and name.endswith(f".{face['sha256']}.woff2"), f'Font path: {name}'
        data = (fonts / name).read_bytes()
        assert sha256(data) == face['sha256'] and len(data) == face['bytes'] and data[:4] == b'wOF2', f'Font bytes: {name}'
        assert face['package'] in {p['name'] for p in manifest['packages']}
        assert face['family'] in ('Inter', 'Cormorant Garamond') and face['style'] in ('normal', 'italic')
        assert face['weight'] == ('400 800' if face['family'] == 'Inter' else '400')
        assert re.fullmatch(r'U\+[A-Fa-f0-9?,+\-U]+', face['unicodeRange']), 'Font unicode range'
        expected_fonts.add(name)
        faces.append("@font-face{font-family:'%s';font-style:%s;font-weight:%s;font-display:swap;src:url('../fonts/%s') format('woff2');unicode-range:%s;}\n" % (face['family'], face['style'], face['weight'], name, face['unicodeRange']))
    assert {p.name for p in fonts.iterdir()} == expected_fonts, 'Missing/stale public font assets'
    emitted = {}
    keys = [item['key'] for item in registry['styles']]
    assert len(set(keys)) == len(keys) and set(keys) == {'fonts', 'base', 'shared-menu-search', 'product-checkout', 'intro', 'dashboard', 'bridge'}
    expected_sources = {f'{key}.css' for key in keys if key != 'fonts'}
    assert {p.name for p in (SOURCE / 'styles').iterdir()} == expected_sources, 'Missing/stale canonical styles'
    for item in registry['styles']:
        key = item['key']
        data = ''.join(faces).encode() if key == 'fonts' else (SOURCE / 'styles' / f'{key}.css').read_bytes()
        if key != 'fonts':
            assert not re.search(rb'url\s*\(|@import|@font-face', data, re.I), f'Unexpected CSS dependency in {key}'
        emitted[key] = (f'{key}.{sha256(data)}.css', data)
    emit_assets(RUNTIME / 'assets/styles', emitted, check, 'styles')
    assert registry['pages'] == {'index.html': ['fonts', 'base', 'shared-menu-search', 'product-checkout', 'intro'], 'dashboard.html': ['fonts', 'dashboard'], 'checkout.html': ['bridge']}, 'Public cascade registry'
    for page, order in registry['pages'].items():
        path = RUNTIME / page
        html = path.read_text()
        assert not re.search(r'<style\b|fonts\.(?:googleapis|gstatic)\.com', html, re.I), f'Inline/external public stylesheet: {page}'
        parsed = PublicStyles()
        parsed.feed(html)
        links = re.findall(r'<link\b[^>]*rel="stylesheet"[^>]*>', html)
        assert len(links) == len(order) == len(parsed.links), f'Unexpected public stylesheet: {page}'
        for link, key in zip(links, order):
            item = next(item for item in registry['styles'] if item['key'] == key)
            desired = f'<link rel="stylesheet" data-rf-style="{key}"' + (f' id="{item["id"]}"' if 'id' in item else '') + f' href="assets/styles/{emitted[key][0]}">'
            if check:
                assert link == desired, f'Invalid CSS link/order/ID: {page}/{key}'
            else:
                assert f'data-rf-style="{key}"' in link, f'Invalid CSS slot: {page}/{key}'
                html = html.replace(link, desired, 1)
        if not check:
            path.write_text(html)
    policy = json.loads((SOURCE / 'public-csp.json').read_text())
    assert policy['status'] == 'local-static-candidate-not-deployed', 'Public CSP activation boundary'
    expected_policy = {key: [value] for key, value in [('default-src', "'none'"), ('script-src', "'self'"), ('script-src-attr', "'none'"), ('style-src', "'self'"), ('style-src-attr', "'none'"), ('font-src', "'self'"), ('connect-src', "'self'"), ('worker-src', "'none'"), ('object-src', "'none'"), ('base-uri', "'none'"), ('frame-ancestors', "'none'"), ('form-action', "'self'")]}
    expected_policy['connect-src'] = ["'self'", 'blob:']
    expected_policy['img-src'] = ["'self'", 'data:', 'blob:']
    assert policy['directives'] == expected_policy, 'Public CSP capability allowlist'
    build_scripts(check)
    print(f'Public styles {"verified" if check else "built"}: {len(emitted)} CSS, {len(faces)} pinned WOFF2, 2 OFL licenses; offline.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    build(parser.parse_args().check)
