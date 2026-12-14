import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeRepo, emptyBoard, parseBoard, formatBoard, cardsIn, addCard, moveCard, removeCard, refreshTitles, candidates, matchLive, age, kindOfApp, resumeArgv } from "../mods/kanban/board.js";

const s = (session, extra = {}) => ({ session, title: session.toUpperCase(), cwd: "/r", mtime: 0, ...extra });
const cols = (b) => b.cards.map((c) => `${c.session}:${c.column}`);

test("board files are named like Claude's project folders", () => {
  assert.equal(encodeRepo("/Users/me/dev/@playground/my-repo/"), "-Users-me-dev--playground-my-repo");
});

test("add puts a card at the end of its column; adding again moves it", () => {
  let b = addCard(emptyBoard("/r"), s("a"), "todo", 1);
  b = addCard(b, s("b"), "doing", 2);
  b = addCard(b, s("a"), "done", 3);
  assert.deepEqual(cols(b), ["b:doing", "a:done"]);
  assert.equal(cardsIn(b, "done")[0].title, "A");
});

test("move steps one column and stops at the edges", () => {
  let b = addCard(emptyBoard("/r"), s("a"), "todo");
  assert.equal(moveCard(b, "a", -1), b);
  b = moveCard(b, "a", 1);
  b = moveCard(b, "a", 1);
  assert.deepEqual(cols(b), ["a:done"]);
  assert.equal(moveCard(b, "a", 1), b);
  assert.equal(moveCard(b, "missing", 1), b);
});

test("remove takes a card off", () => {
  const b = addCard(addCard(emptyBoard("/r"), s("a"), "todo"), s("b"), "todo");
  assert.deepEqual(cols(removeCard(b, "a")), ["b:todo"]);
});

test("a board survives a round trip; bad cards and columns are cleaned", () => {
  const b = addCard(emptyBoard("/r"), s("a"), "doing", 5);
  assert.deepEqual(parseBoard(formatBoard(b), "/r"), b);
  const messy = JSON.stringify({ repo: "/r", cards: [{ session: "x", column: "later" }, { title: "no id" }, null] });
  assert.deepEqual(cols(parseBoard(messy, "/r")), ["x:todo"]);
  assert.deepEqual(parseBoard(null, "/r"), emptyBoard("/r"));
});

test("titles follow the sessions; unchanged boards stay the same object", () => {
  const b = addCard(emptyBoard("/r"), s("a"), "todo");
  assert.equal(refreshTitles(b, [s("a")]), b);
  assert.equal(refreshTitles(b, [s("a", { title: "" })]), b);
  assert.equal(refreshTitles(b, [s("a", { title: "renamed" })]).cards[0].title, "renamed");
});

test("candidates skip cards on the board, open ones first, newest first", () => {
  const b = addCard(emptyBoard("/r"), s("on"), "todo");
  const live = [s("l1", { mtime: 1 }), s("l2", { mtime: 2 }), s("on")];
  const recent = [s("c1", { mtime: 9 }), s("l1")];
  assert.deepEqual(candidates(b, live, recent).map((c) => `${c.session}${c.live ? "*" : ""}`), ["l2*", "l1*", "c1"]);
});

test("open sessions match agents by title and folder, then title, then folder", () => {
  const sessions = [s("a", { title: "fix bug", cwd: "/r" }), s("b", { title: "fix bug", cwd: "/q" }), s("c", { title: "", cwd: "/z" })];
  const agents = [
    { address: "t1", title: "fix bug", cwd: "/q" },
    { address: "t2", title: "✳ Fix bug", cwd: "/elsewhere" },
    { address: "t3", title: "zsh", cwd: "/z" },
  ];
  assert.deepEqual(matchLive(sessions, agents), { b: "t1", a: "t2", c: "t3" });
});

test("cards keep their agent; cards saved before Codex support are Claude's", () => {
  const b = addCard(emptyBoard("/r"), s("x", { agent: "codex" }), "todo", 1);
  assert.equal(parseBoard(formatBoard(b), "/r").cards[0].agent, "codex");
  const old = JSON.stringify({ repo: "/r", cards: [{ session: "y", column: "done" }, { session: "z", agent: "grok" }] });
  assert.deepEqual(parseBoard(old, "/r").cards.map((c) => c.agent), ["claude", "claude"]);
});

test("each agent resumes with its own command", () => {
  assert.deepEqual(resumeArgv({ session: "id" }), ["claude", "--resume", "id"]);
  assert.deepEqual(resumeArgv({ agent: "codex", session: "id" }), ["codex", "resume", "id"]);
  assert.equal(kindOfApp("claude-code"), "claude");
  assert.equal(kindOfApp("codex"), "codex");
  assert.equal(kindOfApp(null), null);
});

test("Codex sessions match Codex agents by '<name> | <folder>' titles, never Claude agents", () => {
  const sessions = [s("cx", { agent: "codex", title: "Ship it", cwd: "/r" }), s("cl", { title: "Ship it", cwd: "/r", mtime: 5 })];
  const agents = [
    { address: "claude", title: "Ship it", cwd: "/r", kind: "claude" },
    { address: "codex", title: "Ship it | r", cwd: "/r", kind: "codex" },
  ];
  assert.deepEqual(matchLive(sessions, agents), { cx: "codex", cl: "claude" });
  assert.deepEqual(matchLive([s("cx", { agent: "codex", title: "" })], [{ address: "claude", title: "zsh", cwd: "/r", kind: "claude" }]), {});
});

test("age is short", () => {
  const now = 10 * 86400000;
  assert.equal(age(null, now), "");
  assert.equal(age(now - 30000, now), "now");
  assert.equal(age(now - 5 * 60000, now), "5m");
  assert.equal(age(now - 3 * 3600000, now), "3h");
  assert.equal(age(now - 2 * 86400000, now), "2d");
});
