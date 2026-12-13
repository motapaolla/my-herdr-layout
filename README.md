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
| Changes panel as a folder tree (`mods/my-changes`, our copy of Herdr's `changes`) | The Changes button, as before; click a folder to fold it |

---

## After a Herdr update

`make status` shows `built from` behind `herdr` when an update arrived. Run `make rebuild`. If an addition fails because Herdr renamed or removed a node, `make ids` shows the new ids.

`my-changes` is a copy and does not follow Herdr's updates to the Changes panel. `make status` says when Herdr's `changes/main.js` no longer matches `upstream/changes-main.js` (the version the copy was made from). Then diff the two, bring what matters into `mods/my-changes/main.js` (our changes are marked `TREE`), copy the new file to `upstream/changes-main.js`, and run `make test mods`.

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
