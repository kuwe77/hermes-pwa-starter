"""The Hermes side of the Hermes PWA.

It tells the assistant what the app can draw (tables, Mermaid diagrams, small charts), and answers a health check.
It reads no messages, sends nothing and changes nothing.
"""
from __future__ import annotations

NAME = "hermes-pwa"
VERSION = "1.0.0"

# One constant string: Hermes stores it with the message, so an unchanged line never breaks the prompt cache.
RENDER_NOTE = (
    "[The owner may read this in the Hermes app, which renders markdown tables, ```mermaid diagrams and ```chart JSON blocks "
    '{"type":"bar"|"line"|"donut","title":"","labels":[],"series":[{"name":"","values":[]}],"unit":""}. '
    "Telegram shows mermaid and chart blocks as plain code, so use them only when a picture says it better.]"
)
NOTE_PLATFORMS = frozenset({"telegram", "desktop", "gui", "tui", "local"})


def register(ctx):
    owner = str(ctx.get_config("owner_id", default="") or "")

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

    ctx.register_rpc("health", health)
    if ctx.get_config("render_note", default=True) is not False:
        ctx.register_hook("pre_llm_call", render_note)
