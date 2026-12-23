# BSM+

A mod for [BSManager](https://github.com/Zagrios/bs-manager) with your own name, logo and
themes. It keeps working when BSManager updates, and goes back by itself if an update breaks it.

BSM+ is not affiliated with BSManager or Beat Saber.

**Early version** for 64-bit Windows and Linux.

## Install

Needs [Node.js](https://nodejs.org) 22 or newer and [Git](https://git-scm.com), on Linux also
`tar` and `xz`. No admin rights are needed.

**Windows**, in the command prompt (`cmd`):

    git clone https://github.com/34jp/bsm-plus
    cd bsm-plus
    npm install
    npm run setup

Then start BSM+ from the start menu or the desktop.

**Linux:**

    git clone https://github.com/34jp/bsm-plus
    cd bsm-plus
    npm install
    npm run setup
    bsm-plus

Keep the folder, BSM+ runs from it. The first start downloads BSManager (about 140 MB). On
Windows a small console window shows the progress. It has to stay open and is minimized.

To update BSM+ itself: `git pull`, `npm install`, `npm run setup`.

A BSManager you already have is not changed. BSM+ uses its own copy and takes over the
settings once, so it finds the same Beat Saber versions.

## Use

Click the brush at the bottom left to change theme, name and logo.

On Windows, use `node dist\bsm-plus.mjs` in the folder instead of `bsm-plus`.

| Command | What it does |
| --- | --- |
| `bsm-plus` | start |
| `bsm-plus update` | look for a new BSManager now |
| `bsm-plus rollback` | go back to the version before |
| `bsm-plus status` | show the installed versions |

## Your own theme

Put a `.json` file into the themes folder (there is a button for it in the BSM+ window).
Everything except `label` is optional.

```json
{
  "label": "My theme",
  "name": "My BSM",
  "logo": "my-logo.png",
  "accent": ["#7aa2ff", "#ff7ab8"],
  "background": ["#0b0e17", "#121726", "#222a40"],
  "css": ""
}
```

`logo` is a file next to the theme. `background` goes from the window frame to the buttons.

## Updates

1. BSM+ finds a new BSManager on GitHub, downloads it and checks its checksum.
2. The next start uses it. The mod has to find the parts of the window it changes.
3. If it does not, BSM+ starts the version before and offers to report the problem.

A version that failed is tried again when there is a new BSM+, or if you choose "Try anyway".

## Reports

You are asked before anything is sent. If you save a GitHub token and turn on automatic
reports, BSM+ files the issue itself, once for each problem. User names, IP addresses, tokens
and similar are removed first (`src/redact.ts`), but no filter catches everything.

## Development

    npm run typecheck
    npm test
    npm start

Each push starts the real BSManager on Windows and Arch Linux and tests an update and a broken
update (`test/smoke.mjs`). It uses GitHub's servers, not your settings.

The loader is in `src/loader`, the part that runs inside BSManager in `src/mod`.

## License

GPL-3.0. BSManager is made by Zagrios and contributors.
