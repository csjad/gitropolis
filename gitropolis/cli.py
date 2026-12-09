"""Command line entry point: python -m gitropolis."""

from __future__ import annotations

import argparse
import os
import sys
import time

from .build import build
from .gitlog import collect
from .server import Server

BANNER = "gitropolis · your repository, as a city"


def _cmd_build(args) -> int:
    out = os.path.abspath(args.out)
    print(BANNER)
    build(args.repo, out)
    print(f"  open {os.path.join(out, 'index.html')} in a browser, "
          f"or run: gitropolis serve {args.repo}")
    return 0


def _cmd_serve(args) -> int:
    import tempfile

    out = os.path.abspath(args.out) if args.out else tempfile.mkdtemp(prefix="gitropolis-")
    print(BANNER)
    build(args.repo, out)
    server = Server(out, port=args.port)
    url = server.start(open_browser=not args.no_open)
    print(f"  serving at {url}")
    print("  ctrl+c to stop")
    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("\n  stopped")
    finally:
        server.stop()
    return 0


def _cmd_stats(args) -> int:
    meta, buildings = collect(args.repo)
    print(f"{meta['name']}  ({meta['branch']} @ {meta['head']})")
    print(f"  commits  {meta['commits']:,}")
    print(f"  files    {meta['files']:,}")
    print(f"  lines    {meta['loc']:,}")
    print("\n  languages")
    for lang in meta["languages"][:8]:
        share = lang["loc"] / max(meta["loc"], 1) * 100
        print(f"    {lang['name']:<14} {lang['loc']:>9,}  {share:5.1f}%  {lang['files']} files")
    print("\n  largest files")
    for b in sorted(buildings, key=lambda x: x.loc, reverse=True)[:8]:
        print(f"    {b.loc:>7,}  {b.path}")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        prog="gitropolis",
        description="Turn a git repository into a 3D city you can fly through.",
    )
    parser.add_argument("--version", action="version", version="gitropolis 0.1.0")
    sub = parser.add_subparsers(dest="command")

    p_build = sub.add_parser("build", help="analyse a repo and write a static viewer")
    p_build.add_argument("repo", nargs="?", default=".", help="path to the repository")
    p_build.add_argument("-o", "--out", default="dist", help="output directory (default: dist)")
    p_build.set_defaults(func=_cmd_build)

    p_serve = sub.add_parser("serve", help="build and open the viewer in a browser")
    p_serve.add_argument("repo", nargs="?", default=".", help="path to the repository")
    p_serve.add_argument("-p", "--port", type=int, default=8787)
    p_serve.add_argument("-o", "--out", default=None, help="keep the build in this directory")
    p_serve.add_argument("--no-open", action="store_true", help="do not open a browser")
    p_serve.set_defaults(func=_cmd_serve)

    p_stats = sub.add_parser("stats", help="print repository numbers without rendering")
    p_stats.add_argument("repo", nargs="?", default=".")
    p_stats.set_defaults(func=_cmd_stats)

    args = parser.parse_args(argv)
    if not getattr(args, "func", None):
        parser.print_help()
        return 1
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
