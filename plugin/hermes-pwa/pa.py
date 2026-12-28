"""The Hermes side of the PA page: a scheduled look through what the owner chose, which ends in suggestions they answer in the app.

The app keeps the choices and the answers, in its own database. This half hands them to the look, writes its suggestions down, and
refuses every tool in a look that does more than read (readonly.py). Nothing a suggestion names happens before its owner taps it in the app.
"""
from __future__ import annotations

import contextlib
import json
import os
import re
import secrets
import sqlite3
import time
from pathlib import Path

from .readonly import refuse

TOOLSET = "hermes-pwa-pa"
# How the app's job begins: PROMPT in server/pa.ts.
# What Hermes itself fetches and puts in when it stands in a message: @url:…, @file:…, @diff.
FETCHES = re.compile(r"(?<![\w/])@(?=(?:diff|staged)\b|(?:file|folder|git|url):)")
BEGINS = "This is the scheduled look of the PA (personal assistant) in the owner's Hermes"
DAY = 86_400_000
A_DAY, OPEN = 6, 8  # so it stays worth reading
RESTING = 14 * DAY  # how long something answered is left alone
MAX = {"about": 80, "title": 90, "noticed": 600, "why": 240, "plan": 240, "draft": 2700, "to": 160, "link": 600, "note": 240}
# The same names as WATCH in shared/pa.ts.
WATCH = {
    "email": "New email that waits for the owner's answer or decision",
    "calendar": "The calendar for the next seven days: clashes, things to prepare, invitations not answered",
    "tasks": "Tasks, reminders and promises with a date",
    "chats": "What the owner said they would do in their chats with you (session_search), and other messaging you can read",
    "code": "The owner's code projects: failed builds and deployments, pull requests and issues that wait for them",
    "web": "The websites listed below: is each one up, and did something on it change that matters",
}

TOOL = {
    "name": "hermes_pwa_pa",
    "description": (
        "The PA page of the owner's Hermes app. Only two things use it. The scheduled PA look: look, suggest, drop, cannot_see. "
        "And an order the owner approved there, which names its id: result, once, when it is finished or could not be done."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": ["look", "suggest", "drop", "cannot_see", "result"]},
            "about": {"type": "string", "description": "suggest: a short fixed name for the matter itself, the same every time it comes up, such as \"email: invoice 204 from the printer\"."},
            "source": {"type": "string", "enum": list(WATCH), "description": "suggest, cannot_see: where it comes from."},
            "title": {"type": "string", "description": "suggest: one line, at most 90 characters."},
            "noticed": {"type": "string", "description": "suggest: what you saw, with names, dates and numbers, at most 600 characters."},
            "why": {"type": "string", "description": "suggest: why it matters now, in one sentence."},
            "plan": {"type": "string", "description": "suggest: exactly what you will do if the owner says yes, in one or two sentences."},
            "changes": {"type": "boolean", "description": "suggest: false only when the plan just reads, compares or writes something for the owner to look at. True when it sends, books, edits or changes anything."},
            "draft": {"type": "string", "description": "suggest: the full words of a message to send, when the plan is to send one."},
            "to": {"type": "string", "description": "suggest: who the draft goes to and how, such as \"Aina (aina@example.com), by email\". Needed with a draft."},
            "link": {"type": "string", "description": "suggest: an https address where the owner can see it for themselves."},
            "id": {"type": "string", "description": "drop, result: the id of the suggestion."},
            "ok": {"type": "boolean", "description": "result: true when it is done."},
            "note": {"type": "string", "description": "result: how it ended, in one short line. drop, cannot_see: why, in plain words."},
        },
        "required": ["action"],
    },
}

# What a person cannot see and Hermes still reads. The same list as UNSEEN in server/sources/text.ts.
_UNSEEN = re.compile("[\x00-\x08\x0b-\x1f\x7f-\x9f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\ue000-\uf8ff\U000e0000-\U0010ffff]")


def now() -> int:
    return int(time.time() * 1000)


def said(args: dict, key: str, line: bool = True) -> str:
    v = args.get(key)
    t = _UNSEEN.sub("", v.replace("\r\n", "\n")) if isinstance(v, str) else ""
    return (re.sub(r"\s+", " ", t) if line else t).strip()


class PA:
    def __init__(self, data: Path):
        self.file = data / "app.db"
        self.config = data / "config.json"
        self.last: dict = {}  # the setup as last read, for the moment the database cannot be
        self.read = False
        self.seen: dict = {}  # which other scheduled jobs are the PA's

    def db(self):
        # mode=rw: never makes an empty database where the app is not installed.
        db = sqlite3.connect(f"{self.file.as_uri()}?mode=rw", uri=True, timeout=5)
        db.row_factory = sqlite3.Row
        return contextlib.closing(db)

    def setup(self) -> dict:
        try:
            with self.db() as db:
                row = db.execute("SELECT value FROM kv WHERE key='pa'").fetchone()
            self.last = json.loads(row[0]) if row else {}
            self.read = True
        except (sqlite3.Error, ValueError):
            pass
        return self.last if isinstance(self.last, dict) else {}

    def on(self) -> bool:
        return self.setup().get("on") is True

    def offered(self) -> bool:
        """While it is on, and as long as something they approved is still being done: its result has to get back."""
        if self.on():
            return True
        try:
            with self.db() as db:
                return db.execute("SELECT 1 FROM pa_items WHERE state IN ('sent','unknown') AND updated_at>? LIMIT 1", (now() - DAY,)).fetchone() is not None
        except sqlite3.Error:
            return False

    def mine(self, task_id) -> dict | None:
        """The setup, when this is the PA's own scheduled run. Its task is named `cron:<job>:<run>` by Hermes itself."""
        part = str(task_id or "").split(":")
        if len(part) < 3 or part[0] != "cron" or not part[1]:
            return None
        s = self.setup()
        # `jobs` also holds the ones it replaced, so a run that was going while they changed something is still held to reading.
        return s if part[1] in (s.get("jobs") or []) else None

    def held(self, task_id) -> dict | None:
        """The same for the lock, which also has to know a job the app has not heard of yet, or cannot read about."""
        s = self.mine(task_id)
        part = str(task_id or "").split(":")
        if s is not None or len(part) < 3 or part[0] != "cron" or not part[1]:
            return s
        if part[1] not in self.seen:
            try:
                home = Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")
                jobs = json.loads((home / "cron" / "jobs.json").read_text(encoding="utf-8"))["jobs"]
                one = next((j for j in jobs if j["id"] == part[1]), None)
            except (OSError, ValueError, KeyError, TypeError):
                return None if self.read else {}  # nothing can be read, so nothing says that it is another job
            if one is None:
                return None
            self.seen[part[1]] = str(one.get("prompt") or "").startswith(BEGINS)
        return self.setup() if self.seen[part[1]] else None

    # ---- the lock --------------------------------------------------------
    def guard(self, tool_name="", args=None, task_id="", **_):
        """Before every tool call. Only a PA look is held to reading; everything else Hermes does is left alone."""
        s = self.held(task_id)
        if s is None:
            return None
        try:
            if tool_name == TOOL["name"]:
                return None
            why = refuse(str(tool_name), args, s.get("sites") or [], "chats" in (s.get("watch") or []))
        except Exception as e:  # noqa: BLE001 - Hermes lets a call through when a check breaks. This one must not.
            why = f"it could not be checked ({type(e).__name__})"
        if why is None:
            return None
        return {"action": "block", "message": f"Not in a PA look: {why}. A look only reads. Go on without it. If the owner should have this done, make it a suggestion. If you cannot read a source without it, use cannot_see."}

    # ---- the tool --------------------------------------------------------
    def handle(self, args=None, task_id="", **_) -> str:
        args = args if isinstance(args, dict) else {}
        action = args.get("action")
        try:
            s = self.mine(task_id)
            if action == "result":
                # A look has read what strangers wrote. It must not be able to say that something was done.
                return "Not in a look. Only the chat that carries out an approved suggestion reports how it went." if self.held(task_id) is not None else self.result(args)
            if s is None:
                return "Only the scheduled PA look can use this. To have something done, the owner taps it on the PA page of their app."
            if s.get("on") is not True:
                return "The owner turned the PA off. Stop here."
            if action == "look":
                return self.look(s)
            if action == "suggest":
                return self.suggest(s, args)
            if action == "drop":
                return self.drop(args)
            if action == "cannot_see":
                return self.cannot_see(args)
            return "Unknown action."
        except sqlite3.Error as e:
            return f"The app's database could not be used ({type(e).__name__}). Stop here; the next look tries again."

    def look(self, s: dict) -> str:
        t = now()
        with self.db() as db, db:
            was = db.execute("SELECT value FROM kv WHERE key='pa.look'").fetchone()
            db.execute("INSERT INTO kv(key,value) VALUES('pa.look',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (json.dumps({"at": t}),))
            rows = [dict(r) for r in db.execute("SELECT * FROM pa_items ORDER BY updated_at DESC LIMIT 400")]
        try:
            language = str(json.loads(self.config.read_text(encoding="utf-8")).get("language") or "")
        except (OSError, ValueError, AttributeError):
            language = ""
        short = lambda r, *more: {k: r[k] for k in ("id", "about", "title", *more) if r[k]}  # noqa: E731
        # What they typed along with a yes shows what a suggestion lacked. An app from before 0.6.0 has no such column.
        added = lambda r: {"owner_added": r["note"][:200]} if r.get("note") else {}  # noqa: E731
        return json.dumps({
            "now": time.strftime("%A %Y-%m-%d %H:%M %z"),
            "last_look": time.strftime("%Y-%m-%d %H:%M", time.localtime(json.loads(was[0])["at"] / 1000)) if was else None,
            "look_at": {k: WATCH[k] for k in s.get("watch") or [] if k in WATCH},
            "websites": s.get("sites") or [],
            "in_the_owners_words": s.get("more") or "",
            "write_in": language or "the language the owner uses with you",
            "waiting_for_an_answer": [short(r, "plan") for r in rows if r["state"] == "open"],
            "being_done": [{**{k: r[k] for k in ("about", "title")}, **added(r)} for r in rows if r["state"] in ("sent", "unknown")],
            "lately_answered": [{**short(r), "answer": r["reason"] or ("put away" if r["state"] == "no" else "yes"), **added(r)} for r in rows if r["state"] in ("done", "failed", "no") and r["reason"] != "never"][:40],
            "never_again": [short(r) for r in rows if r["reason"] == "never"],
            "room_for": self.room(rows, t),
        }, ensure_ascii=False)

    @staticmethod
    def room(rows, t: int) -> int:
        return max(0, min(A_DAY - sum(r["created_at"] > t - DAY for r in rows), OPEN - sum(r["state"] == "open" for r in rows)))

    def suggest(self, s: dict, args: dict) -> str:
        v = {k: said(args, k, k != "draft") for k in ("about", "title", "noticed", "why", "plan", "draft", "to", "link")}
        source = args.get("source")
        lacks = [k for k in ("about", "title", "noticed", "plan") if not v[k]]
        if lacks:
            return f"Not saved. Missing: {', '.join(lacks)}."
        if source not in (s.get("watch") or []) and not (s.get("more") and source in WATCH):
            return "Not saved. The owner did not choose that source."
        long = [f"{k} (at most {MAX[k]} characters)" for k in v if len(v[k]) > MAX[k]]
        if long:
            return f"Not saved. Too long: {', '.join(long)}. Say it shorter; nothing is cut for you."
        if re.search(r"[<>`\[\]]", v["title"]):
            return "Not saved. Write the title in plain words, without < > [ ] or `."
        if bool(v["draft"]) != bool(v["to"]):
            return "Not saved. A draft and the person it goes to belong together."
        if FETCHES.search(v["draft"]) or FETCHES.search(v["to"]):
            return "Not saved. Write the draft without @url:, @file: and the like: Hermes would fetch what follows by itself."
        if v["link"] and not re.fullmatch(r"https://[\w.-]+(:\d+)?(/[^\s<>\"'\\()\[\]]*)?", v["link"], re.A):
            v["link"] = ""
        changes = 0 if args.get("changes") is False and not v["draft"] else 1
        about, t = v["about"].casefold(), now()
        with self.db() as db, db:
            db.execute("BEGIN IMMEDIATE")
            rows = [dict(r) for r in db.execute("SELECT * FROM pa_items ORDER BY updated_at DESC")]
            same = [r for r in rows if r["about"] == about]
            if any(r["reason"] == "never" for r in same):
                return "Not saved. The owner never wants to hear about this again."
            for r in same:
                if r["state"] == "open":
                    if r["mine"] is not None:
                        return "Not changed. The owner already put this one in their own words."
                    db.execute(
                        "UPDATE pa_items SET source=?,title=?,noticed=?,why=?,plan=?,changes=?,draft=?,send_to=?,link=?,updated_at=? WHERE id=? AND state='open' AND mine IS NULL",
                        (source, v["title"], v["noticed"], v["why"], v["plan"], changes, v["draft"], v["to"], v["link"], t, r["id"]),
                    )
                    return f"Updated {r['id']}. It was still waiting for an answer."
                if r["state"] in ("sent", "unknown"):
                    return "Not saved. This one is being done right now."
                if r["state"] in ("done", "failed", "no") and (r["answered_at"] or 0) > t - RESTING:
                    return "Not saved. The owner answered this lately. Only something really new is worth a new suggestion, under its own name in `about`."
            if self.room(rows, t) < 1:
                return "Not saved. That is enough for today. Stop here."
            one = secrets.token_hex(6)
            db.execute(
                "INSERT INTO pa_items(id,about,source,title,noticed,why,plan,changes,draft,send_to,link,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'open',?,?)",
                (one, about, source, v["title"], v["noticed"], v["why"], v["plan"], changes, v["draft"], v["to"], v["link"], t, t),
            )
        return f"Saved as {one}. The owner sees it in the app. Do nothing about it yourself."

    def drop(self, args: dict) -> str:
        with self.db() as db, db:
            hit = db.execute("UPDATE pa_items SET state='gone',result=?,updated_at=? WHERE id=? AND state='open' AND mine IS NULL", (said(args, "note")[: MAX["note"]], now(), said(args, "id"))).rowcount
        return "Taken away." if hit else "Nothing changed: there is no such suggestion waiting for an answer."

    def cannot_see(self, args: dict) -> str:
        source = args.get("source")
        if source not in WATCH:
            return "Say which source it is."
        with self.db() as db, db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT value FROM kv WHERE key='pa.blind'").fetchone()
            blind = json.loads(row[0]) if row else {}
            blind[source] = {"why": said(args, "note")[: MAX["note"]], "at": now()}
            db.execute("INSERT INTO kv(key,value) VALUES('pa.blind',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (json.dumps(blind, ensure_ascii=False),))
        return "Noted. The owner sees this in the app."

    def result(self, args: dict) -> str:
        ok = args.get("ok") is True
        with self.db() as db, db:
            hit = db.execute(
                "UPDATE pa_items SET state=?,result=?,updated_at=? WHERE id=? AND state IN ('sent','unknown')",
                ("done" if ok else "failed", said(args, "note")[: MAX["note"]], now(), said(args, "id")),
            ).rowcount
        return "Noted on the PA page." if hit else "Nothing changed: no approved suggestion with that id is being done."


def register(ctx, data: Path) -> None:
    pa = PA(data)

    def tool(args=None, task_id="", **_):
        return pa.handle(args, task_id)

    # Without default_platforms: a scheduled run has to have it too. It is only offered at all while the PA is on.
    ctx.register_tool(name=TOOL["name"], toolset=TOOLSET, schema=TOOL, handler=tool, check_fn=pa.offered, description=TOOL["description"])
    ctx.register_hook("pre_tool_call", pa.guard)
