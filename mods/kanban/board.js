// Board logic for the kanban mod. Pure (no Herdr imports), so tests/kanban.test.js can run it with node.
//
// A board is one repository's cards; each card is a Claude Code or Codex conversation (session id) in a column.
// Saved as ~/.config/herdr-kanban/<encodeRepo(root)>.json:
//   { "repo": "/path/to/repo", "cards": [{ "session", "agent", "title", "cwd", "column", "added" }] }
// "agent" is "claude" or "codex"; cards saved before Codex support have none and are Claude's.

export const COLUMNS = [["todo", "To do"], ["doing", "Doing"], ["done", "Done"]];
const IDS = COLUMNS.map(([id]) => id);
export const AGENTS = ["claude", "codex"];
const agentOf = (x) => (AGENTS.includes(x) ? x : "claude");

// Which agent a Herdr agent runs, from what it reports (OSC 7501 `app`): "claude", "codex" or null.
export const kindOfApp = (app) => (/codex/i.test(app ?? "") ? "codex" : /claude/i.test(app ?? "") ? "claude" : null);

// The command that resumes a conversation in a new terminal.
export const resumeArgv = ({ agent, session }) => (agentOf(agent) === "codex" ? ["codex", "resume", session] : ["claude", "--resume", session]);

// The board file's name for a repo root, as Claude Code names its project folders ("/a/@b/c" -> "-a--b-c").
export const encodeRepo = (root) => root.replace(/\/+$/, "").replace(/[^A-Za-z0-9-]/g, "-");

export const emptyBoard = (repo) => ({ repo, cards: [] });

// Text of a board file -> board. Unknown columns fall back to To do; cards without a session are dropped.
export function parseBoard(text, repo) {
  if (!text) return emptyBoard(repo);
  const data = JSON.parse(text);
  const cards = (Array.isArray(data?.cards) ? data.cards : [])
    .filter((c) => c && typeof c.session === "string" && c.session)
    .map((c) => ({ session: c.session, agent: agentOf(c.agent), title: String(c.title ?? ""), cwd: c.cwd ?? null, column: IDS.includes(c.column) ? c.column : "todo", added: c.added ?? 0 }));
  return { repo: data?.repo ?? repo, cards };
}

export const formatBoard = (board) => JSON.stringify(board, null, 2) + "\n";

export const cardsIn = (board, column) => board.cards.filter((c) => c.column === column);

// Adds a conversation to a column, at its end. A conversation already on the board moves there instead.
export function addCard(board, { session, agent, title, cwd }, column, now = Date.now()) {
  const rest = board.cards.filter((c) => c.session !== session);
  return { ...board, cards: [...rest, { session, agent: agentOf(agent), title: title ?? "", cwd: cwd ?? null, column, added: now }] };
}

// Moves a card one column left (-1) or right (+1), to the end of that column. No-op at the edges.
export function moveCard(board, session, dir) {
  const card = board.cards.find((c) => c.session === session);
  if (!card) return board;
  const to = IDS[IDS.indexOf(card.column) + dir];
  if (!to) return board;
  return { ...board, cards: [...board.cards.filter((c) => c !== card), { ...card, column: to }] };
}

export const removeCard = (board, session) => ({ ...board, cards: board.cards.filter((c) => c.session !== session) });

// Refreshes card titles from what the sessions now say (a /rename, or Claude's own title arriving later).
// Returns the same board object when nothing changed, so callers can skip a save.
export function refreshTitles(board, sessions) {
  const by = Object.fromEntries(sessions.filter((s) => s.title).map((s) => [s.session, s.title]));
  if (!board.cards.some((c) => by[c.session] && by[c.session] !== c.title)) return board;
  return { ...board, cards: board.cards.map((c) => (by[c.session] && by[c.session] !== c.title ? { ...c, title: by[c.session] } : c)) };
}

// Conversations that can still be added: not on the board, open ones first, then newest first.
export function candidates(board, live, recent) {
  const on = new Set(board.cards.map((c) => c.session)), seen = new Set();
  const out = [];
  for (const [list, isLive] of [[live, true], [recent, false]]) {
    for (const s of [...list].sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))) {
      if (on.has(s.session) || seen.has(s.session)) continue;
      seen.add(s.session);
      out.push({ ...s, live: isLive });
    }
  }
  return out;
}

const clean = (x) => (x ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim().toLowerCase();
export const normPath = (p) => (p ?? "").replace(/\/+$/, "");

// Session -> Herdr agent address. Claude Code titles its terminal with the session title, Codex with
// "<thread name> | <folder>", so: same title and folder first, then same title, then the newest unused
// session in the agent's folder. A Claude session never goes to a Codex agent nor the reverse; an agent
// that reports no app takes either. Simplified from matchSessions in mods/agent-metrics/model.js.
// `agents`: [{ address, title, cwd, kind }].
export function matchLive(sessions, agents) {
  const out = {}, used = new Set();
  const take = (a, s) => { out[s.session] = a.address; used.add(a.address); };
  const fits = (a, s) => !used.has(a.address) && (!a.kind || a.kind === agentOf(s.agent));
  const sameTitle = (term, sess) => term === sess || term.startsWith(sess + " | ");
  for (const sameFolder of [true, false]) {
    for (const s of sessions) {
      if (out[s.session] || !clean(s.title)) continue;
      const a = agents.find((a) => fits(a, s) && sameTitle(clean(a.title), clean(s.title)) && (!sameFolder || normPath(a.cwd) === normPath(s.cwd)));
      if (a) take(a, s);
    }
  }
  for (const s of [...sessions].sort((x, y) => (y.mtime ?? 0) - (x.mtime ?? 0))) {
    if (out[s.session]) continue;
    const a = agents.find((a) => fits(a, s) && a.cwd && normPath(a.cwd) === normPath(s.cwd));
    if (a) take(a, s);
  }
  return out;
}

// "now", "5m", "3h", "2d" since an epoch-ms time; "" when unknown.
export function age(ms, now = Date.now()) {
  if (!ms) return "";
  const m = Math.floor((now - ms) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
