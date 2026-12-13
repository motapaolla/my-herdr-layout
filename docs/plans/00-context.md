# Context: My Herdr

Shared facts for every plan in this folder. Read this first.

## Goal

A personal Herdr layout, `my-herdr`, that looks and behaves exactly like
Herdr's own window (`main`) and adds the Agent Usage panel. When Herdr
updates, `my-herdr` follows automatically.

## Key decision: copy as little as possible

Herdr never updates copies, but a copied layout still points to Herdr's own
mods by name, and those *do* update. So:

- **Copied (frozen, rebuilt by script):** only `layouts/my-herdr.json`.
- **Herdr's own (updates with Herdr):** `sheet-side` (sidebar), `sheet-tabs`
  (tab bar), `sheet-pane` (pane headers), `files`, `changes`.
- **Ours (in this repo):** the layout additions, `todo`, and `my-changes`
  (a copy of `changes` with a folder tree; frozen, `make status` warns when
  Herdr's original changes).

The Usage view is a block in the sidebar, below Agents (`sidebar-lists`), always
visible. The right panel was tried first and dropped: `sheet-tabs` draws only
Files and Changes buttons, so it could not be opened from the UI.
Cost: no context % in the agents list.

## Paths

| What | Where |
|---|---|
| This repo | `/Users/paolla/dev/@playground/my-herdr-layout` |
| Herdr home | `~/.config/herdr-app` |
| Herdr's manual (read before coding) | `~/.config/herdr-app/AGENTS.md`, `herdr.d.ts`, `gpui-kit.d.ts` |
| Herdr's layout (source for the build) | `~/.config/herdr-app/layouts/main.json` (rewritten on every Herdr start) |
| Herdr version | `herdr-app --version` (0.1.21 when planned) |
| Agent Usage panel (installed upstream) | `~/.config/herdr-app/mods/agent-usage` |
| Upstream repo | github.com/senna-lang/herdr-agent-usage (v0.5.31) |
| usagebar binary / config | `~/.local/bin/usagebar`, `~/.config/agent-usage/config.toml` |
| Upstream install record | `~/.config/agent-usage/herdr-app-install.manifest` |

## Facts found while planning

- `main.json` has a right panel: node `panel` (column, hidden) holding stack
  `panel-body` with children `files` and `changes`. Adding a third child
  `{ "id": "usage", "type": "block", "content": { "mod": "..." } }` is the
  whole layout change for the panel. Upstream did the same on the old layout.
- `main.json` has an empty 8 px row `work-bottom` at the bottom of the work
  column. It is a good home for an invisible helper mod that must always be
  shown (mod commands only reach shown copies).
- Opening the panel takes two commands: `layout.select {stack: "panel-body", child: "usage"}`
  then `layout.show {id: "panel"}`. A key or palette entry can run only one,
  so it needs a mod command (`<mod>.open-usage` via `nextCommand()`).
- `sheet-tabs` remembers the panel per space and only restores panels listed
  in shared `"workspace.panels"`. Expect the Usage panel to close when you
  switch spaces. Accepted limitation; do not patch `sheet-tabs`.
- Upstream toasts live in `mods/agent-usage-tabs/main.js` (`pollToasts`):
  `usagebar notify --json --panes <open panes>` every 15 s, each toast passed
  to `notify()`. `notify --json` marks toasts as shown, so never run it by hand
  to test, and only one mod may poll it at a time.
- Herdr's `settings.json` stores Look choices per layout
  (`layouts.my-herdr.pane_gaps`, etc.). Rewriting the layout file keeps them.
- Tools available: `jq`, `python3` (miniconda), `node`, `herdr-app`.

## Plans

1. `01-repo-and-layout.md`: repo, build script, `my-herdr` with the panel.
2. `03-auto-rebuild.md`: rebuild automatically when Herdr updates.
3. Later, optional: context % in the agents list (needs a `sheet-side` copy,
   which breaks auto-updates for the sidebar; not planned).
