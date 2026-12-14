// Kanban: the Claude Code and Codex conversations of the focused terminal's repository in To do / Doing / Done,
// as a right-panel view (layout/additions.jq puts it in panel-body; my-sheet-tabs draws its button).
//
// Cards are conversations (session ids), not terminals: closing an agent keeps its card, and clicking a
// closed one resumes it (`claude --resume <id>` or `codex resume <id>` in a new tab). Clicking an open one
// goes to its agent. A Claude conversation is open while its process runs; a Codex one while a Herdr Codex
// agent matches it (Codex records nothing that says which threads a terminal has open).
// Nothing joins the board by itself: "+" on a column lists the repo's conversations to add there.
// Cards move only by hand (‹ ›), × takes one off the board.
//
// Data: sessions.py reads ~/.claude and ~/.codex (read-only). Each repo's board is ~/.config/herdr-kanban/<repo>.json
// (board.js has the format); the folder is created by `make mods`.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, panes, focused, exec, run, home, appHome, theme, readTextFile, writeTextFile, checking } from "herdr";
import { COLUMNS, encodeRepo, emptyBoard, parseBoard, formatBoard, cardsIn, addCard, moveCard, removeCard, refreshTitles, candidates, matchLive, normPath, age, kindOfApp, resumeArgv } from "./board.js";

const REFRESH_MS = 5000;
const dir = () => `${home()}/.config/herdr-kanban`;
const script = () => `${appHome()}/mods/kanban/sessions.py`;
const repoName = (root) => root?.split("/").pop() ?? "";
const inside = (cwd, root) => Boolean(cwd && root) && (normPath(cwd) === normPath(root) || normPath(cwd).startsWith(normPath(root) + "/"));

export default class Kanban extends View {
  init(_props, cx) {
    this.live = [];          // open Claude conversations, any folder (sessions.py)
    this.codex = [];         // Codex conversations of the last days, any folder: open when an agent matches one
    this.recent = null;      // closed conversations of the repo, while a picker is open (null: loading)
    this.roots = {};         // folder -> git root ("" when not in a repo)
    this.repo = null;        // git root the board shows
    this.board = null;
    this.raw = null;         // board file text as last read or written (null: no file yet)
    this.picking = null;     // column whose "+" list is open
    this.error = null;
    this.busy = false;
    if (checking()) return;
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
    cx.timer.every(30000, (cx) => cx.notify()); // ages
    this.refresh(cx);
  }

  async sessions(args) {
    const r = await exec("python3", ["-I", script(), `${home()}/.claude`, ...args], { timeout: 20000 });
    if (r.code !== 0) throw new Error((r.stderr || "sessions.py failed").trim().split("\n").pop());
    return JSON.parse(r.stdout);
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const d = await this.sessions([]);
        this.live = d.live; this.codex = d.codex ?? [];
        await this.followFocus(cx);
        if (this.board) {
          const next = refreshTitles(this.board, [...this.live, ...this.codex]);
          if (next !== this.board) { this.board = next; this.save(cx); }
        }
        if (this.error?.startsWith("sessions")) this.error = null;
      } catch (e) {
        this.error = `sessions: ${e?.message ?? e}`;
      }
      this.busy = false;
      cx.notify();
    });
  }

  // Herdr agents with what matchLive needs: their terminal title, live folder and kind.
  agentList() {
    const cwds = Object.fromEntries(panes().map((p) => [p.terminal, p.cwd]));
    return agents().map((a) => ({ address: a.address, title: a.title, cwd: cwds[a.address] ?? null, status: a.status, kind: kindOfApp(a.app) }));
  }

  // Open conversations and the agent showing each: { open: [session], bySession: { session: address } }.
  // Claude's open ones come first; a Codex thread counts only when an agent that says it is Codex matches
  // it, since an old rollout in the same folder proves nothing.
  matched(agentsNow) {
    const bySession = matchLive(this.live, agentsNow), used = new Set(Object.values(bySession));
    Object.assign(bySession, matchLive(this.codex, agentsNow.filter((a) => a.kind === "codex" && !used.has(a.address))));
    return { open: [...this.live, ...this.codex.filter((s) => bySession[s.session])], bySession };
  }

  // Which repo to show: the focused agent's conversation folder (a shell's folder goes stale while Claude
  // runs in it), else the focused terminal's folder. Out of any repo, the board stays where it was.
  async followFocus(cx) {
    const f = focused();
    if (!f?.terminal) return;
    const { open, bySession } = this.matched(this.agentList());
    const session = open.find((s) => bySession[s.session] === f.terminal);
    const folder = session?.cwd ?? f.cwd;
    if (!folder) return;
    if (this.roots[folder] === undefined) {
      const r = await exec("git", ["-C", folder, "rev-parse", "--show-toplevel"], { timeout: 5000 }).catch(() => null);
      this.roots[folder] = r?.code === 0 ? r.stdout.trim() : "";
    }
    const root = this.roots[folder];
    if (root && root !== this.repo) await this.load(root, cx);
  }

  path(root) { return `${dir()}/${encodeRepo(root)}.json`; }

  async load(root, cx) {
    this.repo = root; this.board = emptyBoard(root); this.raw = null; this.picking = null; this.recent = null;
    try {
      const text = await readTextFile(this.path(root));
      if (this.repo !== root) return;
      this.raw = text; this.board = parseBoard(text, root); this.error = null;
    } catch (e) { this.error = `board: ${e?.message ?? e}`; }
    cx.notify();
  }

  save(cx) {
    const root = this.repo, text = formatBoard(this.board), expected = this.raw;
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(this.path(root), text, expected);
        if (this.repo === root) { this.raw = text; this.error = null; }
      } catch (e) {
        // Changed elsewhere (another Herdr window): reload rather than overwrite.
        this.error = "Board changed on disk, reloaded."; await this.load(root, cx);
      }
      cx.notify();
    });
  }

  update(change, cx) {
    if (!this.board) return;
    this.board = change(this.board);
    this.save(cx); cx.notify();
  }

  togglePicker(column, cx) {
    if (this.picking === column) { this.picking = null; cx.notify(); return; }
    this.picking = column; this.recent = null;
    const root = this.repo;
    cx.spawn(async (cx) => {
      try {
        const d = await this.sessions(["--recent", root]);
        if (this.repo === root) { this.live = d.live; this.codex = d.codex ?? []; this.recent = d.recent; }
      } catch (e) { this.recent = []; this.error = `sessions: ${e?.message ?? e}`; }
      cx.notify();
    });
    cx.notify();
  }

  // Open conversation: go to its agent. Closed (or no agent shows it): resume it in a new tab.
  open(card, address) {
    if (address) run("agent.focus", { terminal: address });
    else run("tab.new", { folder: card.cwd ?? this.repo, argv: resumeArgv(card), name: card.title || undefined, focus: true });
  }

  render(cx) {
    const t = theme();
    const stop = (_e, cx) => cx.stop_propagation();
    const agentsNow = this.agentList();
    const { open, bySession } = this.matched(agentsNow);
    const liveBy = Object.fromEntries(open.map((s) => [s.session, s]));
    const color = { working: t.working, blocked: t.blocked, done: t.done, idle: t.dim };
    // Marks Codex conversations; Claude's, the usual case, go unmarked.
    const codexTag = () => div().flex_none().px(4).rounded(3).text_size(9.5).font_semibold().text_color(t.dim)
      .border_1().border_color(t.border).child("CODEX");
    // Status of a card: its agent's (Herdr), else what Claude Code reports, else closed.
    const statusOf = (session) => {
      const addr = bySession[session], a = addr && agentsNow.find((x) => x.address === addr);
      if (a?.status) return a.status;
      const s = liveBy[session];
      return s ? (s.status === "busy" ? "working" : "idle") : null;
    };

    const iconButton = (id, label, tip, onClick, enabled = true) => div().id(id).px(5).text_size(13)
      .text_color(enabled ? t.dim : t.border).tooltip(tip)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)))
      .on_mouse_down("left", stop).on_click((_e, cx) => { if (enabled) onClick(cx); }).child(label);

    const card = (c, col) => {
      const status = statusOf(c.session), addr = bySession[c.session], live = Boolean(liveBy[c.session]);
      return h_flex().id(`card-${c.session}`).min_h(34).px(8).py(5).gap(8).items_center().rounded(6)
        .border_1().border_color(t.border).bg(t.background).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(live ? "Go to this conversation's agent" : "Resume this conversation in a new tab")
        .on_click(() => this.open(c, addr))
        .child(div().size(8).flex_none().rounded(4).bg(status ? (color[status] ?? t.dim) : t.border))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5)
          .text_color(live ? t.foreground : t.muted).child(c.title || c.session.slice(0, 8)))
        .when(c.agent === "codex", (el) => el.child(codexTag()))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(age(liveBy[c.session]?.mtime ?? c.added)))
        .child(iconButton(`left-${c.session}`, "‹", "Move left", (cx) => this.update((b) => moveCard(b, c.session, -1), cx), col !== "todo"))
        .child(iconButton(`right-${c.session}`, "›", "Move right", (cx) => this.update((b) => moveCard(b, c.session, 1), cx), col !== "done"))
        .child(iconButton(`del-${c.session}`, "×", "Take off the board", (cx) => this.update((b) => removeCard(b, c.session), cx)));
    };

    const picker = (col) => {
      const list = this.recent === null ? null : candidates(this.board, open.filter((s) => inside(s.cwd, this.repo)), this.recent);
      return v_flex().id(`picker-${col}`).gap(2).p(4).rounded(6).border_1().border_color(t.accent).bg(t.popover)
        .when(list === null, (el) => el.child(div().p(6).text_size(11.5).text_color(t.dim).child("Loading conversations…")))
        .when(list?.length === 0, (el) => el.child(div().p(6).text_size(11.5).text_color(t.dim).child("No other conversations in this repo.")))
        .children((list ?? []).map((s) => h_flex().id(`pick-${s.session}`).min_h(28).px(6).gap(8).items_center().rounded(5)
          .cursor_pointer().hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => { this.picking = null; this.update((b) => addCard(b, s, col), cx); })
          .child(div().size(7).flex_none().rounded(4).bg(s.live ? t.working : t.border))
          .child(div().flex_1().min_w(0).truncate().text_size(12).child(s.title || s.session.slice(0, 8)))
          .when(s.agent === "codex", (el) => el.child(codexTag()))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(age(s.mtime)))));
    };

    const column = ([id, label]) => {
      const cards = cardsIn(this.board, id);
      return v_flex().id(`col-${id}`).gap(5)
        .child(h_flex().h(26).gap(6).items_center()
          .child(div().text_size(11).font_semibold().text_color(t.muted).child(label.toUpperCase()))
          .child(div().text_size(11).text_color(t.dim).child(String(cards.length)))
          .child(div().flex_1())
          .child(div().id(`add-${id}`).px(6).rounded(4).text_size(14).cursor_pointer()
            .text_color(this.picking === id ? t.foreground : t.dim).hover((s) => s.text_color(t.foreground).bg(t.hover))
            .tooltip(`Add a conversation to ${label}`)
            .on_click((_e, cx) => this.togglePicker(id, cx)).child(this.picking === id ? "−" : "+")))
        .when(this.picking === id, (el) => el.child(picker(id)))
        .when(cards.length === 0 && this.picking !== id, (el) => el.child(div().px(8).py(6).text_size(11.5).text_color(t.dim).child("Empty")))
        .children(cards.map((c) => card(c, id)));
    };

    return v_flex().id("kanban").size_full().min_h(0).text_color(t.foreground)
      .child(h_flex().h(36).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(13).font_semibold().child("Kanban"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(repoName(this.repo))))
      .child(!this.board
        ? div().p(14).text_size(12).text_color(t.dim).child("Focus a terminal inside a git repository.")
        : v_flex().id("columns").flex_1().min_h(0).px(10).py(8).gap(12).overflow_y_scrollbar().children(COLUMNS.map(column)))
      .when(Boolean(this.error), (el) => el.child(div().px(12).py(6).flex_none().text_size(11).text_color(t.ansi1).border_t(1).border_color(t.border).child(this.error)));
  }
}
