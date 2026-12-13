# 03: Rebuild automatically when Herdr updates

Read `00-context.md` first. Needs plan 01 done.

## Goal

When Herdr changes its own layout, `my-herdr` is rebuilt from the new one
without Paolla doing anything. A broken rebuild never replaces a working one.

## Approach

A macOS LaunchAgent with `WatchPaths` on
`~/.config/herdr-app/layouts/main.json`. Herdr rewrites that file on every
start, so the job wakes then, at no cost while idle.

Alternative considered: a mod that checks the version at start and runs
the build. Rejected: it only runs while `my-herdr` is shown, and a broken
layout could stop it from running at all.

## Changes

1. **`scripts/rebuild.sh`**
   - hash `main.json` (`shasum -a 256`); exit if equal to the hash stored in
     `~/.config/herdr-app-setup.state` (nothing changed: the common case)
   - back up `layouts/my-herdr.json` to a dated copy
     (`my-herdr.json.bak-<time>`, keep the last 3) outside `layouts/` so
     Herdr doesn't list it
   - run `build-layout.sh`; wait 2 s; check `layouts/my-herdr.error` and
     `herdr-app status` errors
   - on failure: restore the backup and post a macOS notification
     (`osascript -e 'display notification ...'`) saying what failed
   - on success: store the new hash; log a line to `~/Library/Logs/my-herdr-layout.log`
   - also diff upstream `agent-usage` against `mods/my-agent-usage/UPSTREAM`
     and only *notify* if upstream changed (no auto-merge of code)
2. **`launchd/com.paolla.my-herdr-layout.plist`** (template; install fills in paths)
   with `WatchPaths`, `ThrottleInterval` 10, stdout/stderr to the log.
3. **Make targets**: `make auto-on` (copy plist to `~/Library/LaunchAgents`,
   `launchctl bootstrap gui/$(id -u)`), `make auto-off`, `make logs`.
   `make uninstall` also runs `auto-off`.

## Acceptance

- Test against a temp copy of the Herdr home, never the real one.
  `build-layout.sh` and `rebuild.sh` accept the home folder as a variable
  (`HERDR_APP_HOME`) for this. `touch` alone doesn't count as a change
  (same hash).
- Simulated change (add a harmless field to the test `main.json`) → rebuilt
  file contains it and still has the `usage` block.
- Simulated break (delete `sidebar-lists`) → old file kept, notification shown,
  log line written.
- Restarting Herdr with no update → log shows "unchanged", file untouched.
- `make auto-off` removes the job (`launchctl print` no longer lists it).

## Check-in

Tell Paolla the auto-rebuild is on, where the log is, and how to turn it off.
