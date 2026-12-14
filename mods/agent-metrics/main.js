// Per-agent usage metrics for the selected space: context, tokens, cache, and a blink
// for agents that need a human (blocked) or are waiting on other agents.
// Data: Claude Code transcripts and Codex rollouts, read in WSL by collect.py. Read-only; no network.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, HoverCard } from "gpui-base";
import { avatar, animated } from "./avatar.js";
import { SCOPE_KEY, SCOPES, normDir, inScope } from "./scope.js";
import { HIGH, detailOf, detailRows, winOf, kindOfApp, kindInfo, isCodex, fmt, moneyOf, costTip, sessionCost, acctName, acctKey, turnOf, wslPath, turnsLeft, age, normPath, matchSessions, histKey, historyRows, archivedCount, historyTotals, resumeArgv } from "./model.js";
import { spaces, agents, terminals, panes, focused, exec, hc, appHome, home, window, theme, run, shared, setShared, settings, props as blockProps, openOverlay, closeOverlay } from "herdr";

// Feed for the Flow tab (agent-flow): the collector's message events, `to` resolved here by match().
const FLOW_KEY = "flow.events", FLOW_HEARTBEAT_MS = 15000;
// The Flow tab's RETRY writes a time here; a newer one than the last seen reads again now.
const RETRY_KEY = "metrics.retry";
// Per-agent details for the detail dialog (opened from this tab and from the Flow tab): { at, by: { address: detailOf() } }.
const DETAIL_KEY = "metrics.detail";
// What ASK STATUS types into an agent: a short, answerable request.
const ASK_TEXT = "Resuma em até 5 linhas: o que você está fazendo agora, o que falta e se algo está bloqueado.";

const DISTRO = "Ubuntu";
const REFRESH_MS = 5000;
const AUTO_MS = 8000; // play: how long each tab stays before the next
// Herdr stops an exec after 30s unless told otherwise, and a first read of many long transcripts can pass that.
const COLLECT_MS = 120000;
const STUCK_MS = COLLECT_MS + 15000; // a collector run older than this is treated as hung
const scriptPath = () => wslPath(appHome()) + "/mods/agent-metrics/collect.py";
// my-herdr: HISTORY, every conversation of the focused terminal's project (history.py), with an archive.
const historyPath = () => wslPath(appHome()) + "/mods/agent-metrics/history.py";
const ARCHIVE_KEY = "metrics.archived"; // { "<agent>:<session>": archivedAtMs }, persisted by Herdr
const HISTORY_MS = 60000; // re-read the project's conversations this often (and whenever the project changes)
const HIST_SHOW = 30;     // rows listed before SHOW ALL

// Low-poly rainbow border for a working agent's card: flat rainbow facets, alternately lit and shaded,
// stepping one facet per tick (the avatar's 200ms timer). An overlay: no size change, takes no clicks.
const RAINBOW = ["#ff4d4d", "#ff9f43", "#ffd93d", "#4ade80", "#38bdf8", "#818cf8", "#c084fc"];
const shade = (hex, k) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");
const FX = 14, FY = 5, EDGE = 3;
function rainbowEdge(tick) {
  const n = 2 * (FX + FY);
  const at = (p) => { const i = (((p - tick) % n) + n) % n, b = RAINBOW[i % RAINBOW.length]; return i % 2 ? shade(b, 0.72) : b; };
  // Facets need an explicit cross size: a row centers its children instead of stretching them, so a facet
  // with only flex_1 is 0px tall and the top and bottom edges vanish.
  const hsegs = (count, pos) => Array.from({ length: count }, (_, i) => div().flex_1().h_full().bg(at(pos(i))));
  const vsegs = (count, pos) => Array.from({ length: count }, (_, i) => div().flex_1().w_full().bg(at(pos(i))));
  // One absolute strip per edge, so all four always draw: top and bottom run the width, left and right the height.
  return div().absolute().inset_0().overflow_hidden()
    .child(v_flex().absolute().inset_0().child(h_flex().w_full().h(EDGE).children(hsegs(FX, (i) => i))))
    .child(h_flex().absolute().inset_0().justify_end().child(v_flex().h_full().w(EDGE).children(vsegs(FY, (i) => FX + i))))
    .child(v_flex().absolute().inset_0().justify_end().child(h_flex().w_full().h(EDGE).children(hsegs(FX, (i) => FX + FY + (FX - 1 - i)))))
    .child(h_flex().absolute().inset_0().child(v_flex().h_full().w(EDGE).children(vsegs(FY, (i) => 2 * FX + FY + (FY - 1 - i)))));
}

// Opens the detail dialog of one agent (the same mod, role "detail"; the Flow tab opens it too).
// The logo of an agent kind (Claude Code, Codex, Grok Build) at `px`; null when the kind is unknown.
// A logo with its own colors is an image; a one-color one is an svg drawn in its tint.
const kindLogo = (kind, px) => {
  const k = kindInfo(kind);
  if (!k) return null;
  return k.tint ? svg(k.icon).size(px).flex_none().text_color(k.tint) : image(k.icon).size(px).flex_none();
};

const openDetail = (address) => openOverlay({ mod: "agent-metrics", kind: "dialog", props: { role: "detail", address }, width: 560, height: 600 });

export default class AgentMetrics extends View {
  init(_props, cx) {
    // The same mod draws the panel and, as a dialog (role "detail"), one agent's details.
    this.role = blockProps()?.role ?? "panel";
    if (this.role === "detail") { this.addr = blockProps()?.address ?? null; cx.timer.every(1000, (cx) => cx.notify()); return; }
    this.data = null;      // last collector output
    this.error = null;
    this.created = {};     // terminal address -> created_ms (never changes)
    this.width = 300;
    this.busy = false;
    this.tick = 0; this.anim = false;
    this.auto = false; this.autoAt = 0; // play/pause: rotate the tabs
   
    this.view = "total"; // "total" = whole session (default), "turn" = last turn (my-herdr: cost moved to its own cell)
    // my-herdr: HISTORY state. roots: folder -> git root ("" outside a repo); history: { root, sessions } of the last read.
    this.roots = {}; this.history = null; this.histBusy = false; this.histAt = 0; this.histError = null;
    this.showArchived = false; this.histAll = false;
    // Avatars step through their poses only while some agent is active (each tick redraws the window).
    cx.timer.every(200, (cx) => { if (this.anim) { this.tick++; cx.notify(); } });
    cx.timer.every(1000, (cx) => {
      this.refreshHistory(cx);
      const rt = shared(RETRY_KEY);
      if (typeof rt === "number" && rt > (this.retryAt ?? 0)) { this.retryAt = rt; this.busy = false; this.refresh(cx); }
      if (!this.auto || Date.now() - this.autoAt < AUTO_MS) return;
      const order = ["total", "turn"];
      this.view = order[(order.indexOf(this.view) + 1) % order.length];
      this.autoAt = Date.now();
      cx.notify();
    });
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
    this.refresh(cx);
  }

  refresh(cx) {
    // A run that hangs (hc or exec never answers) must not freeze the numbers for good: after STUCK_MS the
    // next tick starts a new run, and the stale one is ignored when it finally ends.
    if (this.busy && Date.now() - this.busySince < STUCK_MS) return;
    this.busy = true;
    this.busySince = Date.now();
    const run = (this.run = (this.run ?? 0) + 1);
    cx.spawn(async (cx) => {
      // cx.sleep is the runtime's timer (there is no setTimeout in a mod).
      const within = (p, ms) => Promise.race([p, cx.sleep(ms).then(() => { throw new Error("timeout"); })]);
      try {
        for (const a of terminals().filter((x) => x.state === "live")) {
          if (this.created[a.address]) continue;
          try { this.created[a.address] = JSON.parse((await within(hc(["get", a.address, "--json"]), 10000)).stdout).created_ms ?? 0; }
          catch (e) { this.created[a.address] = 0; }
        }
        const win = window()?.platform === "windows";
        const r = await within(win
          ? exec("wsl.exe", ["-d", DISTRO, "python3", scriptPath(), wslPath(home()) + "/.claude"], { timeout: COLLECT_MS })
          : exec("python3", [scriptPath(), home() + "/.claude"], { timeout: COLLECT_MS }), COLLECT_MS + 5000);
        if (run !== this.run) return;
        if (r.code !== 0) throw new Error((r.stderr || "collector failed").split("\n").slice(-2).join(" "));
        this.data = JSON.parse(r.stdout);
        this.error = null;
        this.publishFlow();
        this.publishDetail();
      } catch (e) {
        this.error = String(e?.message ?? e);
        // The Flow tab says the feed is down (it draws no sends meanwhile).
        if (shared(FLOW_KEY)?.ok || shared(FLOW_KEY)?.error !== this.error) { this.flowSig = null; setShared(FLOW_KEY, { ok: false, at: Date.now(), error: this.error, events: [] }); }
      }
      if (run === this.run) this.busy = false;
      cx.notify();
    });
  }

  // my-herdr: the project (git root of the focused terminal's folder) and its conversations. Checked every
  // second (cheap: the root is cached per folder); history.py runs when the project changes or every HISTORY_MS.
  refreshHistory(cx) {
    if (this.histBusy) return;
    const folder = focused()?.cwd ?? spaces().find((s) => s.active)?.folder;
    if (!folder) return;
    const root = this.roots[folder];
    if (root !== undefined && this.history?.root === (root || folder) && Date.now() - this.histAt < HISTORY_MS) return;
    this.histBusy = true;
    cx.spawn(async (cx) => {
      try {
        if (this.roots[folder] === undefined) {
          const r = await exec("git", ["-C", folder, "rev-parse", "--show-toplevel"], { timeout: 5000 }).catch(() => null);
          this.roots[folder] = r?.code === 0 ? r.stdout.trim() : "";
        }
        const proj = this.roots[folder] || folder;
        const win = window()?.platform === "windows";
        const r = await (win
          ? exec("wsl.exe", ["-d", DISTRO, "python3", historyPath(), wslPath(home()) + "/.claude", wslPath(proj)], { timeout: COLLECT_MS })
          : exec("python3", [historyPath(), home() + "/.claude", proj], { timeout: COLLECT_MS }));
        if (r.code !== 0) throw new Error((r.stderr || "history failed").split("\n").slice(-2).join(" "));
        this.history = { root: proj, sessions: JSON.parse(r.stdout).sessions ?? [] };
        this.histError = null;
      } catch (e) {
        this.histError = String(e?.message ?? e);
      }
      this.histAt = Date.now();
      this.histBusy = false;
      cx.notify();
    });
  }

  // my-herdr: opens a past conversation in a new tab, in its own folder (like the Kanban). A Codex one archived
  // in Codex is unarchived first, so `codex resume` finds it.
  resume(s, cx) {
    const open = () => {
      try { run("tab.new", { folder: s.cwd ?? this.history?.root, argv: resumeArgv(s), name: s.title || undefined, focus: true }); }
      catch (e) { this.histError = `resume: ${String(e?.message ?? e)}`; }
      this.histAt = 0;
      cx.notify();
    };
    if (s.agent !== "codex" || !s.codex_archived) return open();
    cx.spawn(async (cx) => {
      try { await this.codexArchive("unarchive", s.session); open(); }
      catch (e) { this.histError = `codex unarchive: ${String(e?.message ?? e)}`; cx.notify(); }
    });
  }

  // my-herdr: runs `codex archive|unarchive <thread id>`. Codex usually comes from nvm, which only an
  // interactive shell loads, so a `codex` Herdr cannot start is retried through one.
  async codexArchive(verb, id) {
    const win = window()?.platform === "windows";
    const viaShell = () => win
      ? exec("wsl.exe", ["-d", DISTRO, "bash", "-ic", 'codex "$1" "$2"', "_", verb, id], { timeout: 30000 })
      : exec("/bin/zsh", ["-ic", 'codex "$1" "$2"', "_", verb, id], { timeout: 30000 });
    let r = win ? null : await exec("codex", [verb, id], { timeout: 30000 }).catch(() => null);
    if (!r || r.code === 127) r = await viaShell();
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || "failed").trim().split("\n").slice(-1)[0]);
  }

  // my-herdr: the HISTORY section, under the live cards. Archived rows are hidden unless "N ARCHIVED" is on.
  historySection(t) {
    const MONO = "JetBrains Mono";
    if (!this.history && !this.histError) return div().id("hist-loading").px(2).pt(4).text_size(10).font_family(MONO).font_bold().text_color(t.dim).loop("opacity", { from: 0.35, to: 1, period: 1200 }).child("HISTORY · READING…");
    // Live = shown by an agent's card in Herdr. The collector's own list is wider (Codex counts every rollout
    // touched in two days), so a closed conversation would hide from HISTORY until then.
    const live = Object.values(this.match(this.allNodes())).map((s) => s.session);
    const archived = shared(ARCHIVE_KEY) ?? {};
    const sessions = this.history?.sessions ?? [];
    const rows = historyRows(sessions, live, archived, this.showArchived);
    const nArch = archivedCount(sessions, live, archived);
    const tot = historyTotals(rows.filter((r) => !r.archived));
    const repo = (this.history?.root ?? "").split("/").pop().toUpperCase();
    // Claude: a mark in shared state. Codex: its own archive (`codex archive` moves the rollouts to
    // ~/.codex/archived_sessions, the Codex app sees it too), then the history is read again.
    const setArchived = (s, on, cx) => {
      if (s.agent !== "codex") {
        const next = { ...(shared(ARCHIVE_KEY) ?? {}) };
        if (on) next[histKey(s)] = Date.now(); else delete next[histKey(s)];
        setShared(ARCHIVE_KEY, next);
        return;
      }
      const k = histKey(s);
      if (this.histPending?.[k]) return;
      this.histPending = { ...(this.histPending ?? {}), [k]: true };
      cx.spawn(async (cx) => {
        try {
          await this.codexArchive(on ? "archive" : "unarchive", s.session);
          this.histAt = 0; // read again on the next tick
        } catch (e) {
          this.histError = `codex ${on ? "archive" : "unarchive"}: ${String(e?.message ?? e)}`;
        }
        const { [k]: _, ...rest } = this.histPending; this.histPending = rest;
        cx.notify();
      });
    };
    const small = (id, label, tip, fn) => div().id(id).flex_none().px(5).h(16).flex().items_center().cursor_pointer()
      .text_size(9.5).font_family(MONO).font_black().border(2).border_color(t.border).text_color(t.muted)
      .hover((s) => s.border_color(t.foreground).text_color(t.foreground))
      .tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); fn(cx); cx.notify(); }).child(label);
    const shown = this.histAll ? rows : rows.slice(0, HIST_SHOW);
    const line = (s) => {
      const tok = (s.in ?? 0) + (s.out ?? 0) + (s.cache_write ?? 0), cost = sessionCost(s);
      const k = histKey(s);
      return h_flex().id(`h-${k}`).w_full().gap(6).px(6).py(4).items_center().border(2).border_color(t.border).bg(t.surface)
        .when(s.archived, (el) => el.opacity(0.5))
        .child(kindLogo(s.agent, 11) ?? div().w(11))
        .child(div().id(`ht-${k}`).flex_1().min_w(0).truncate().cursor_pointer().text_size(10.5).font_family(MONO).font_bold().text_color(t.foreground)
          .hover((st) => st.text_color(t.accent).underline())
          .tooltip(`${s.title || s.session}\n${s.cwd ?? ""}\nClick: open it in a new tab (${resumeArgv(s).join(" ")})`)
          .on_click((_e, cx) => { cx.stop_propagation(); this.resume(s, cx); })
          .child((s.title || s.session.slice(0, 8)).toUpperCase()))
        .child(div().flex_none().text_size(10).font_family(MONO).text_color(t.dim).child(s.mtime ? age(Date.now() - s.mtime) : "—"))
        .child(div().id(`hk-${k}`).flex_none().text_size(10.5).font_family(MONO).font_black().text_color(t.muted)
          .tooltip(cost ? costTip(cost.estimated) : "Tokens (input + output + cache writes)")
          .child(fmt(tok) + (cost ? ` / ${moneyOf(cost.usd, cost.estimated)}` : "")))
        .child(this.histPending?.[k]
          ? div().flex_none().px(5).h(16).flex().items_center().text_size(9.5).font_family(MONO).font_black().text_color(t.dim).loop("opacity", { from: 0.35, to: 1, period: 900 }).child("…")
          : s.archived
          ? small(`hu-${k}`, "UNARCHIVE", s.agent === "codex" ? "codex unarchive: back in Codex's list and in HISTORY" : "Show this conversation in HISTORY again", (cx) => setArchived(s, false, cx))
          : small(`ha-${k}`, "ARCHIVE", s.agent === "codex" ? "codex archive: archived in Codex too (Codex app included)" : "Hide this conversation from HISTORY (Claude Code has no archive of its own)", (cx) => setArchived(s, true, cx)));
    };
    return v_flex().id("metrics-history").flex_none().w_full().gap(4).pt(4)
      .child(h_flex().gap(6).items_center().px(2)
        .child(div().flex_1().min_w(0).truncate().text_size(10).font_family(MONO).font_black().text_color(t.muted)
          .child(`HISTORY · ${repo} · ${rows.filter((r) => !r.archived).length}`))
        .child(div().id("hist-total").flex_none().text_size(10).font_family(MONO).font_black().text_color(t.muted)
          .tooltip(tot.priced ? "Conversations not archived. " + costTip(tot.estimated) : "Conversations not archived")
          .child(fmt(tot.tok) + (tot.priced ? ` / ${moneyOf(tot.usd, tot.estimated)}` : ""))))
      .when(Boolean(this.histError), (el) => el.child(div().id("hist-error").px(2).truncate().text_size(10).font_family(MONO).font_bold().text_color(t.blocked).tooltip(this.histError).child(`HISTORY READ FAILED: ${this.histError}`)))
      .when(rows.length === 0 && !this.histError, (el) => el.child(div().px(2).text_size(10.5).font_family(MONO).text_color(t.dim).child("No past conversations in this project")))
      .children(shown.map(line))
      .child(h_flex().gap(6).px(2).items_center()
        .when(rows.length > HIST_SHOW, (el) => el.child(small("hist-all", this.histAll ? "SHOW LESS" : `SHOW ALL ${rows.length}`, "List every conversation", () => { this.histAll = !this.histAll; })))
        .child(div().flex_1())
        .when(nArch > 0, (el) => el.child(small("hist-arch", this.showArchived ? "HIDE ARCHIVED" : `${nArch} ARCHIVED`, "Show or hide archived conversations", () => { this.showArchived = !this.showArchived; }))));
  }

  // Every agent of every space and their live sub-agent terminals, as match() wants them.
  allNodes() {
    const all = terminals(), list = [];
    const walk = (addr, depth) => {
      for (const x of all.filter((x) => x.parent === addr && x.state === "live")) { list.push({ address: x.address, depth }); walk(x.address, depth + 1); }
    };
    for (const a of agents()) { list.push({ address: a.address, depth: 0 }); walk(a.address, 1); }
    return list;
  }

  // Publishes each agent's details (what the detail dialog shows) when they change.
  publishDetail() {
    const by = {};
    for (const [addr, s] of Object.entries(this.match(this.allNodes()))) by[addr] = detailOf(s);
    const sig = JSON.stringify(by);
    if (sig === this.detailSig) return;
    this.detailSig = sig;
    setShared(DETAIL_KEY, { at: Date.now(), by });
  }

  // Publishes the collector's events (contract: id, seq, ts, from, from_name, to, to_session, kind, summary)
  // for agent-flow. The collector knows only the receiver's session; the terminal comes from match(), over
  // every agent of every space and their live sub-agents. Unresolved events are dropped. Written when the
  // events change, and at least every FLOW_HEARTBEAT_MS so the Flow tab can tell a live feed from a stale one.
  publishFlow() {
    const evs = this.data?.events;
    if (!Array.isArray(evs)) return;
    const list = this.allNodes();
    const bySession = {};
    for (const [addr, s] of Object.entries(this.match(list))) bySession[s.session] = addr;
    const events = evs
      .map((e) => ({ ...e, to: e.to ?? bySession[e.to_session] ?? null }))
      .filter((e) => e.from && e.to && e.from !== e.to);
    const sig = events.map((e) => `${e.id}>${e.to}`).join(",");
    if (sig === this.flowSig && Date.now() - (this.flowAt ?? 0) < FLOW_HEARTBEAT_MS) return;
    this.flowSig = sig; this.flowAt = Date.now();
    setShared(FLOW_KEY, { ok: true, at: this.flowAt, orchestrator: null, events });
  }

  // terminal address -> collector session (the rules live in model.js: matchSessions).
  match(list) {
    const cwds = Object.fromEntries(panes().map((p) => [p.terminal, p.cwd]));
    const kinds = Object.fromEntries([...panes(), ...agents()].filter((x) => x.app).map((x) => [x.terminal ?? x.address, kindOfApp(x.app)]));
    const titleOf = (addr) => agents().find((a) => a.address === addr)?.title
      || panes().find((p) => p.terminal === addr)?.title
      || terminals().find((x) => x.address === addr)?.title;
    const folderOf = (addr) => normPath(cwds[addr] ?? terminals().find((x) => x.address === addr)?.cwd);
    return matchSessions(this.data?.sessions ?? [], list, { created: this.created, titleOf, folderOf, kinds });
  }

  // Brutalist summary: big mono numbers, thick borders, solid blocks. Turns red and blinks when someone is needed.
  hero(t, { space, rows, loading, tips, headline, totalTok, totalUsd, totalEst, cachePct, ctxPct, cfg, needs, waiting, accounts }) {
    const MONO = "JetBrains Mono";
    const ACCT = "#7f8f9a"; // account tag: a cool, dim slate between the palette's #7a8076 and #95a7a7
    const hot = needs > 0;
    // Palette grays from the reference still; rust (#95553a) when someone is needed.
    const bg = hot ? "#95553a" : "#7a8076", fg = "#0a1312", edge = hot ? "#b09270" : "#95a7a7";
    // Hover card: rests on `trigger` for 250ms, then lists `lines` ([name, value]) under a title.
    const MAXL = 10;
    const hov = (id, trigger, title, lines) => {
      if (!lines?.length) return trigger;
      const card = v_flex().min_w(160).max_w(300).p(8).gap(3).bg(t.popover).border(1).border_color(t.border).rounded(6)
        .child(div().text_size(9).font_family(MONO).font_bold().text_color(t.dim).child(title))
        .children(lines.slice(0, MAXL).map(([k, v]) => h_flex().gap(12).items_baseline()
          .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_family(MONO).text_color(t.foreground).child(String(k)))
          .child(div().flex_none().text_size(10.5).font_family(MONO).font_bold().text_color(t.muted).child(String(v ?? "")))))
        .when(lines.length > MAXL, (el) => el.child(div().text_size(9.5).font_family(MONO).text_color(t.dim).child(`+${lines.length - MAXL} more`)));
      return HoverCard.new(id).open_delay(250).trigger(trigger).content(card);
    };
    // A round icon button: 18px circle, 2px ink border, filled when `on`.
    const circle = (id, on) => div().id(id).flex_none().w(18).h(18).flex().items_center().justify_center().cursor_pointer()
      .rounded_full().border(2).border_color(fg).bg(on ? fg : "#00000000").text_color(on ? bg : fg);
    // Compact stat cell: value over label, centered, thin rule on the right. `warn` tints the value;
    // `lines` (optional) are what its hover card lists.
    const cell = (value, label, last, warn, lines) => {
      const el = v_flex().w_full().min_w(0).px(4).py(4).items_center()
        .when(!last, (e) => e.border_r(2).border_color(fg))
        .child(div().text_size(15).font_family(MONO).font_black().text_color(warn ? "#522d1b" : fg).truncate().child(value))
        .child(div().text_size(9).font_family(MONO).font_bold().text_color(fg).child(label));
      return div().flex_1().min_w(0).child(hov(`hov-${label}`, el, label, lines));
    };
    return div().flex_none().p(8).child(v_flex().w_full().border(3).border_color(edge).bg(bg)
      // Headline: one line on what the agents are doing; the blocked and waiting chips sit beside it.
      .child(h_flex().px(10).pt(6).items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(11).font_family(MONO).font_black().text_color(fg)
          .when(loading, (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1200 })).child(headline))
        .when(hot, (el) => el.child(div().px(6).bg(fg).text_size(11).font_family(MONO).font_black().text_color(bg).loop("opacity", { from: 0.25, to: 1, period: 650 }).child(`${needs} NEEDS YOU`)))
        .when(!hot && waiting > 0, (el) => el.child(div().px(6).border(2).border_color(fg).text_size(11).font_family(MONO).font_black().text_color(fg).loop("opacity", { from: 0.4, to: 1, period: 1500 }).child(`${waiting} WAITING`)))
        // Accounts: shown on hover only, so a screenshot of the panel carries no email.
        // Round icon buttons: info (hover) | play/pause (click), one visual pattern.
        .child(hov("hov-accounts", circle("accounts-info", false).child(svg("mods/agent-metrics/info.svg").size(10)), accounts.length > 1 ? `${accounts.length} ACCOUNTS` : "ACCOUNT",
          (accounts.length ? accounts : [{ name: "?", n: 0 }]).map((x) => [x.name, [x.org, x.n ? `×${x.n}` : null].filter(Boolean).join(" ")])))
        .child(div().flex_none().w(2).h(14).bg(fg))
        // Play/pause: cycles SESSION > LAST TURN on a timer.
        .child(circle("view-auto", this.auto)
          .tooltip(this.auto ? "Pause: stop cycling the tabs" : `Play: cycle SESSION and LAST TURN every ${AUTO_MS / 1000}s`)
          .on_click((_e, cx) => { cx.stop_propagation(); this.auto = !this.auto; this.autoAt = Date.now(); cx.notify(); })
          .child(svg(this.auto ? "mods/agent-metrics/pause.svg" : "mods/agent-metrics/play.svg").size(8))))
      // Views on the left, stacked (SESSION, LAST TURN); the one big figure on the right, centered,
      // never cut: it shrinks with its length. Saves a row of height.
      .child(h_flex().px(10).pt(6).pb(4).gap(10).items_center()
        .child(v_flex().flex_none().w(86).gap(4)
          .children([["total", "SESSION"], ["turn", "LAST TURN"]].map(([k, label]) => {
            const on = this.view === k;
            return div().id(`view-${k}`).w_full().h(18).flex().items_center().justify_center().cursor_pointer()
              .text_size(10).font_family(MONO).font_black().border(2).border_color(fg)
              .bg(on ? fg : "#00000000").text_color(on ? bg : fg)
              .tooltip(k === "turn" ? "Tokens and cache since the last prompt" : "Tokens and cache of the whole session")
              .on_click((_e, cx) => { cx.stop_propagation(); this.view = k; this.autoAt = Date.now(); cx.notify(); })
              .child(label);
          })))
        .child((() => {
          const txt = loading ? "…" : fmt(totalTok);
          const size = txt.length <= 5 ? 42 : txt.length <= 7 ? 34 : txt.length <= 9 ? 28 : 22;
          const fig = v_flex().id("tokens-total").w_full().py(2).items_center().justify_center()
            .child(div().text_size(size).line_height(1).font_family(MONO).font_black().text_color(fg).child(txt))
            .child(div().mt(3).text_size(9).line_height(1).font_family(MONO).font_bold().text_color(fg).child("TOKENS"));
          return div().flex_1().min_w(0).child(hov("hov-figure", fig, "TOKENS BY AGENT", tips.figure));
        })()))
      .child(h_flex().border_t(2).border_color(fg)
        .child(cell(String(rows.length), "AGENTS", false, false, tips.agents))
        .child(cell(loading ? "…" : `${cachePct}%`, "CACHE", false, false, tips.cache))
        .child(cell(loading ? "…" : `${Math.round(ctxPct * 100)}%`, "CTX MAX", true, !loading && ctxPct >= HIGH, tips.ctx)))
      .child(h_flex().border_t(2).border_color(fg)
        // my-herdr: COST (estimated, whole session) in place of PLUGINS.
        .child(cell(loading ? "…" : moneyOf(totalUsd, totalEst), "COST", false, false, tips.cost))
        .child(cell(loading ? "…" : String(cfg.mcp), "MCP", false, false, tips.mcp))
        .child(cell(loading ? "…" : String(cfg.hooks), "HOOKS", true, false, tips.hooks)))
      .child(h_flex().border_t(2).border_color(fg).px(10).py(5).gap(6).items_center()
        .child(div().flex_none().text_size(9).font_family(MONO).font_bold().text_color(fg).child("SCOPE"))
        .children(SCOPES.map(([k, label, tip]) => {
          const on = (shared(SCOPE_KEY) ?? "space") === k;
          return div().id(`scope-${k}`).flex_1().h(15).flex().items_center().justify_center().cursor_pointer()
            .text_size(9).font_family(MONO).font_black().border(1).border_color(fg)
            .bg(on ? fg : "#00000000").text_color(on ? bg : fg).tooltip(tip)
            .on_click((_e, cx) => { cx.stop_propagation(); setShared(SCOPE_KEY, k); cx.notify(); })
            .child(label);
        })))
    );
  }

  // The detail dialog: everything the collector knows about one agent, and a few actions on it.
  detail() {
    const t = theme(), MONO = "JetBrains Mono";
    const d = shared(DETAIL_KEY)?.by?.[this.addr] ?? null;
    const a = agents().find((x) => x.address === this.addr), term = terminals().find((x) => x.address === this.addr);
    const name = String(panes().find((p) => p.terminal === this.addr)?.name || term?.name || a?.title || this.addr).toUpperCase();
    const status = a?.status ?? term?.status ?? "idle";
    const close = () => { try { closeOverlay(blockProps().overlay); } catch (e) { /* already gone */ } };
    const btn = (id, label, tip, fn, primary) => div().id(id).flex_none().px(10).h(26).flex().items_center().cursor_pointer()
      .text_size(11).font_family(MONO).font_black().border(2).border_color(primary ? t.foreground : t.border)
      .bg(primary ? t.foreground : "#00000000").text_color(primary ? t.background : t.muted)
      .hover((s) => s.border_color(t.foreground).text_color(primary ? t.background : t.foreground))
      .tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); fn(cx); }).child(label);
    const send = (text) => hc(["send", this.addr, text]).catch((e) => { this.error = String(e?.message ?? e); });
    const SEGS = 24, win = d?.win || 200000, nBase = d?.base ? Math.max(1, Math.round((d.base / win) * SEGS)) : 0;
    const nUsed = d ? Math.min(SEGS, Math.max(nBase, Math.round((d.ctx / win) * SEGS))) : 0;
    const full = d && d.ctx / win >= HIGH;
    const c = { blocked: t.blocked, working: t.working, done: t.done, idle: t.dim }[status] ?? t.dim;
    return v_flex().id("detail-root").size_full().bg(t.surface).p(16).gap(10)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(16).font_family(MONO).font_black().text_color(t.foreground).child(name))
        .when(Boolean(d && kindInfo(d.kind)), (el) => el.child(div().id("detail-kind").flex_none().tooltip(kindInfo(d.kind).name).child(kindLogo(d.kind, 18))))
        .child(div().flex_none().px(6).h(18).flex().items_center().text_size(10.5).font_family(MONO).font_black().border(2).border_color(c).text_color(c).child(String(status).toUpperCase())))
      .when(Boolean(d?.title), (el) => el.child(div().truncate().text_size(11).font_family(MONO).text_color(t.muted).child(d.title)))
      .when(!d, (el) => el.child(div().text_size(12).font_family(MONO).text_color(t.dim).child("No collector data for this agent yet.")))
      .when(Boolean(d), (el) => el.child(h_flex().h(6).w_full().gap(2).children(Array.from({ length: SEGS }, (_, i) =>
        div().flex_1().h_full().bg(i < nBase ? "#7a8076" : i < nUsed ? (full ? "#95553a" : "#b09270") : "#1d1e19")))))
      .when(Boolean(d), (el) => el.child(v_flex().id("detail-rows").flex_1().min_h(0).gap(5).overflow_y_scrollbar()
        .children(detailRows(d, Date.now()).map(([k, v]) => h_flex().gap(12).items_baseline()
          .child(div().flex_none().w(150).text_size(10).font_family(MONO).font_bold().text_color(t.dim).child(k))
          .child(div().flex_1().min_w(0).text_size(11.5).font_family(MONO).text_color(t.foreground).child(v))))))
      .when(!d, (el) => el.child(div().flex_1()))
      .child(h_flex().gap(8).justify_end().items_center()
        .child(btn("d-ask", "ASK STATUS", `Types into this agent: "${ASK_TEXT}"`, () => send(ASK_TEXT)))
        .child(btn("d-compact", "/COMPACT", "Run /compact in this agent", () => send("/compact")))
        .child(btn("d-open", "OPEN TERMINAL", "Show this agent's terminal", () => { try { run("agent.focus", { terminal: this.addr }); } catch (e) { /* gone */ } close(); }, true))
        .child(btn("d-close", "CLOSE", "Esc also closes", close)));
  }

  render() {
    if (this.role === "detail") return this.detail();
    const t = theme();
    const space = spaces().find((s) => s.active);
    const all = terminals();
    // Agents shown in this space, then their sub-agents (terminals an agent started), indented under them.
    // Scope: the shown space, every agent whose folder is the focused terminal's folder (any space), or all agents.
    const scope = shared(SCOPE_KEY) ?? "space";
    const paneDir = Object.fromEntries(panes().map((p) => [p.terminal, p.cwd]));
    // A name someone gave the pane (pane.rename) comes before the terminal's name and the agent's title.
    const paneName = (addr) => panes().find((p) => p.terminal === addr)?.name || null;
    const projectDir = normDir(focused()?.cwd ?? space?.folder);
    const top = agents().filter((a) => inScope(scope, { spaceId: space?.id, projectDir, agentSpace: a.space, agentDir: normDir(paneDir[a.address] ?? terminals().find((x) => x.address === a.address)?.cwd) }));
    const list = [];
    // One card per terminal: `agents()` also lists sub-agents, which walk() already nests under their parent.
    const placed = new Set();
    const nested = new Set();
    const under = (addr, seen) => {
      for (const x of all.filter((x) => x.parent === addr && x.state === "live" && !seen.has(x.address))) { seen.add(x.address); nested.add(x.address); under(x.address, seen); }
    };
    for (const a of top) under(a.address, new Set([a.address]));
    const walk = (addr, depth) => {
      for (const x of all.filter((x) => x.parent === addr && x.state === "live" && !placed.has(x.address))) {
        placed.add(x.address);
        list.push({ address: x.address, status: x.status, focused: false, depth, name: paneName(x.address) || x.name });
        walk(x.address, depth + 1);
      }
    };
    for (const a of top) {
      if (nested.has(a.address) || placed.has(a.address)) continue;
      placed.add(a.address);
      list.push({ address: a.address, status: a.status, focused: a.focused, depth: 0, name: paneName(a.address) || all.find((x) => x.address === a.address)?.name || a.title || a.address });
      walk(a.address, 1);
    }
    const sess = this.match(list);

    const rows = list.map((a) => {
      const kids = all.filter((x) => x.parent === a.address && x.state === "live" && (x.status === "working" || x.status === "blocked"));
      const state = a.status === "blocked" ? "blocked" : kids.length > 0 ? "waiting" : a.status;
      const s = sess[a.address];
      const u = this.view === "turn" ? turnOf(s) : s;
      const kind = s?.agent ?? kindOfApp(agents().find((x) => x.address === a.address)?.app);
      // Session cost, always (my-herdr). No price applies to every agent (Codex runs on a plan: its card shows plan use).
      const cost = s ? sessionCost(s) : null;
      return { a, name: a.name, kids, state, s, u, usd: cost?.usd ?? 0, est: cost?.estimated ?? false, priced: Boolean(cost), kind };
    });

    // Accounts in this space, from each agent's own session; most used first.
    const tally = new Map();
    for (const r of rows) {
      const k = acctKey(r.s?.account);
      const e = tally.get(k) ?? { name: k === "?" ? "?" : k, org: r.s?.account?.org ?? null, n: 0 };
      e.n++; tally.set(k, e);
    }
    const accounts = [...tally.values()].sort((x, y) => y.n - x.n);
    const mainAcct = accounts[0]?.name;
    this.anim = rows.some((r) => animated(r.state));
    const totalUsd = rows.reduce((x, r) => x + r.usd, 0), totalEst = rows.some((r) => r.est);
    const totalTok = rows.reduce((x, r) => x + (r.u ? r.u.in + r.u.out + r.u.cache_write : 0), 0);
    // Space-wide cache hit (same formula as a card) and the fullest context among its agents.
    const cs = rows.filter((r) => r.s);
    const cachePct = Math.round((cs.reduce((x, r) => x + r.u.cache_read, 0) / Math.max(1, cs.reduce((x, r) => x + r.u.in + r.u.cache_read + r.u.cache_write, 0))) * 100);
    const ctxPct = cs.reduce((x, r) => Math.max(x, r.s.ctx / winOf(r.s)), 0);
    // What the space's folders have configured: the union over its agents, so a shared user setting counts once.
    const names = (k) => [...new Set(cs.flatMap((r) => r.s.config?.[k] ?? []))];
    const cfg = { plugins: names("plugins").length, mcp: names("mcp").length, hooks: names("hooks").length };
    const needs = rows.filter((r) => r.state === "blocked").length;
    const waiting = rows.filter((r) => r.state === "waiting").length;

    // Honest numbers: nothing is zero until the collector has answered once; a failed read keeps the last data.
    const loading = !this.data && !this.error;
    const color = { blocked: t.blocked, waiting: t.accent, working: t.working, done: t.done, idle: t.dim };
    // Brutalist rows: square blocks, 2px borders, mono caps, a solid status stamp, a chunky segmented bar.
    const MONO = "JetBrains Mono";
    const ACCT = "#7f8f9a"; // account tag: a cool, dim slate between the palette's #7a8076 and #95a7a7
    const label = (r) => r.state === "blocked" ? "NEEDS YOU"
      : r.state === "waiting" ? `WAITING ${r.kids.length}`
      : r.state.toUpperCase();

    const stamp = (r) => {
      const c = color[r.state] ?? t.dim, solid = r.state === "blocked" || r.state === "waiting" || r.state === "working";
      const el = div().flex_none().px(6).h(18).flex().items_center().text_size(10.5).font_family(MONO).font_black()
        .border(2).border_color(c).bg(solid ? c : "#00000000").text_color(solid ? (t.accent_foreground ?? t.background) : c).child(label(r));
      if (r.state === "blocked") return el.loop("opacity", { from: 0.2, to: 1, period: 650 });
      if (r.state === "waiting") return el.loop("opacity", { from: 0.45, to: 1, period: 1500 });
      return el;
    };

    // Context bar like /context: base (system prompt, tools, rules, skills, MCP = the session's first turn),
    // conversation (the rest), free. Palette: gray, sand, rust when nearly full.
    const SEGS = 24;
    const BASE_C = "#7a8076", CONV_C = "#b09270", HIGH_C = "#95553a", FREE_C = "#1d1e19";
    const bar = (r) => {
      const ctx = r.s?.ctx ?? 0, win = winOf(r.s), base = Math.min(r.s?.base ?? 0, ctx);
      const nBase = base > 0 ? Math.max(1, Math.round((base / win) * SEGS)) : 0;
      const nUsed = Math.min(SEGS, Math.max(nBase, Math.round((ctx / win) * SEGS)));
      const conv = ctx / win >= HIGH ? HIGH_C : CONV_C;
      return h_flex().h(5).w_full().gap(2).children(Array.from({ length: SEGS }, (_, i) =>
        div().flex_1().h_full().bg(i < nBase ? BASE_C : i < nUsed ? conv : FREE_C)));
    };

    // /clear: types /clear into the agent's terminal, starting a fresh context. It throws the conversation
    // away, so the first click arms it (CONFIRM?) and a second click within 3s sends it. Codex has /clear too.
    const ARM_MS = 3000;
    const clearBtn = (r) => {
      const armed = this.armed?.address === r.a.address && Date.now() - this.armed.at < ARM_MS;
      const cmd = "/clear";
      return div().id(`clr-${r.a.address}`).flex_none().px(6).h(18).flex().items_center()
        .text_size(10.5).font_family(MONO).font_black().cursor_pointer()
        .border(2).border_color(armed ? t.blocked : t.border)
        .bg(armed ? t.blocked : "#00000000").text_color(armed ? (t.accent_foreground ?? t.background) : t.muted)
        .hover((s) => s.border_color(armed ? t.blocked : t.foreground).text_color(armed ? (t.accent_foreground ?? t.background) : t.foreground))
        .tooltip(armed ? "Click again to clear this agent's context" : `Run ${cmd} in this agent`)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (armed) {
            this.armed = null;
            hc(["send", r.a.address, cmd]).catch((e) => { this.error = String(e?.message ?? e); });
          } else {
            this.armed = { address: r.a.address, at: Date.now() };
          }
          cx.notify();
        })
        .child(armed ? "CONFIRM?" : cmd.toUpperCase());
    };

    // /compact: summarizes the conversation in place, so nothing is lost and one click is enough.
    const compactBtn = (r) => div().id(`cmp-${r.a.address}`).flex_none().px(6).h(18).flex().items_center()
      .text_size(10.5).font_family(MONO).font_black().cursor_pointer()
      .border(2).border_color(t.border).text_color(t.muted)
      .hover((s) => s.border_color(t.foreground).text_color(t.foreground))
      .tooltip("Run /compact in this agent")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        hc(["send", r.a.address, "/compact"]).catch((e) => { this.error = String(e?.message ?? e); cx.notify(); });
      })
      .child("/COMPACT");

    const TERM_W = (r) => (r.a.depth > 0 ? 34 : 40);
    const row = (r) => {
      const c = color[r.state] ?? t.dim, hot = r.state === "blocked", s = r.s, ctx = s?.ctx ?? 0;
      const ink = hot ? c : t.foreground, win = winOf(s), pct = s ? ctx / win : 0;
      // Codex: the share of the plan's rate limit used (its primary window).
      const plan = isCodex(s) ? s.plan : null;
      const planPct = plan?.used != null ? Math.round(plan.used) : null;
      const left = turnsLeft(s);
      const cache = s ? Math.round((r.u.cache_read / Math.max(1, r.u.in + r.u.cache_read + r.u.cache_write)) * 100) : 0;
      const active = r.state === "working" || r.state === "blocked" || r.state === "waiting";
      // Processing: working itself, or a parent whose sub-agents are working (shown as WAITING).
      const working = r.state === "working" || r.state === "waiting" || r.a.status === "working";
      return h_flex().id(`m-${r.a.address}`).w_full().ml(r.a.depth * 12).relative()
        .border(2).border_color(working ? "#00000000" : hot ? c : t.border).bg(hot ? c + "26" : t.surface)
        // my-herdr: no avatar or agent logo, only the terminal code (less clutter).
        .child(v_flex().flex_none().self_stretch().w(TERM_W(r)).items_center().justify_center().bg(t.chrome).border_r(2).border_color(hot ? c : t.border)
          // terminal code (hc address)
          // click: open (focus) this agent's terminal; sub-agents without a pane get one
          .child(div().id(`term-${r.a.address}`).flex_none().px(3).cursor_pointer()
            .text_size(r.a.depth > 0 ? 9 : 10).font_family(MONO).font_bold().text_color(hot ? c : t.muted)
            .hover((s) => s.text_color(t.accent).underline())
            .tooltip(`Open terminal ${r.a.address}`)
            .on_click((_e, cx) => {
              cx.stop_propagation();
              try { run("agent.focus", { terminal: r.a.address }); }
              catch (e) { this.error = String(e?.message ?? e); cx.notify(); }
            })
            .child(r.a.address)))
        .child(v_flex().flex_1().min_w(0).p(8).gap(6)
          .child(h_flex().gap(8).items_center()
            .child(div().id(`nm-${r.a.address}`).flex_1().min_w(0).truncate().cursor_pointer().text_size(r.a.depth > 0 ? 11 : 12).font_family(MONO).font_black().text_color(r.a.focused ? t.accent : ink)
              .hover((s) => s.text_color(t.accent).underline()).tooltip("Details")
              .on_click((_e, cx) => { cx.stop_propagation(); openDetail(r.a.address); })
              .child(r.name.toUpperCase()))
            .child(stamp(r)))
          .child(s ? bar(r) : div().h(5).border(2).border_color(t.border))
          .child(h_flex().gap(8).items_baseline().text_size(11).font_family(MONO).text_color(t.muted)
            .when(!s, (el) => el.child(div().font_bold().text_color(ink).when(loading, (e) => e.loop("opacity", { from: 0.35, to: 1, period: 1200 })).child(loading ? "READING…" : "NO DATA")))
            .when(Boolean(s), (el) => {
              // Narrow panels: context and the right-hand figure always show; the secondary items give way first,
              // elapsed time, then turns left, then cache (estimated mono widths against the room).
              const ctxTxt = `${fmt(ctx)}/${fmt(win)}`, rightTxt = isCodex(s) ? (planPct === null ? "—" : `${planPct}%`) : fmt(r.u.in + r.u.out + r.u.cache_write) + (r.priced ? ` / ${moneyOf(r.usd, r.est)}` : "");
              const extras = [
                { txt: `⚡${cache}%`, el: div().flex_none().child(`⚡${cache}%`) },
                left !== null && { txt: `~${left > 99 ? "99+" : left}T`, el: div().flex_none().text_color(left <= 10 ? "#b09270" : t.muted).font_bold().child(`~${left > 99 ? "99+" : left}T`) },
                s.mtime && { txt: age(Date.now() - s.mtime), el: div().flex_none().child(age(Date.now() - s.mtime)) },
              ].filter(Boolean);
              const room = this.width / (settings()?.zoom || 1) - 16 - r.a.depth * 12 - 4 - TERM_W(r) - 16;
              const wOf = (txt, size) => String(txt).length * size * 0.62;
              let used = wOf(ctxTxt, 11) + wOf(rightTxt, 15) + 8;
              const keep = extras.filter((x) => { used += 8 + wOf(x.txt, 11); return used <= room; });
              return el
              .child(div().flex_none().font_bold().text_color(pct >= HIGH ? t.blocked : ink).child(ctxTxt))
              .child(h_flex().flex_1().min_w(0).gap(8).items_baseline().overflow_hidden().children(keep.map((x) => x.el)))
              .when(!isCodex(s), (e) => e.child(div().flex_none().id(`tok-${r.a.address}`).text_size(15).font_black().text_color(t.foreground)
                .tooltip("Tokens (input + output + cache writes) of the selected view / " + (r.priced ? costTip(r.est) : "no price for this agent")).child(rightTxt)))
              .when(isCodex(s), (e) => e.child(div().flex_none().id(`plan-${r.a.address}`).text_size(15).font_black().text_color(planPct >= 80 ? t.blocked : t.foreground)
                .tooltip(`${plan?.type ? plan.type.toUpperCase() + " plan" : "Plan"}: ${planPct ?? "?"}% of the ${plan?.window_min ? Math.round(plan.window_min / 1440) + "-day" : ""} limit used`)
                .child(planPct === null ? "—" : `${planPct}%`)));
            }))
          .when(Boolean(s?.tool) && active, (el) => el.child(div().truncate().text_size(10.5).font_family(MONO).text_color(hot ? c : t.dim).child(`▸ ${s.tool}`)))
          // Bottom row: the account (only when it is not the main one), small and dim on the left, cut
          // with an ellipsis before it can push the buttons; the buttons stay right-aligned.
          .child(h_flex().items_center().gap(6)
            .child(div().flex_1().min_w(0)
              .when(accounts.length > 1 && acctKey(s?.account) !== mainAcct, (el) => el.child(
                div().id(`acct-${r.a.address}`).truncate().text_size(9.5).font_family(MONO).font_bold().text_color(ACCT)
                  .tooltip(`Account: ${acctName(s?.account) ?? "?"}`)
                  .child(`@${(acctName(s?.account) ?? "?").split("@").pop().split(".")[0].toUpperCase()}`))))
            .child(compactBtn(r)).child(clearBtn(r))))
        // Last child: drawn over the avatar column and the content, so all four edges show.
        .when(working, (el) => el.child(rainbowEdge(this.tick)));
    };

    // Headline, and what each hover card lists (nothing until the first read: no empty cards).
    const working = rows.filter((r) => r.state === "working").length;
    const headline = loading ? "READING…" : this.error && !this.data ? "READ FAILED" : rows.length === 0 ? "NO AGENTS" : working > 0 ? `${working} WORKING` : "ALL IDLE";
    const nm = (r) => r.name.toUpperCase();
    const tokOf = (r) => (r.u ? r.u.in + r.u.out + r.u.cache_write : 0);
    const tips = loading ? {} : {
      figure: rows.filter((r) => r.s).sort((x, y) => tokOf(y) - tokOf(x)).map((r) => [nm(r), fmt(tokOf(r))]),
      cost: rows.filter((r) => r.s && r.priced).sort((x, y) => y.usd - x.usd).map((r) => [nm(r), moneyOf(r.usd, r.est)]),
      agents: rows.map((r) => [nm(r), label(r)]),
      cache: cs.map((r) => [nm(r), `${Math.round((r.u.cache_read / Math.max(1, r.u.in + r.u.cache_read + r.u.cache_write)) * 100)}%`]),
      ctx: [...cs].sort((x, y) => y.s.ctx / winOf(y.s) - x.s.ctx / winOf(x.s))
        .map((r) => [nm(r), `${fmt(r.s.ctx)}/${fmt(winOf(r.s))} · ${Math.round((r.s.ctx / winOf(r.s)) * 100)}%`]),
      plugins: names("plugins").map((n) => [n, ""]), mcp: names("mcp").map((n) => [n, ""]), hooks: names("hooks").map((n) => [n, ""]),
    };

    return v_flex().id("metrics-root").size_full().bg(t.chrome).overflow_hidden()
      .on_size_change((size, cx) => { if (Math.abs(size.width - this.width) > 1) { this.width = size.width; cx.notify(); } })
      .child(this.hero(t, { space, rows, loading, tips, headline, totalTok, totalUsd, totalEst, cachePct, ctxPct, cfg, needs, waiting, accounts }))
      .child(v_flex().id("metrics-list").flex_1().min_h(0).px(8).pb(8).gap(8).overflow_y_scrollbar()
        // A failed read: say so beside the data that is still shown, and retry on the next refresh (or now).
        .when(Boolean(this.error), (el) => el.child(h_flex().flex_none().id("metrics-error").items_center().gap(8).px(8).py(5)
          .border(2).border_color(t.blocked).bg(t.blocked + "26")
          .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_family(MONO).font_bold().text_color(t.blocked)
            .tooltip(this.error).child(`${this.data ? "STALE · " : ""}READ FAILED: ${this.error}`))
          .child(div().id("metrics-retry").flex_none().px(6).h(18).flex().items_center().cursor_pointer()
            .text_size(10.5).font_family(MONO).font_black().border(2).border_color(t.blocked).text_color(t.blocked)
            .on_click((_e, cx) => { cx.stop_propagation(); this.busy = false; this.refresh(cx); cx.notify(); })
            .child("RETRY"))))
        // First read pending: the shape of the cards, pulsing, instead of an empty list.
        .when(loading && rows.length === 0, (el) => el.children([0, 1, 2].map((i) =>
          div().id(`skel-${i}`).flex_none().h(86).border(2).border_color(t.border).bg(t.surface).loop("opacity", { from: 0.3, to: 0.8, period: 1200 }))))
        .when(!loading && rows.length === 0, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child(scope === "project" ? "No agents in this folder" : scope === "all" ? "No agents" : "No agents in this space")))
        .children(rows.map(row))
        // my-herdr: past conversations of the project, under the live cards
        .child(this.historySection(t)));
  }
}
