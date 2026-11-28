#!/usr/bin/env python3
"""Restore every file listed in inventory.json that is missing on disk, from its live URL."""
import json, time, urllib.request
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
UA = "Mozilla/5.0 (compatible; RightFurniture-Archive/1.0)"
inv = json.loads((ROOT/"inventory.json").read_text(encoding="utf-8"))
missing = []
for sec in ["pages","css","js","images","fonts"]:
    for item in inv.get(sec, []):
        p = ROOT/item["local"]
        if not p.exists() or p.stat().st_size == 0:
            missing.append((sec, item["local"], item.get("url","")))
print(f"Missing: {len(missing)}")
ok, fail = 0, 0
for i, (sec, local, url) in enumerate(missing, 1):
    dest = ROOT/local
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not url:
        print(f"[{i}/{len(missing)}] NO URL for {local} — SKIP"); fail += 1; continue
    print(f"[{i}/{len(missing)}] {sec} {local} <- {url[:100]}", flush=True)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=40) as r:
            data = r.read()
        dest.write_bytes(data)
        print(f"  saved {len(data)}B", flush=True)
        ok += 1
    except Exception as e:
        print(f"  FAILED: {e}", flush=True)
        fail += 1
    time.sleep(0.2)
print(f"Restored {ok}, failed {fail}")
