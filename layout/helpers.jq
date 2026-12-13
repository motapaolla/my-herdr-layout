# Helpers for layout/additions.jq. Nodes are always found by id, never by
# position, so the build keeps working when Herdr reorders its layout.

def nodes_with_id($id): [.. | objects | select(.id? == $id)];

# Append $node to the children of the node whose id is $parent.
def add_child($parent; $node):
  if (nodes_with_id($parent) | length) != 1 then
    error("add_child: expected exactly one node with id \"\($parent)\" in Herdr's layout")
  elif (nodes_with_id($node.id) | length) > 0 then
    error("add_child: id \"\($node.id)\" already exists in Herdr's layout")
  else
    (.. | objects | select(.id? == $parent) | .children) += [$node]
  end;

# Merge $fields into the node whose id is $id (e.g. change a size).
def patch($id; $fields):
  if (nodes_with_id($id) | length) != 1 then
    error("patch: expected exactly one node with id \"\($id)\" in Herdr's layout")
  else
    (.. | objects | select(.id? == $id)) |= . + $fields
  end;

# Point the block $id at another mod, keeping its props (e.g. bare).
def set_mod($id; $mod):
  if (nodes_with_id($id) | length) != 1 then
    error("set_mod: expected exactly one node with id \"\($id)\" in Herdr's layout")
  else
    (.. | objects | select(.id? == $id) | .content.mod) = $mod
  end;
