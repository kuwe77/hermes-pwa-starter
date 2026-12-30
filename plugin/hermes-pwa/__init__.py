"""The Hermes side of the Hermes PWA.

It sends its owner the app's address, and a sign-in code when they need one, in their direct Telegram chat only: when they
ask in their own words (a tool the assistant calls), or with /pwa and /pwa code, which work without the AI.
It also tells the assistant what the app can draw (tables, Mermaid diagrams, small charts), and answers a health check.
While its owner has the PA page on, it is the half of it that lives in Hermes (pa.py): it takes the suggestions, and keeps a PA look to reading.
It also notes what the topics of the app's own Telegram group are called, because Hermes itself keeps only their numbers.
It changes nothing in Hermes. It writes only in the app's own data folder: a code's fingerprint, the PA's suggestions, and those names.
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import os
import secrets
import socket
import sqlite3
import time
from pathlib import Path
from types import SimpleNamespace

from . import pa as assistant

NAME = "hermes-pwa"
VERSION = "1.4.0"

# One constant string: Hermes stores it with the message, so an unchanged line never breaks the prompt cache.
RENDER_NOTE = (
    "[The owner may read this in the Hermes app, which renders markdown tables, ```mermaid diagrams and ```chart JSON blocks "
    '{"type":"bar"|"line"|"donut","title":"","labels":[],"series":[{"name":"","values":[]}],"unit":""}. '
    "Telegram shows mermaid and chart blocks as plain code, so use them only when a picture says it better.]"
)
NOTE_PLATFORMS = frozenset({"telegram", "desktop", "gui", "tui", "local"})

# The same alphabet, length and lifetime as newPairingCode in server/auth.ts. A test there signs in with a code made here.
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
MINUTES = 10


def new_code(data: Path) -> str:
    """A code that works once. Any earlier unused one stops working. Only its fingerprint is stored."""
    code = "".join(secrets.choice(ALPHABET) for _ in range(8))
    # mode=rw: never makes an empty database where the app is not installed.
    with contextlib.closing(sqlite3.connect(f"{(data / 'app.db').as_uri()}?mode=rw", uri=True, timeout=5)) as db, db:
        db.execute("DELETE FROM pairing WHERE used_at IS NULL")
        db.execute(
            "INSERT INTO pairing(code_hash,expires_at) VALUES(?,?)",
            (hashlib.sha256(code.encode()).hexdigest(), int(time.time() * 1000) + MINUTES * 60_000),
        )
    return f"{code[:4]}-{code[4:]}"


def running(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=2):
            return True
    except OSError:
        return False


TOOL = {
    "name": "hermes_pwa_sign_in",
    "description": (
        "Get the address of the owner's Hermes app (the Hermes PWA) and how to sign in to it. Call it whenever the person asks, "
        "in any words or language, for the app's code, link or address, or wants to sign in on a phone or computer. "
        "Send them the whole answer as it is, in this chat only."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "code": {
                "type": "boolean",
                "description": "True when they ask for a code, or say the app wants one. Otherwise leave it out: with the same Tailscale account no code is needed.",
            }
        },
    },
}


def asker(ctx):
    """Who is talking in the turn that called the tool, from what Hermes itself knows, never from what the AI says.
    The actor is empty when somebody else's message joined the turn. None when no person's own message started it: a scheduled job, a helper agent, a background result."""
    try:
        from gateway.session_context import bound_session_env as bound

        if ctx.in_delegated_child(include_subprocesses=True) or ctx.fork_origin() or ctx.turn_origin() or bound("HERMES_CRON_SESSION"):
            return None
        return SimpleNamespace(
            platform=bound("HERMES_SESSION_PLATFORM"), chat_type=bound("HERMES_SESSION_CHAT_TYPE"), user_id=bound("HERMES_SESSION_ACTOR_ID")
        )
    except (ImportError, AttributeError, TypeError):  # an older Hermes cannot say; /pwa still works there
        return None


def account(data: Path) -> str:
    """The Tailscale account that signs in without a code, as the installer wrote it down."""
    try:
        return str(json.loads((data / "installed.json").read_text(encoding="utf-8")).get("login") or "")
    except (OSError, ValueError, AttributeError):
        return ""


def steps(act: str) -> str:
    return (
        "On a phone, copy the address and paste it in Safari or Chrome. A tap here may open it inside Telegram.\n"
        "- iPhone or iPad: open the address in Safari, tap Share, then Add to Home Screen. "
        f"Open Hermes from there and {act}.\n"
        f"- Android: open the address in Chrome and {act}. Then open Chrome's menu and tap Add to Home screen or Install.\n"
        f"- A computer: open the address in the browser and {act}."
    )


def sign_in(source, data: Path, owner: str, want_code: bool = False) -> str:
    """The answer to the owner. Whoever has a code can talk to this Hermes, so anyone but the owner gets none."""
    platform = getattr(source, "platform", "")
    if str(getattr(platform, "value", platform)) != "telegram" or getattr(source, "chat_type", "") != "dm":
        return "I only send the app's address and a sign-in code in your direct Telegram chat with me. Send /pwa there."
    try:
        config = json.loads((data / "config.json").read_text(encoding="utf-8"))
        origin = str(config.get("origin") or "").rstrip("/")
        port = int(config.get("port") or 9140)
        login = account(data) if config.get("tailscaleSignIn", True) is True else ""
        owner = owner or str((config.get("telegram") or {}).get("userId") or "")
    except FileNotFoundError:
        return "The Hermes PWA is not set up on this computer yet."
    except (ValueError, TypeError, AttributeError, OSError):
        return "The app's settings could not be read. Check config.json in its data folder."
    sender = str(getattr(source, "user_id", "") or "")
    if not owner:
        return ("I do not know yet that this app is yours. If it is, send me this:\n\n"
                f'My Telegram id is {sender}. Put it in "userId" under "telegram" in the config.json of the Hermes PWA, then run npm run app:install in its folder.\n\n'
                "When that is done, send /pwa again.")
    if sender != owner:
        return "Only the owner of this app can get its address or a sign-in code."
    if not origin:
        return "The app has no address yet. Turn Tailscale on and finish the install first."
    if not running(port):
        return "The app is installed but not running. Ask me to check it: its log is logs/app.log in the app's data folder."
    if login and not want_code:
        return (
            f"The app: {origin}\n\n"
            f"First put Tailscale on that device (https://tailscale.com/download), sign in as {login}, and leave it on.\n"
            f"{steps('tap Sign in with Tailscale')}\n\n"
            "You need no code. If the app asks for one anyway, that device is on another Tailscale account. Send me /pwa code to use a code instead."
        )
    try:
        code = new_code(data)
    except sqlite3.Error:
        return "The code could not be made. Ask me to run `npm run pair` in the app's folder instead."
    return (
        f"Your sign-in code: `{code}`\n"
        f"It works once, for {MINUTES} minutes.\n\n"
        f"The app: {origin}\n\n"
        f"Turn on Tailscale on that device first.\n{steps('type the code')}"
    )


def topic_name(message) -> str:
    """The name of the topic a Telegram message was written in. Telegram hangs the note "topic created" on every message there that answers no other."""
    for m in (message, getattr(message, "reply_to_message", None)):
        for note in ("forum_topic_edited", "forum_topic_created"):
            name = getattr(getattr(m, note, None), "name", None)
            if isinstance(name, str) and name.strip():
                return name.strip()[:128]
    return ""


def note_topics(data: Path):
    """Keeps topic-names.json in the app's data folder: {group: {topic number: name}}, for the app's own group only."""
    known: dict = {}

    def noted(event=None, **_):
        # Nothing here may ever hold a message up, or decide about it: it only looks.
        with contextlib.suppress(Exception):
            source = event.source
            platform = getattr(source, "platform", "")
            chat, thread = str(getattr(source, "chat_id", "") or ""), str(getattr(source, "thread_id", "") or "")
            if not thread or str(getattr(platform, "value", platform)) != "telegram":
                return None
            name = topic_name(getattr(event, "raw_message", None))
            if not name or known.get((chat, thread)) == name:
                return None
            config = json.loads((data / "config.json").read_text(encoding="utf-8"))
            if chat != str((config.get("telegram") or {}).get("groupId") or ""):
                return None
            file = data / "topic-names.json"
            names = json.loads(file.read_text(encoding="utf-8")) if file.is_file() else {}
            if (names.get(chat) or {}).get(thread) != name:
                half = data / f"topic-names.{os.getpid()}.tmp"
                half.write_text(json.dumps({chat: {**(names.get(chat) or {}), thread: name}}, ensure_ascii=False), encoding="utf-8")
                os.replace(half, file)
            known[(chat, thread)] = name
        return None

    return noted


def register(ctx):
    owner = str(ctx.get_config("owner_id", default="") or "")
    note = Path(__file__).with_name("data_dir.txt")  # Written by `npm run plugin` when the app keeps its data somewhere else.
    beside = note.read_text(encoding="utf-8").strip() if note.is_file() else ""
    data = Path(ctx.get_config("data_dir", default="") or beside or os.environ.get("HERMES_PWA_DATA") or Path.home() / ".hermes-pwa").expanduser()

    def pwa(args="", source=None, **_):
        return sign_in(source, data, owner, str(args or "").strip().lower() in ("code", "kod"))

    def tool(args=None, **_):
        source = asker(ctx)
        if source is None:
            return "Nothing sent: I cannot tell who is asking here. Tell the owner to send /pwa in their direct Telegram chat."
        return sign_in(source, data, owner, isinstance(args, dict) and args.get("code") is True)

    def render_note(platform=None, sender_id=None, **_):
        platform = str(platform or "")
        if platform not in NOTE_PLATFORMS:
            return None
        # In a Telegram group only the owner reads along in the app, so nobody else's messages get the note.
        if platform == "telegram" and owner and str(sender_id or owner) != owner:
            return None
        return {"context": RENDER_NOTE}

    def health(_params=None, **_):
        return {"version": VERSION}

    about = "Sign in to the Hermes app on a phone or computer"
    try:
        # Answered at once, also while Hermes is busy. Otherwise the word would go to the AI in the middle of its work.
        ctx.register_command("pwa", pwa, description=about, busy_policy="dispatch")
    except TypeError:  # an older Hermes does not know that setting
        ctx.register_command("pwa", pwa, description=about)
    kit = {"name": TOOL["name"], "toolset": NAME, "schema": TOOL, "handler": tool, "description": TOOL["description"]}
    try:
        ctx.register_tool(**kit, default_platforms=("telegram",))
    except TypeError:  # as above
        ctx.register_tool(**kit)
    ctx.register_rpc("health", health)
    assistant.register(ctx, data)
    ctx.register_hook("pre_gateway_dispatch", note_topics(data))
    if ctx.get_config("render_note", default=True) is not False:
        ctx.register_hook("pre_llm_call", render_note)
