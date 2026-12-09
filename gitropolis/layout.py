"""Turn a flat file list into city blocks.

Pipeline:
    files -> directory tree -> squarified treemap on the XZ plane -> buildings

Every directory is a district, every file is a lot. A lot becomes a building
whose footprint is the lot minus a street margin.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List, Tuple

from .gitlog import Building


@dataclass
class District:
    name: str
    x: float
    z: float
    w: float
    d: float


class Node:
    __slots__ = ("name", "children", "file", "weight", "x", "z", "w", "d")

    def __init__(self, name: str, file: Building | None = None):
        self.name = name
        self.children: Dict[str, "Node"] = {}
        self.file = file
        self.weight = 0.0
        self.x = self.z = self.w = self.d = 0.0

    def add(self, parts: List[str], building: Building) -> None:
        if len(parts) == 1:
            child = Node(parts[0], building)
            self.children[parts[0]] = child
            self.weight += building.weight()
            return
        head = parts[0]
        child = self.children.get(head)
        if child is None:
            child = Node(head)
            self.children[head] = child
        child.add(parts[1:], building)
        self.weight += building.weight()

    def total_weight(self) -> float:
        if self.file is not None:
            return self.file.weight()
        return sum(c.total_weight() for c in self.children.values())


def _worst(row: List[float], length: float) -> float:
    total = sum(row)
    if total <= 0:
        return float("inf")
    mx, mn = max(row), min(row)
    return max((length * length * mx) / (total * total),
               (total * total) / (length * length * mn))


def squarify(weights: List[float], x: float, z: float, w: float, d: float):
    """Squarified treemap. Returns [(x, z, w, d)] aligned with weights."""
    n = len(weights)
    rects = [(x, z, 0.0, 0.0)] * n
    if n == 0:
        return rects
    total = sum(weights)
    if total <= 0 or w <= 0 or d <= 0:
        return rects

    scale = (w * d) / total
    items = [(i, max(weights[i], 1e-9) * scale) for i in range(n)]
    items.sort(key=lambda it: it[1], reverse=True)

    cx, cz, cw, cd = x, z, w, d
    pos = 0
    while pos < len(items):
        length = min(cw, cd)
        row: List[Tuple[int, float]] = []
        while pos < len(items):
            trial = [a for _, a in row] + [items[pos][1]]
            if row and _worst(trial, length) > _worst([a for _, a in row], length):
                break
            row.append(items[pos])
            pos += 1

        areas = [a for _, a in row]
        row_sum = sum(areas)
        if cw >= cd:
            rw = row_sum / cd if cd else 0.0
            oz = cz
            for idx, area in row:
                rh = area / rw if rw else 0.0
                rects[idx] = (cx, oz, rw, rh)
                oz += rh
            cx += rw
            cw -= rw
        else:
            rh = row_sum / cw if cw else 0.0
            ox = cx
            for idx, area in row:
                rw = area / rh if rh else 0.0
                rects[idx] = (ox, cz, rw, rh)
                ox += rw
            cz += rh
            cd -= rh
    return rects


def _assign(node: Node, x: float, z: float, w: float, d: float, depth: int = 0) -> None:
    node.x, node.z, node.w, node.d = x, z, w, d
    if node.file is not None:
        return
    kids = sorted(node.children.values(), key=lambda c: c.total_weight(), reverse=True)
    weights = [c.total_weight() for c in kids]
    rects = squarify(weights, x, z, w, d)
    # Streets: the deeper the directory, the narrower the gap.
    gap_frac = 0.075 if depth == 0 else (0.045 if depth == 1 else 0.02)
    for kid, (kx, kz, kw, kd) in zip(kids, rects):
        gap = min(kw, kd) * gap_frac
        _assign(kid, kx + gap, kz + gap,
                max(kw - gap * 2, 0.01), max(kd - gap * 2, 0.01), depth + 1)


def build_city(buildings: List[Building]) -> Tuple[List[District], float]:
    """Mutate buildings with x/z/w/d/h and return districts plus city extent."""
    root = Node("")
    for b in buildings:
        parts = b.path.split("/")
        root.add(parts, b)

    # Units are arbitrary here; normalise afterwards so the city spans ~120.
    side = math.sqrt(max(root.total_weight(), 1.0)) * 14.0
    _assign(root, 0.0, 0.0, side, side)

    districts: List[District] = []
    for child in root.children.values():
        if child.file is None:
            districts.append(District(child.name, child.x, child.z, child.w, child.d))

    xs = [n.x for n in _leaves(root)]
    zs = [n.z for n in _leaves(root)]
    xe = [n.x + n.w for n in _leaves(root)]
    ze = [n.z + n.d for n in _leaves(root)]
    min_x, max_x = min(xs), max(xe)
    min_z, max_z = min(zs), max(ze)
    span = max(max_x - min_x, max_z - min_z, 1e-6)
    k = 120.0 / span

    leaf_map = {n.file.path: n for n in _leaves(root) if n.file is not None}
    for b in buildings:
        n = leaf_map.get(b.path)
        if n is None:
            continue
        b.x = (n.x - min_x) * k
        b.z = (n.z - min_z) * k
        b.w = n.w * k
        b.d = n.d * k

    # Street margin: shrink every lot, keeping a minimum footprint for tiny files.
    for b in buildings:
        margin = min(b.w, b.d) * 0.12
        b.x += margin
        b.z += margin
        b.w = max(b.w - margin * 2, 0.16)
        b.d = max(b.d - margin * 2, 0.16)

        # Keep footprints from turning into cardboard: cap the aspect ratio.
        if b.w > b.d * 2.4:
            shrink = (b.w - b.d * 2.4) / 2
            b.x += shrink
            b.w -= shrink * 2
        elif b.d > b.w * 2.4:
            shrink = (b.d - b.w * 2.4) / 2
            b.z += shrink
            b.d -= shrink * 2

    for d in districts:
        d.x = (d.x - min_x) * k
        d.z = (d.z - min_z) * k
        d.w *= k
        d.d *= k

    # Height: log-ish on LOC so a 10k-line file is tall but not 100x a 100-line one.
    locs = sorted(b.loc for b in buildings) or [0]
    p95 = locs[min(len(locs) - 1, int(len(locs) * 0.95))] or max(locs[-1], 1)
    for b in buildings:
        ratio = min(b.loc, p95) / p95
        b.h = 0.7 + 21.0 * (ratio ** 0.55)
        # A tower may not be taller than its own footprint allows, otherwise
        # a big file in a crowded directory becomes a one-pixel spike.
        b.h = min(b.h, max(b.w, b.d) * 7.5)
        if b.loc == 0:
            b.h = 0.5

    return districts, 120.0


def _leaves(node: Node):
    if node.file is not None:
        yield node
        return
    for c in node.children.values():
        yield from _leaves(c)



