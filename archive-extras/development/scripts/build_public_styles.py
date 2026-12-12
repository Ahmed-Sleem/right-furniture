#!/usr/bin/env python3
"""Offline public CSS/font deployment artifacts. Edit canonical styles, never emitted assets."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from html.parser import HTMLParser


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
    output = RUNTIME / 'assets/styles'
    if not check:
        output.mkdir(exist_ok=True)
    expected_output = {name for name, _ in emitted.values()}
    for name, data in emitted.values():
        path = output / name
        if check:
            assert path.read_bytes() == data, f'Stale CSS bytes: {name}'
        else:
            path.write_bytes(data)
    if not check:
        for path in output.iterdir():
            if path.name not in expected_output:
                assert path.is_file(), f'Unexpected public style directory: {path}'
                path.unlink()
    assert {p.name for p in output.iterdir()} == expected_output, 'Missing/stale emitted styles'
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
    print(f'Public styles {"verified" if check else "built"}: {len(emitted)} CSS, {len(faces)} pinned WOFF2, 2 OFL licenses; offline.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    build(parser.parse_args().check)
