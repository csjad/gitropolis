<div align="center">

<img src="docs/logo.svg" width="84" alt="gitropolis">

# gitropolis

**Your git repository, as a city you can fly through.**

[![check](https://github.com/csjad/gitropolis/actions/workflows/check.yml/badge.svg)](https://github.com/csjad/gitropolis/actions/workflows/check.yml)
![python](https://img.shields.io/badge/python-3.10%2B-4d7ea8)
![dependencies](https://img.shields.io/badge/dependencies-none-6a6e75)
![license](https://img.shields.io/badge/license-MIT-e0a75e)

</div>

Every file becomes a building. Height is lines of code. Colour is the language, and each top-level directory turns into a district. Drag the timeline and the city builds itself commit by commit — you are watching the repository's history grow.

![gitropolis](docs/screenshots/hero.png)

## Live demo

**[csjad.github.io/gitropolis/demo](https://csjad.github.io/gitropolis/demo/)** — drag to orbit, scroll to zoom, click a building.

```bash
git clone https://github.com/csjad/gitropolis
cd gitropolis
python -m gitropolis serve /path/to/your/repo
```

That is the whole install. Python 3.10+, git, and no third-party packages — Three.js is vendored, nothing is fetched at runtime, and it works offline. `serve` builds the city into a temp folder, starts a local server and opens your browser.

To keep a copy:

```bash
python -m gitropolis build /path/to/your/repo -o city
# open city/index.html
```

## Watch it grow

![growth](docs/demo.gif)

Buildings appear on the date their file was first committed. The play button replays the whole history in about half a minute.

## What you are looking at

| in the city | in the repository |
| --- | --- |
| building | file |
| height | lines of code |
| footprint | file weight inside its directory |
| colour | language |
| district | top-level directory |
| street | gap between directories |
| timeline | when the file was first committed |

Click any building for its path, lines, commits, churn, first and last change, and last author.

![details](docs/screenshots/detail.png)

Search (`/`) finds a file by path, and clicking a result flies the camera to it. `Esc` closes the panel. The timeline is draggable; the play button animates it.

## A bigger city

![dify](docs/screenshots/dify.png)

Dify — 13,122 commits, 13,799 files, 2.5M lines. About a minute of analysis on a laptop; rendered as a single instanced draw call.

## How it works

1. `git log --reverse --numstat -M` walks history once and records, per file: first commit, last change, number of commits, churn and author.
2. The working tree supplies current line counts. Binary files and vendored directories are skipped.
3. A squarified treemap recursively splits the XZ plane: directories become districts, files become lots, and the gaps between lots become streets.
4. Height is a square-root scale on lines of code, then capped by the footprint so a huge file in a crowded directory cannot become a one-pixel spike.
5. Everything is written to `city.json`; one Three.js scene draws the whole city with `InstancedMesh`.

No server-side rendering, no database, no API keys. The output is a static folder you can host anywhere.

## Commands

```text
gitropolis serve [repo]     build, serve on 127.0.0.1 and open a browser
gitropolis build [repo]     write a static viewer to ./dist
gitropolis stats [repo]     print the numbers without rendering
```

Options: `-o/--out` output directory, `-p/--port` port, `--no-open`.

## Limitations

- The city reflects the **working tree**, so uncommitted and untracked-but-not-ignored files are included.
- Submodules are not followed.
- Analysis is linear in commits × changed files. Repos above ~15k files take a minute; the viewer itself stays smooth.
- Binary files are drawn but have no line count.

## Development

```bash
python -m unittest discover -s tests -v
python -m gitropolis build . -o dist
node tools/shot.mjs --url http://127.0.0.1:8787 --out shot.png   # headless screenshot
```

Layout lives in `gitropolis/layout.py`, history parsing in `gitropolis/gitlog.py`, and the viewer is plain ES modules in `gitropolis/viewer/` (Three.js r160, MIT).

## 中文

把你的 Git 仓库变成一座可以飞进去的城市：每个文件是一栋楼，楼高是代码行数，颜色是语言，顶层目录是街区。拖动时间轴，城市会按提交历史一栋栋长出来。纯 Python 标准库实现，零依赖，`python -m gitropolis serve <仓库路径>` 即可。

## License

MIT

