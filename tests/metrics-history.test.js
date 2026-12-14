import { test } from "node:test";
import assert from "node:assert/strict";
import { histKey, historyRows, archivedCount, historyTotals, resumeArgv } from "../mods/agent-metrics/model.js";

const h = [
  { agent: "claude", session: "a", mtime: 1, in: 10, out: 5, cache_write: 0, cache_read: 0, by_model: { "claude-opus-5-5": [1e6, 0, 0, 0, 0] } },
  { agent: "codex", session: "b", mtime: 3, in: 100, out: 0, cache_write: 0, cache_read: 0, by_model: { "gpt": [100, 0, 0, 0] } },
  { agent: "claude", session: "c", mtime: 2, in: 1, out: 1, cache_write: 1, cache_read: 0, by_model: {} },
];
const ids = (rows) => rows.map((r) => r.session);

test("live conversations are left out; newest first", () => {
  assert.deepEqual(ids(historyRows(h, ["c"], {}, false)), ["b", "a"]);
});

test("archived ones are hidden unless asked, and flagged", () => {
  const arch = { [histKey(h[2])]: 5 };
  assert.deepEqual(ids(historyRows(h, [], arch, false)), ["b", "a"]);
  const all = historyRows(h, [], arch, true);
  assert.deepEqual(ids(all), ["b", "c", "a"]);
  assert.deepEqual(all.map((r) => r.archived), [false, true, false]);
  assert.equal(archivedCount(h, [], arch), 1);
  assert.equal(archivedCount(h, ["c"], arch), 0);
});

test("the archive key keeps agents apart", () => {
  assert.equal(histKey({ agent: "codex", session: "x" }), "codex:x");
  assert.equal(histKey({ session: "x" }), "claude:x");
});

test("totals add tokens; only Claude is priced", () => {
  const t = historyTotals(h);
  assert.equal(t.tok, 15 + 100 + 3);
  assert.equal(t.usd, 4);
  assert.equal(t.priced, true);
  assert.equal(t.estimated, false);
  assert.deepEqual(historyTotals([]), { tok: 0, usd: 0, estimated: false, priced: false });
});

test("Codex rows follow Codex's own archive, not the shared mark", () => {
  const rows = [
    { agent: "codex", session: "x", mtime: 2, codex_archived: true },
    { agent: "codex", session: "y", mtime: 1, codex_archived: false },
  ];
  const marks = { "codex:y": 1 };
  assert.deepEqual(historyRows(rows, [], marks, false).map((r) => r.session), ["y"]);
  assert.equal(archivedCount(rows, [], marks), 1);
});

test("a past conversation reopens with its agent's resume command", () => {
  assert.deepEqual(resumeArgv({ agent: "claude", session: "s1" }), ["claude", "--resume", "s1"]);
  assert.deepEqual(resumeArgv({ agent: "codex", session: "t1" }), ["codex", "resume", "t1"]);
});
