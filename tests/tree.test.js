import { test } from "node:test";
import assert from "node:assert/strict";
import { treeRows } from "../mods/my-changes/tree.js";

const f = (path, add = 0, del = 0) => ({ path, add, del, status: "M" });
const show = (rows) => rows.map((r) => `${"  ".repeat(r.depth)}${r.kind === "dir" ? (r.open ? "v " : "> ") : ""}${r.name}`);

test("files at the root stay flat, sorted", () => {
  assert.deepEqual(show(treeRows([f("SPEC.md"), f("Makefile")])), ["Makefile", "SPEC.md"]);
});

test("folders come before files", () => {
  assert.deepEqual(show(treeRows([f("Makefile"), f("docs/a.md")])), ["v docs", "  a.md", "Makefile"]);
});

test("a chain of single folders is one row", () => {
  const rows = treeRows([f("apple/WatchApp/A.swift"), f("apple/WatchApp/B.swift")]);
  assert.deepEqual(show(rows), ["v apple/WatchApp", "  A.swift", "  B.swift"]);
  assert.equal(rows[0].path, "apple/WatchApp");
});

test("a folder with a file of its own is not merged with its child", () => {
  const rows = treeRows([f("apple/README.md"), f("apple/WatchApp/A.swift")]);
  assert.deepEqual(show(rows), ["v apple", "  v WatchApp", "    A.swift", "  README.md"]);
});

test("folders sum the lines of everything inside", () => {
  const rows = treeRows([f("a/x.js", 2, 1), f("a/b/y.js", 10, 5), f("a/b/z.js", 1, 0)]);
  const dir = (path) => rows.find((r) => r.kind === "dir" && r.path === path);
  assert.deepEqual([dir("a").add, dir("a").del], [13, 6]);
  assert.deepEqual([dir("a/b").add, dir("a/b").del], [11, 5]);
});

test("a folded folder hides its children and keeps its totals", () => {
  const rows = treeRows([f("a/x.js", 2, 1), f("a/b/y.js", 3, 0), f("c.js")], new Set(["a"]));
  assert.deepEqual(show(rows), ["> a", "c.js"]);
  assert.equal(rows[0].add, 5);
});

test("file rows keep the original file object and full path", () => {
  const file = f("docs/plans/a.md", 1, 1);
  const row = treeRows([file]).find((r) => r.kind === "file");
  assert.equal(row.file, file);
  assert.equal(row.path, "docs/plans/a.md");
});
