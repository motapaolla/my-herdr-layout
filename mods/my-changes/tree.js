// Pure logic of the tree view: changed files in, visible rows out.
// No herdr or gpui imports, so `node --test` can run it (tests/tree.test.js).

const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

// files: [{ path, add, del, ... }] with "/" separated paths.
// folded: Set of folder paths that are closed.
// Returns rows in display order:
//   { kind: "dir",  depth, name, path, add, del, open }
//   { kind: "file", depth, name, path, add, del, file }
// Folders come before files, both sorted by name. A chain of folders with a
// single folder child and no files shows as one row ("apple/WatchApp").
export function treeRows(files, folded = new Set()) {
  const root = { dirs: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split("/"), name = parts.pop();
    let node = root, path = "";
    for (const part of parts) {
      path = path ? `${path}/${part}` : part;
      if (!node.dirs.has(part)) node.dirs.set(part, { name: part, path, dirs: new Map(), files: [], add: 0, del: 0 });
      node = node.dirs.get(part);
      node.add += file.add ?? 0; node.del += file.del ?? 0;
    }
    node.files.push({ name, file });
  }
  const rows = [];
  const walk = (node, depth) => {
    for (let dir of [...node.dirs.values()].sort(byName)) {
      let name = dir.name;
      while (dir.files.length === 0 && dir.dirs.size === 1) {
        dir = dir.dirs.values().next().value;
        name = `${name}/${dir.name}`;
      }
      const open = !folded.has(dir.path);
      rows.push({ kind: "dir", depth, name, path: dir.path, add: dir.add, del: dir.del, open });
      if (open) walk(dir, depth + 1);
    }
    for (const { name, file } of [...node.files].sort(byName)) {
      rows.push({ kind: "file", depth, name, path: file.path, add: file.add ?? 0, del: file.del ?? 0, file });
    }
  };
  walk(root, 0);
  return rows;
}

// SELECT: which files go into the commit. The panel keeps the unchecked paths
// (`excluded`), so a file that shows up later starts checked.
// prefix: a file path, a folder path, or "" for the whole list.
const under = (path, prefix) => prefix === "" || path === prefix || path.startsWith(prefix + "/");

// "all" | "none" | "some" for the files under prefix.
export function selectionState(files, prefix, excluded) {
  let on = 0, off = 0;
  for (const f of files) if (under(f.path, prefix)) excluded.has(f.path) ? off++ : on++;
  return off === 0 ? "all" : on === 0 ? "none" : "some";
}

// New excluded set: unchecks everything under prefix if all of it was checked, else checks it all.
export function toggleSelection(files, prefix, excluded) {
  const next = new Set(excluded), uncheck = selectionState(files, prefix, excluded) === "all";
  for (const f of files) if (under(f.path, prefix)) uncheck ? next.add(f.path) : next.delete(f.path);
  return next;
}
