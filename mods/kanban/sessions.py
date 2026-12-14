#!/usr/bin/env python3
"""Claude Code and Codex conversations of one repository, for the kanban Herdr mod. Read-only.

Usage: sessions.py <claude home> [--recent <repo root>]
Codex's home is read beside Claude's (~/.codex next to ~/.claude).

Prints {"live": [...], "codex": [...], "recent": [...]}, each entry {agent, session, cwd, title, mtime}:
  live    every Claude conversation running now, in any folder (~/.claude/sessions/<pid>.json with a live
          pid), with "status"; the mod also uses them to learn which folder a focused agent works in
  codex   Codex conversations changed in the last CODEX_DAYS days, in any folder. Codex leaves no sign of
          which are open in a terminal, so the mod counts one open when a Herdr Codex agent matches it
  recent  with --recent: the newest conversations of that repo, both agents (~/.claude/projects/*/*.jsonl,
          ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl), those whose folder is the repo root or inside it
"""
import glob, json, os, re, sys, time

RECENT = 30          # closed conversations listed at most
TAIL = 512 * 1024    # bytes read from a transcript's end to find its title
CODEX_DAYS = 7       # how far back Codex conversations count as possibly open
CODEX_SCAN = 400     # newest Codex rollouts looked at for --recent


def inside(cwd, root):
    cwd, root = (cwd or "").rstrip("/"), root.rstrip("/")
    return cwd == root or cwd.startswith(root + "/")


def encode(path):
    # Claude Code names a project folder after the cwd with every character but letters, digits and - replaced
    # by - ("/Users/me/@x/repo" -> "-Users-me--x-repo").
    return re.sub(r"[^A-Za-z0-9-]", "-", path)


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except PermissionError:
        return True
    except Exception:
        return False


def live_sessions(home):
    out = []
    for p in glob.glob(os.path.join(home, "sessions", "*.json")):
        try:
            with open(p) as f:
                s = json.load(f)
        except Exception:
            continue
        pid, sid, cwd = s.get("pid"), s.get("sessionId"), s.get("cwd")
        if not (pid and sid and cwd and alive(pid)):
            continue
        out.append({"agent": "claude", "session": sid, "cwd": cwd, "title": s.get("name") or "", "status": s.get("status"),
                    "mtime": s.get("updatedAt") or s.get("startedAt")})
    return out


def title_of(lines):
    """Last /rename (customTitle) wins over Claude's own title (aiTitle); None when neither is there."""
    custom = ai = None
    for line in lines:
        if b'"customTitle"' not in line and b'"aiTitle"' not in line:
            continue
        try:
            d = json.loads(line)
        except Exception:
            continue
        if d.get("type") == "custom-title" and d.get("customTitle"):
            custom = d["customTitle"]
        elif d.get("type") == "ai-title" and d.get("aiTitle"):
            ai = d["aiTitle"]
    return custom or ai


def read_transcript(path):
    """(cwd, title) of a transcript: cwd from its first lines, title from its end (whole file if not there)."""
    cwd = None
    with open(path, "rb") as f:
        for _ in range(50):
            line = f.readline()
            if not line:
                break
            if b'"cwd"' in line:
                try:
                    cwd = json.loads(line).get("cwd")
                except Exception:
                    pass
                if cwd:
                    break
        size = os.fstat(f.fileno()).st_size
        f.seek(max(0, size - TAIL))
        title = title_of(f.read().splitlines())
        if title is None and size > TAIL:
            f.seek(0)
            title = title_of(f)
    return cwd, title


def recent_sessions(home, root, skip):
    base = os.path.join(home, "projects")
    enc = encode(root.rstrip("/"))
    # The repo's own folder and its subfolders' (prefix match; the cwd check below drops look-alike siblings).
    files = [p for d in glob.glob(os.path.join(base, glob.escape(enc) + "*")) for p in glob.glob(os.path.join(d, "*.jsonl"))]
    files = [p for p in files if os.path.basename(p)[:-6] not in skip]
    files.sort(key=os.path.getmtime, reverse=True)
    out = []
    for p in files:
        if len(out) >= RECENT:
            break
        try:
            cwd, title = read_transcript(p)
        except Exception:
            continue
        if not inside(cwd, root):
            continue
        out.append({"agent": "claude", "session": os.path.basename(p)[:-6], "cwd": cwd, "title": title or "",
                    "mtime": int(os.path.getmtime(p) * 1000)})
    return out


def codex_titles(home):
    """Thread id -> name, from session_index.jsonl (one line per rename; the last one wins)."""
    out = {}
    try:
        with open(os.path.join(home, "session_index.jsonl"), encoding="utf-8") as f:
            for line in f:
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                if d.get("id") and d.get("thread_name"):
                    out[d["id"]] = d["thread_name"]
    except OSError:
        pass
    return out


def codex_meta(path):
    """(id, cwd) of a rollout, from its first line (session_meta)."""
    with open(path, "rb") as f:
        d = json.loads(f.readline())
    p = d.get("payload") or {}
    if d.get("type") != "session_meta" or not isinstance(p, dict):
        return None, None
    return p.get("id") or p.get("session_id"), p.get("cwd")


def codex_sessions(home, keep, limit, newer_than=0):
    """Newest-first Codex conversations whose cwd passes keep(cwd), at most limit, changed after newer_than (s)."""
    files = []
    for p in glob.glob(os.path.join(home, "sessions", "*", "*", "*", "rollout-*.jsonl")):
        try:
            m = os.path.getmtime(p)
        except OSError:
            continue
        if m > newer_than:
            files.append((m, p))
    files.sort(reverse=True)
    # A thread's sub-agents write their own rollouts (rollout-<time>-<thread>_<sub>.jsonl) under the
    # thread's id: newest first, so the first one seen carries the thread's latest activity.
    titles, out, seen = None, [], set()
    for m, p in files[:CODEX_SCAN]:
        if len(out) >= limit:
            break
        try:
            sid, cwd = codex_meta(p)
        except Exception:
            continue
        if not (sid and cwd and keep(cwd)) or sid in seen:
            continue
        seen.add(sid)
        if titles is None:
            titles = codex_titles(home)
        out.append({"agent": "codex", "session": sid, "cwd": cwd, "title": titles.get(sid, ""), "mtime": int(m * 1000)})
    return out


def main(argv):
    if not argv or (argv[1:2] == ["--recent"] and len(argv) < 3):
        print(__doc__, file=sys.stderr)
        return 2
    home = argv[0]
    codex_home = os.path.join(os.path.dirname(home.rstrip("/")), ".codex")
    live = live_sessions(home)
    codex = codex_sessions(codex_home, lambda cwd: True, 10 ** 6, time.time() - CODEX_DAYS * 86400)
    recent = []
    if argv[1:2] == ["--recent"]:
        root = argv[2]
        recent = recent_sessions(home, root, {s["session"] for s in live})
        recent += codex_sessions(codex_home, lambda cwd: inside(cwd, root), RECENT)
        recent.sort(key=lambda s: s["mtime"], reverse=True)
        recent = recent[:RECENT]
    print(json.dumps({"live": live, "codex": codex, "recent": recent}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
