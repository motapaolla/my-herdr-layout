#!/usr/bin/env python3
"""Every Claude Code and Codex conversation of one project, for the HISTORY section of the Metrics tab (my-herdr).

Usage: history.py <claude home> <project root>
Codex's home is read beside Claude's (~/.codex next to ~/.claude).

Prints {"now": ms, "sessions": [...]}, one entry per conversation whose folder is the project root or inside it,
live ones included (the mod leaves out the ones it already shows as cards). Each entry has agent, session, cwd,
title, started, mtime, in, out, cache_read, cache_write, by_model, turns, model; Codex entries also have
codex_archived (archived with `codex archive`, its rollouts moved to ~/.codex/archived_sessions).

Read-only on the agents' files. Token totals are read incrementally and kept in ~/.cache/herdr-metrics-history.json
(HERDR_METRICS_HISTORY_CACHE: another file, for tests), apart from collect.py's cache.
"""
import glob, json, os, re, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # providers/ next to this file, also under python -I
from providers.claude import scan, zero
from providers.codex import codex_titles, codex_zero, scan_codex
from providers.common import epoch_ms

CACHE = os.environ.get("HERDR_METRICS_HISTORY_CACHE") or os.path.join(os.path.expanduser("~"), ".cache", "herdr-metrics-history.json")
CACHE_V = 1


def inside(cwd, root):
    cwd, root = (cwd or "").rstrip("/"), root.rstrip("/")
    return cwd == root or cwd.startswith(root + "/")


def encode(path):
    # Claude Code names a project folder after the cwd with every character but letters, digits and - replaced by -.
    return re.sub(r"[^A-Za-z0-9-]", "-", path)


def load_cache():
    try:
        with open(CACHE) as f:
            c = json.load(f)
        return c if isinstance(c, dict) and c.get("v") == CACHE_V else {"v": CACHE_V}
    except Exception:
        return {"v": CACHE_V}


def save_cache(c):
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    tmp = CACHE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(c, f)
    os.replace(tmp, CACHE)


def first_fields(path):
    """(cwd, started ms) of a Claude transcript, from its first lines."""
    cwd = started = None
    with open(path, "rb") as f:
        for _ in range(50):
            line = f.readline()
            if not line:
                break
            if b'"cwd"' not in line and b'"timestamp"' not in line:
                continue
            try:
                d = json.loads(line)
            except Exception:
                continue
            cwd = cwd or d.get("cwd")
            if not started and d.get("timestamp"):
                started = epoch_ms(d["timestamp"])
            if cwd and started:
                break
    return cwd, started


def claude_sessions(home, root, cache):
    out = []
    base = os.path.join(home, "projects")
    # The project's own folder and its subfolders' (prefix match; the cwd check drops look-alike siblings).
    files = [p for d in glob.glob(os.path.join(base, glob.escape(encode(root.rstrip("/"))) + "*")) for p in glob.glob(os.path.join(d, "*.jsonl"))]
    for p in files:
        key = "claude:" + p
        try:
            size, mtime = os.path.getsize(p), int(os.path.getmtime(p) * 1000)
            e = cache.get(key)
            if not e:
                cwd, started = first_fields(p)
                e = cache[key] = {"cwd": cwd, "started": started, "size": -1, "st": zero()}
            if not inside(e["cwd"], root):
                continue
            if e["size"] != size:
                scan(p, e["st"])
                e["size"] = size
        except Exception as ex:
            print(f"scan {p}: {ex}", file=sys.stderr)
            continue
        st = e["st"]
        if not st["turns"]:
            continue  # opened and left without a single answer
        out.append({"agent": "claude", "session": os.path.basename(p)[:-6], "cwd": e["cwd"], "title": st.get("custom") or st.get("title"),
                    "started": e["started"], "mtime": mtime, "in": st["in"], "out": st["out"], "cache_read": st["cr"],
                    "cache_write": st["cw"], "by_model": st["cost_by_model"], "turns": st["turns"], "model": st["model"]})
    return out


def thread_of(path):
    """The thread id in a rollout's name: rollout-<YYYY-MM-DDTHH-MM-SS>-<thread>[_<sub-agent>].jsonl."""
    name = os.path.basename(path)[len("rollout-"):-len(".jsonl")]
    return name[20:].split("_")[0]


def codex_sessions(home, root, cache):
    threads, titles = {}, None
    files = glob.glob(os.path.join(home, "sessions", "*", "*", "*", "rollout-*.jsonl")) + glob.glob(os.path.join(home, "archived_sessions", "rollout-*.jsonl"))
    for p in files:
        key = "codex:" + p
        try:
            size, mtime = os.path.getsize(p), int(os.path.getmtime(p) * 1000)
            e = cache.get(key)
            if not e:
                with open(p, "rb") as f:
                    meta = json.loads(f.readline())
                e = cache[key] = {"cwd": (meta.get("payload") or {}).get("cwd"), "size": -1, "st": None}
            if not inside(e["cwd"], root):
                continue
            if e["size"] != size:
                e["st"] = e["st"] or codex_zero()
                scan_codex(p, e["st"], None)
                e["size"] = size
        except Exception as ex:
            print(f"scan {p}: {ex}", file=sys.stderr)
            continue
        st, tid = e["st"], thread_of(p)
        # A thread's sub-agents write their own rollouts under the thread's id: their usage adds to the thread.
        t = threads.setdefault(tid, {"agent": "codex", "session": tid, "cwd": e["cwd"], "title": None, "started": None, "mtime": 0,
                                     "in": 0, "out": 0, "cache_read": 0, "cache_write": 0, "by_model": {}, "turns": 0, "model": None,
                                     "codex_archived": False})
        sub = "_" in os.path.basename(p)
        if not sub:
            t["started"], t["model"], t["cwd"] = st["started"], st["model"], st["cwd"] or e["cwd"]
            t["codex_archived"] = os.path.basename(os.path.dirname(p)) == "archived_sessions"
        t["mtime"] = max(t["mtime"], mtime)
        tot, model = st["tot"], st["model"] or "codex"
        t["in"] += tot[0]; t["out"] += tot[1]; t["cache_read"] += tot[2]; t["cache_write"] += tot[3]
        row = t["by_model"].setdefault(model, [0, 0, 0, 0])
        for i in range(4):
            row[i] += tot[i]
        t["turns"] += st["turns"]
    out = [t for t in threads.values() if t["turns"]]
    if out:
        titles = codex_titles(home)
        for t in out:
            t["title"] = titles.get(t["session"])
    return out


def main(argv):
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    home, root = argv[0], argv[1].rstrip("/")
    cache = load_cache()
    out = []
    try:
        out += claude_sessions(home, root, cache)
    except Exception as e:
        print(f"claude: {e}", file=sys.stderr)
    codex_home = os.path.join(os.path.dirname(home.rstrip("/")), ".codex")
    if os.path.isdir(os.path.join(codex_home, "sessions")):
        try:
            out += codex_sessions(codex_home, root, cache)
        except Exception as e:
            print(f"codex: {e}", file=sys.stderr)
    # forget files that are gone (every project's entries are kept: switching projects is cheap)
    for k in [k for k in cache if k != "v"]:
        if not os.path.exists(k.split(":", 1)[1]):
            del cache[k]
    save_cache(cache)
    out.sort(key=lambda s: s["mtime"] or 0, reverse=True)
    print(json.dumps({"now": int(time.time() * 1000), "sessions": out}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
