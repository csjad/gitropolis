"""Read a git repository: current files, line counts, and per-file history.

Only the standard library is used. Everything here is read-only: no checkout,
no writes to the repository.
"""

from __future__ import annotations

import os
import subprocess
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Tuple

# Files larger than this are not scanned for line counts.
MAX_SCAN_BYTES = 2 * 1024 * 1024
# Line counts are capped so one generated file cannot dominate the skyline.
MAX_LINES = 200_000

LANG_BY_EXT = {
    ".py": ("Python", "#4d7ea8"),
    ".pyi": ("Python", "#4d7ea8"),
    ".js": ("JavaScript", "#b9a04a"),
    ".mjs": ("JavaScript", "#b9a04a"),
    ".cjs": ("JavaScript", "#b9a04a"),
    ".jsx": ("React", "#5b93b8"),
    ".ts": ("TypeScript", "#3f7fb5"),
    ".tsx": ("React", "#5b93b8"),
    ".vue": ("Vue", "#4f9c7c"),
    ".svelte": ("Svelte", "#b06a4a"),
    ".go": ("Go", "#4a9aa8"),
    ".rs": ("Rust", "#a06a4a"),
    ".java": ("Java", "#a05a52"),
    ".kt": ("Kotlin", "#8a6aa0"),
    ".swift": ("Swift", "#a06a3a"),
    ".c": ("C", "#6a7fa8"),
    ".h": ("C", "#6a7fa8"),
    ".cc": ("C++", "#5a7fa0"),
    ".cpp": ("C++", "#5a7fa0"),
    ".hpp": ("C++", "#5a7fa0"),
    ".cs": ("C#", "#5f8a6a"),
    ".rb": ("Ruby", "#a05a5a"),
    ".php": ("PHP", "#6a6a9a"),
    ".lua": ("Lua", "#4a6aa0"),
    ".r": ("R", "#4a7a9a"),
    ".jl": ("Julia", "#8a5a8a"),
    ".dart": ("Dart", "#4a8a9a"),
    ".html": ("HTML", "#a06a4a"),
    ".htm": ("HTML", "#a06a4a"),
    ".css": ("CSS", "#7a6aa0"),
    ".scss": ("SCSS", "#8a6a9a"),
    ".sass": ("SCSS", "#8a6a9a"),
    ".less": ("LESS", "#7a6a9a"),
    ".json": ("JSON", "#7a7a5a"),
    ".yaml": ("YAML", "#8a6a5a"),
    ".yml": ("YAML", "#8a6a5a"),
    ".toml": ("TOML", "#8a6a5a"),
    ".ini": ("Config", "#7a7268"),
    ".cfg": ("Config", "#7a7268"),
    ".md": ("Markdown", "#6f7378"),
    ".rst": ("Docs", "#6f7378"),
    ".txt": ("Text", "#6a6e75"),
    ".sh": ("Shell", "#5a8a5a"),
    ".bash": ("Shell", "#5a8a5a"),
    ".zsh": ("Shell", "#5a8a5a"),
    ".ps1": ("PowerShell", "#4a6a9a"),
    ".bat": ("Batch", "#6a6e75"),
    ".sql": ("SQL", "#8a7a4a"),
    ".proto": ("Protobuf", "#6a7a8a"),
    ".ipynb": ("Notebook", "#a07a4a"),
    ".svg": ("SVG", "#8a7a6a"),
    ".xml": ("XML", "#7a6a5a"),
    ".gradle": ("Gradle", "#5a8a8a"),
    ".cmake": ("CMake", "#5a7a8a"),
    ".dockerfile": ("Docker", "#4a7a9a"),
}

SPECIAL_NAMES = {
    "dockerfile": ("Docker", "#4a7a9a"),
    "makefile": ("Make", "#7a7a5a"),
    "cmakelists.txt": ("CMake", "#5a7a8a"),
    "license": ("Docs", "#6f7378"),
    "notice": ("Docs", "#6f7378"),
}

SKIP_DIRS = {".git", "node_modules", "vendor", "dist", "build", "__pycache__",
             ".venv", "venv", ".mypy_cache", ".pytest_cache", ".idea", ".vscode"}
# Binary-ish extensions we never bother reading.
SKIP_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip",
            ".gz", ".tar", ".bz2", ".7z", ".woff", ".woff2", ".ttf", ".otf",
            ".eot", ".mp3", ".mp4", ".mov", ".wav", ".so", ".dll", ".dylib",
            ".exe", ".bin", ".pyc", ".class", ".jar", ".wasm", ".psd", ".fig"}


class GitError(RuntimeError):
    pass


def _git(repo: str, args: List[str]) -> str:
    proc = subprocess.run(
        ["git", "-C", repo] + args,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if proc.returncode != 0:
        raise GitError(proc.stderr.decode("utf-8", "replace").strip() or "git failed")
    return proc.stdout.decode("utf-8", "replace")


def repo_root(path: str) -> str:
    path = os.path.abspath(path)
    try:
        out = _git(path, ["rev-parse", "--show-toplevel"]).strip()
        return out or path
    except GitError:
        return path


def repo_name(repo: str) -> str:
    try:
        url = _git(repo, ["config", "--get", "remote.origin.url"]).strip()
    except GitError:
        url = ""
    if url:
        name = url.rstrip("/").split("/")[-1]
        if name.endswith(".git"):
            name = name[:-4]
        if name:
            return name
    return os.path.basename(repo.rstrip("\\/")) or "repository"


def head_info(repo: str) -> Tuple[str, int]:
    try:
        head = _git(repo, ["rev-parse", "--short", "HEAD"]).strip()
    except GitError:
        head = ""
    try:
        branch = _git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]).strip()
    except GitError:
        branch = ""
    return branch or "HEAD", head


def list_files(repo: str) -> List[str]:
    out = _git(repo, ["ls-tree", "-r", "--name-only", "-z", "HEAD"])
    files = [p for p in out.split("\0") if p]
    cleaned = []
    for p in files:
        parts = p.split("/")
        if any(part in SKIP_DIRS for part in parts[:-1]):
            continue
        ext = os.path.splitext(p)[1].lower()
        if ext in SKIP_EXT:
            continue
        cleaned.append(p)
    return cleaned


def count_lines(abs_path: str) -> int:
    try:
        size = os.path.getsize(abs_path)
    except OSError:
        return 0
    if size == 0:
        return 0
    if size > MAX_SCAN_BYTES:
        # Still rough-count, but only up to the cap.
        size = MAX_SCAN_BYTES
    try:
        with open(abs_path, "rb") as fh:
            chunk = fh.read(8192)
            if b"\x00" in chunk:
                return 0
            fh.seek(0)
            newlines = 0
            read = 0
            last = b""
            while read < size:
                block = fh.read(min(1 << 16, size - read))
                if not block:
                    break
                read += len(block)
                newlines += block.count(b"\n")
                last = block[-1:]
            if last and last != b"\n":
                newlines += 1
            return min(newlines, MAX_LINES)
    except OSError:
        return 0


def resolve_rename(path: str) -> str:
    """git --numstat -M writes renames as 'a/{old => new}/b' or 'old => new'."""
    if "=>" not in path:
        return path
    if "{" in path and "}" in path:
        before, rest = path.split("{", 1)
        middle, after = rest.split("}", 1)
        old, _, new = middle.partition(" => ")
        return (before + new.strip() + after).replace("//", "/")
    _, _, new = path.partition(" => ")
    return new.strip()


@dataclass
class FileStat:
    commits: int = 0
    churn: int = 0
    first: int = 0
    last: int = 0
    author: str = ""


@dataclass
class Commit:
    sha: str
    ts: int
    author: str


def read_history(repo: str) -> Tuple[List[Commit], Dict[str, FileStat]]:
    """Walk first-parent-free full history once, oldest commit first."""
    fmt = "%x01%H%x02%at%x02%an"
    out = _git(repo, [
        "log", "--reverse", "--no-merges", "--numstat", "-M",
        "--pretty=format:" + fmt,
    ])
    commits: List[Commit] = []
    stats: Dict[str, FileStat] = {}
    for chunk in out.split("\x01"):
        chunk = chunk.strip("\n")
        if not chunk:
            continue
        header, _, body = chunk.partition("\n")
        pieces = header.split("\x02")
        if len(pieces) < 3:
            continue
        sha, ts_raw, author = pieces[0], pieces[1], pieces[2]
        try:
            ts = int(ts_raw)
        except ValueError:
            continue
        commits.append(Commit(sha=sha, ts=ts, author=author))
        for line in body.splitlines():
            if not line.strip():
                continue
            parts = line.split("\t")
            if len(parts) < 3:
                continue
            add_s, del_s, raw_path = parts[0], parts[1], "\t".join(parts[2:])
            path = resolve_rename(raw_path)
            if not path:
                continue
            st = stats.get(path)
            if st is None:
                st = FileStat(first=ts)
                stats[path] = st
            st.commits += 1
            st.last = ts
            st.author = author
            try:
                st.churn += int(add_s) + int(del_s)
            except ValueError:
                pass  # binary file: "-" "-"
    return commits, stats


def language_of(path: str) -> Tuple[str, str]:
    base = os.path.basename(path).lower()
    if base in SPECIAL_NAMES:
        return SPECIAL_NAMES[base]
    ext = os.path.splitext(base)[1].lower()
    return LANG_BY_EXT.get(ext, ("Other", "#6a6e75"))


@dataclass
class Building:
    path: str
    loc: int
    lang: str
    color: str
    commits: int
    churn: int
    first: int
    last: int
    author: str
    x: float = 0.0
    z: float = 0.0
    w: float = 1.0
    d: float = 1.0
    h: float = 1.0

    def weight(self) -> float:
        return (self.loc ** 0.62) + 0.8


def collect(repo: str) -> Tuple[Dict, List[Building]]:
    root = repo_root(repo)
    name = repo_name(root)
    branch, head = head_info(root)

    files = list_files(root)
    commits, history = read_history(root)

    buildings: List[Building] = []
    for rel in files:
        abs_path = os.path.join(root, rel.replace("/", os.sep))
        if not os.path.isfile(abs_path):
            continue
        loc = count_lines(abs_path)
        lang, color = language_of(rel)
        st = history.get(rel, FileStat())
        buildings.append(Building(
            path=rel, loc=loc, lang=lang, color=color,
            commits=st.commits, churn=st.churn,
            first=st.first or (commits[0].ts if commits else 0),
            last=st.last or (commits[-1].ts if commits else 0),
            author=st.author,
        ))

    authors: Dict[str, int] = {}
    for c in commits:
        authors[c.author] = authors.get(c.author, 0) + 1
    top_authors = sorted(authors.items(), key=lambda kv: kv[1], reverse=True)[:5]

    langs: Dict[str, Dict] = {}
    for b in buildings:
        item = langs.setdefault(b.lang, {"name": b.lang, "color": b.color, "loc": 0, "files": 0})
        item["loc"] += b.loc
        item["files"] += 1

    meta = {
        "name": name,
        "root": root,
        "branch": branch,
        "head": head,
        "commits": len(commits),
        "files": len(buildings),
        "loc": sum(b.loc for b in buildings),
        "first_commit": commits[0].ts if commits else 0,
        "last_commit": commits[-1].ts if commits else 0,
        "authors": [{"name": n, "commits": c} for n, c in top_authors],
        "languages": sorted(langs.values(), key=lambda x: x["loc"], reverse=True),
    }
    return meta, buildings
