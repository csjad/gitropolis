<div align="center">

<img src="docs/logo.svg" width="84" alt="gitropolis">

# gitropolis

**A repository, as a city.**

[![check](https://github.com/csjad/gitropolis/actions/workflows/check.yml/badge.svg)](https://github.com/csjad/gitropolis/actions/workflows/check.yml)
![python](https://img.shields.io/badge/python-3.10%2B-4d7ea8)
![dependencies](https://img.shields.io/badge/dependencies-none-6a6e75)
![license](https://img.shields.io/badge/license-MIT-b06a3a)

</div>

Every file becomes a building. Height is lines of code, colour is the language, each top-level directory is a district. Drag the timeline and the city builds itself, commit by commit, from the first day to today.

The result is not a dashboard. It is a portrait: a way to see where a codebase actually puts its weight, at a glance, without reading a single number.

![gitropolis](docs/screenshots/hero.png)

## Live demo

**[csjad.github.io/gitropolis/demo](https://csjad.github.io/gitropolis/demo/)** — drag to orbit, scroll to zoom, click a building. Press `Poster` for the print view.

```bash
git clone https://github.com/csjad/gitropolis
cd gitropolis
python -m gitropolis serve /path/to/your/repo
```

Python 3.10+, git, and no third-party packages. Three.js is vendored, nothing is fetched at runtime, and it works offline. `serve` builds the city into a temp folder, starts a local server and opens the browser.

To keep a copy:

```bash
python -m gitropolis build /path/to/your/repo -o city
# open city/index.html
```

## The print view

Add `?poster=1` to any city and the interface drops away: warm paper, a long shadow, the repository name in a serif, the numbers in monospace, and a hairline frame. It is the image meant for a README, a talk slide or a release post.

```text
index.html?poster=1
index.html?poster=1&caption=twenty thousand lines, one file
index.html?poster=1&theme=night
```

`caption` replaces the line in the bottom-left corner. `theme=night` gives the dark version. Everything is rendered in the browser, so the poster is a screenshot or a print-to-PDF away.

![details](docs/screenshots/detail.png)

Click any building for its path, lines, commits, churn, first and last change, and last author. Search (`/`) finds a file by path, and clicking a result flies the camera to it.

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

- The city is a portrait, not an analysis. Height is size, not importance, and neighbours are neighbours in the folder tree, not necessarily coupled.
- The city reflects the **working tree**, so uncommitted and untracked-but-not-ignored files are included.
- Submodules are not followed.
- Analysis is linear in commits × changed files. Repos above ~15k files take a minute; the viewer itself stays smooth.
- Binary files are drawn but have no line count.

## Send me a repository

I am collecting portraits. Open an [issue](https://github.com/csjad/gitropolis/issues/new/choose) with a public repository URL and I will render it and post the ones that look interesting. Private repositories work too — the build is local and `city.json` only contains paths, line counts and commit metadata.

## Development

```bash
python -m unittest discover -s tests -v
python -m gitropolis build . -o dist
node tools/shot.mjs --url http://127.0.0.1:8787 --out shot.png   # headless screenshot
```

Layout lives in `gitropolis/layout.py`, history parsing in `gitropolis/gitlog.py`, and the viewer is plain ES modules in `gitropolis/viewer/` (Three.js r160, MIT).

## 中文

把你的 Git 仓库变成一张肖像，而不是一张报表：每个文件是一栋楼，楼高是代码行数，颜色是语言，顶层目录是街区。拖动时间轴，城市会按提交历史一栋栋长出来。

在地址后面加 `?poster=1` 就是印刷视图：暖白纸面、长阴影、衬线标题、等宽数字，适合放进 README 或演讲幻灯片。纯 Python 标准库，零依赖，`python -m gitropolis serve <仓库路径>` 即可。

## License

MIT
