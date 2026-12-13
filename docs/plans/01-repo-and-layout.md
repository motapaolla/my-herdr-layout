# 01: Repo and the my-herdr layout

Read `00-context.md` first.

## Goal

`my-herdr` exists, looks identical to Herdr's own window, and has a Usage
view in the right panel. Everything is built from this repo by one command.

## Prerequisites

- Agent Usage installed upstream (done on 2026-12-13; checks passed).
- Herdr running.

## Changes

1. **Repo skeleton**
   ```
   my-herdr-layout/
     Makefile              install, rebuild, uninstall, status
     scripts/build-layout.sh
     scripts/install.sh
     scripts/uninstall.sh
     vendor/               gitignored: upstream clone
     .gitignore
   ```
2. **Vendor upstream**: clone `senna-lang/herdr-agent-usage` into
   `vendor/herdr-agent-usage` so its `uninstall` and future updates stay
   available (the original clone was in a temp folder). `make update-agent-usage`
   runs `git pull` there and the upstream installer.
3. **`scripts/build-layout.sh`** (jq): read `layouts/main.json`, then
   - set `title` to `"My Herdr"`, set `cloned_from` to main + `herdr-app --version`
   - append the `usage` block to `panel-body.children`, content
     `{ "mod": "agent-usage" }`
   - write to a temp file, then move it to `layouts/my-herdr.json`
   Find nodes by `id`, never by position, so Herdr reordering things doesn't break it.
   Fail loudly if `panel-body` is missing.
4. **First install** (`make install`):
   - if `my-herdr` doesn't exist yet, run `herdr-app do layout.clone '{"name":"main","as":"my-herdr"}'`
     first, so your Look choices (pane gaps 8, rail, color marks) are copied
   - run the build script over it
   - check `layouts/*.error` and `herdr-app status` errors; stop if any
   - record what was written in `~/.config/herdr-app-setup.manifest`
5. **`make uninstall`**: switch to `main` if `my-herdr` is shown, then remove
   only manifest entries. Leaves upstream Agent Usage alone.

## Acceptance

- `make install` twice in a row gives the same file (idempotent).
- `herdr-app do layout.switch '{"name":"my-herdr"}'` → screenshot looks like
  `main` (same sidebar, tab bar, pane headers, rounded panes).
- `herdr-app do layout.select '{"stack":"panel-body","child":"usage"}'` and
  `layout.show '{"id":"panel"}'` show the Usage panel with Codex data.
- Files and Changes buttons still open their panels.
- `herdr-app status` shows `"errors": []`.
- `make uninstall` → back on `main`, `layouts/my-herdr.json` gone.

## Check-in

Paolla checks `my-herdr` with the panel open.
The boxed panel look is expected at this point.
