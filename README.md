# my-herdr-layout

My personal Herdr layout, `my-herdr`: Herdr's own window (`main`) plus my additions, rebuilt from Herdr's current layout so it keeps following Herdr's updates.

## Contents

- [How it works](#how-it-works)
- [Setup](#setup)
- [Adding something](#adding-something)
- [After a Herdr update](#after-a-herdr-update)
- [Commands](#commands)

---

## How it works

```
~/.config/herdr-app/layouts/main.json   (Herdr's, updates with Herdr)
        +  layout/additions.jq          (mine)
        =  ~/.config/herdr-app/layouts/my-herdr.json   (built, never edited by hand)
```

Only the layout JSON is built. The mods it references (sidebar, tab bar, pane headers, Files, Changes) are Herdr's own and keep updating. Our own mods live in `mods/` and `make mods` copies them into Herdr.

Requires `jq` and `herdr-app` on the PATH.

---

## Setup

```sh
make install
```

The first time, this clones `main` as `my-herdr` so the Look choices (pane gaps, sidebar button, space marks) carry over, then builds it and switches the window to it.

---

## Adding something

1. `make ids` to find where it goes.
2. Add one line to `layout/additions.jq`:
   ```jq
   | add_child("sidebar-lists"; { id: "usage", type: "block", content: { mod: "agent-usage" } })
   | patch("panel"; { size: { px: 420 } })
   ```
3. `make check` (dry run, shows the diff), then `make rebuild`.

Node format: the Layouts section of `~/.config/herdr-app/AGENTS.md`. In Claude Code, the `change-herdr-layout` skill follows this flow.

Current additions:

| Addition | Opens with |
|---|---|
| Agent Usage in the sidebar, below Agents | Always visible; Full/Compact switch in its footer |
| To-do: a checklist per space, in a floating window (`mods/todo`, lists in `~/.config/herdr-todo/<space id>.md`) | Cmd-Shift-P → "To-do" (again closes it) |
| Changes panel as a folder tree (`mods/my-changes`, our copy of Herdr's `changes`) | The Changes button, as before; click a folder to fold it; uncheck files or folders to leave them out of the commit (all start checked); Push ↑N beside Commit (Publish for a branch with no upstream; never forced, fails instead of asking for a password) |
| Brutal Metrics: tokens, cache and context per agent (`mods/agent-metrics`, from [coldtatooine/brutal-metrics](https://github.com/coldtatooine/brutal-metrics) @ `b6f2bf7`; needs `python3`; shows each session's login email; our change, marked `my-herdr`: rows without the avatar and agent logo, showing tokens / cost; COST cell in place of PLUGINS, no COST view; a HISTORY section under the cards with every past Claude Code and Codex conversation of the focused terminal's repo (`history.py`, cache in `~/.cache/herdr-metrics-history.json`), each with ARCHIVE (Codex: `codex archive`/`unarchive`, the same archive the Codex app uses; Claude Code has none, so a mark in Herdr's shared state; `N ARCHIVED` shows them again; clicking one opens it in a new tab with `claude --resume` or `codex resume`); live Claude sessions detected on macOS too) | The Metrics button, after Changes |
| Kanban: the Claude Code and Codex conversations of the focused terminal's repo in To do / Doing / Done (`mods/kanban`; needs `python3`; reads `~/.claude` and `~/.codex`; boards in `~/.config/herdr-kanban/<repo>.json`). Cards are conversations, not terminals: "+" on a column adds one, ‹ › move it, × takes it off; clicking an open one goes to its agent, a closed one resumes with `claude --resume` or `codex resume`. Codex cards carry a CODEX tag and count as open only while a Herdr Codex agent shows them | The Kanban button, after Metrics |
| Tab row with the Metrics and Kanban buttons (`mods/my-sheet-tabs`, our copy of Herdr's `sheet-tabs`) | Always visible |

---

## After a Herdr update

`make status` shows `built from` behind `herdr` when an update arrived. Run `make rebuild`. If an addition fails because Herdr renamed or removed a node, `make ids` shows the new ids.

`my-changes` is a copy and does not follow Herdr's updates to the Changes panel. `make status` says when Herdr's `changes/main.js` no longer matches `upstream/changes-main.js` (the version the copy was made from). Then diff the two, bring what matters into `mods/my-changes/main.js` (our changes are marked `TREE`, `SYNTAX`, `SELECT` and `PUSH`), copy the new file to `upstream/changes-main.js`, and run `make test mods`.

`my-sheet-tabs` works the same way against `upstream/sheet-tabs-main.js`. Our changes are marked `my-herdr` and are small: `"metrics"` and `"kanban"` added to `enabled`, their widths in `panelWidths`/`iconWidths`, and their buttons after Changes.

---

## Commands

| Stage | Command | Does |
|---|---|---|
| Setup | `make install` | create `my-herdr` (first time), install mods and build it |
| | `make mods` | check and copy `mods/*` into Herdr (after editing a mod) |
| Change | `make ids` | node ids of Herdr's layout |
| | `make check` | dry run: build to a temp file and diff, touch nothing |
| | `make rebuild` | rebuild `my-herdr` and show status |
| Inspect | `make status` | layout shown, versions, errors, whether Herdr's Changes moved on |
| | `make test` | tests of our mods' logic (`tests/`) |
| | `make show` | switch the window to `my-herdr` |
| Remove | `make uninstall` | switch to `main` and delete `my-herdr` |
