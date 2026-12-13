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
