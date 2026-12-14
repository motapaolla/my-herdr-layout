# What my-herdr adds on top of Herdr's own layout (main).
# One addition per line, joined with "|". Run `make rebuild` after editing.
#
#   add_child("<parent id>"; { ...node... })   append a node to a parent
#   patch("<node id>"; { ...fields... })        change fields of a node
#
# Node ids: `make ids`. Node format: ~/.config/herdr-app/AGENTS.md (Layouts).

include "helpers";

# Agent Usage always visible in the sidebar, below Agents (pick Compact in its footer).
# The right panel had no way to open it: sheet-tabs only draws Files and Changes buttons.
add_child("sidebar-lists"; { id: "usage", type: "block", size: { weight: 1 }, min: 120, content: { mod: "agent-usage" } })

# Changes panel as a tree of folders: our copy of Herdr's `changes` (mods/my-changes).
| set_mod("changes"; "my-changes")

# Brutal Metrics (tokens, cache, context per agent) as a right-panel view: mods/agent-metrics,
# vendored from github.com/coldtatooine/brutal-metrics @ b6f2bf7.
| add_child("panel-body"; { id: "metrics", type: "block", content: { mod: "agent-metrics" } })

# Tab row with a Metrics button after Changes: our copy of Herdr's `sheet-tabs` (mods/my-sheet-tabs).
| set_mod("tabs"; "my-sheet-tabs")

# Kanban of the repo's Claude Code and Codex conversations (To do / Doing / Done) as a right-panel view: mods/kanban.
# Its button in the tab row comes from my-sheet-tabs.
| add_child("panel-body"; { id: "kanban", type: "block", content: { mod: "kanban" } })
