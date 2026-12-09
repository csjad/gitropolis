"""Build a city.json from a repository and assemble a self-contained viewer."""

from __future__ import annotations

import json
import os
import shutil
import time
from typing import Dict, List

from .gitlog import Building, collect
from .layout import build_city

VIEWER_FILES = ("index.html", "app.js", "style.css")
VIEWER_VENDOR = os.path.join("vendor", "three.module.js")
VIEWER_VENDOR_EXTRA = os.path.join("vendor", "OrbitControls.js")


def _viewer_dir() -> str:
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.join(here, "viewer")


def city_payload(meta: Dict, buildings: List[Building], districts) -> Dict:
    return {
        "name": meta["name"],
        "branch": meta["branch"],
        "head": meta["head"],
        "generated": int(time.time()),
        "commits": meta["commits"],
        "files": meta["files"],
        "loc": meta["loc"],
        "first_commit": meta["first_commit"],
        "last_commit": meta["last_commit"],
        "authors": meta["authors"],
        "languages": meta["languages"],
        "districts": [
            {"name": d.name, "x": round(d.x, 3), "z": round(d.z, 3),
             "w": round(d.w, 3), "d": round(d.d, 3)}
            for d in districts
        ],
        "buildings": [
            {
                "path": b.path,
                "x": round(b.x, 3),
                "z": round(b.z, 3),
                "w": round(b.w, 3),
                "d": round(b.d, 3),
                "h": round(b.h, 3),
                "loc": b.loc,
                "commits": b.commits,
                "churn": b.churn,
                "first": b.first,
                "last": b.last,
                "author": b.author,
                "lang": b.lang,
                "color": b.color,
            }
            for b in buildings
        ],
    }


def build(repo: str, out_dir: str, quiet: bool = False) -> Dict:
    t0 = time.time()
    meta, buildings = collect(repo)
    if not buildings:
        raise SystemExit("没有可展示的文件：这个仓库看起来是空的。")
    districts, extent = build_city(buildings)
    payload = city_payload(meta, buildings, districts)

    os.makedirs(out_dir, exist_ok=True)
    viewer = _viewer_dir()
    for name in VIEWER_FILES:
        src = os.path.join(viewer, name)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(out_dir, name))
    vendor_out = os.path.join(out_dir, "vendor")
    os.makedirs(vendor_out, exist_ok=True)
    for rel in (VIEWER_VENDOR, VIEWER_VENDOR_EXTRA):
        src = os.path.join(viewer, rel)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(vendor_out, os.path.basename(rel)))

    with open(os.path.join(out_dir, "city.json"), "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))

    payload["_extent"] = extent
    payload["_seconds"] = round(time.time() - t0, 2)
    if not quiet:
        print(f"  {meta['name']}: {meta['files']} files, {meta['loc']:,} lines, "
              f"{meta['commits']:,} commits  ({payload['_seconds']}s)")
        print(f"  -> {os.path.join(out_dir, 'city.json')}")
    return payload
