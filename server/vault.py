"""The app's door to Hermes' own encrypted vault. One request on stdin, one answer on stdout.

Uses Hermes' store, so the key, the encryption and the lock between programs are all its own. Answers hold
names, sites and usernames. A password or code key is taken in, never given back, printed or logged.
"""
import json
import os
import re
import sys

sys.path.insert(0, sys.argv[1])
if os.path.isfile(os.path.join(sys.argv[1], "hermes_bootstrap.py")):
    import hermes_bootstrap  # noqa: F401  Hermes finds its own packages through this


class Bad(Exception):
    """Our own words, safe to show."""


def text(d, key, limit, name, trim=True):
    v = d.get(key)
    if v is None:
        return None
    if not isinstance(v, str) or len(v) > limit:
        raise Bad(f"That {name} is too long")
    if trim:
        v = v.strip()
        if any(ord(c) < 32 for c in v):
            raise Bad(f"The {name} has a character that cannot be saved")
    return v


def site(v):
    from urllib.parse import urlsplit

    if re.fullmatch(r"macos://[a-z0-9-]{1,63}/?", v):
        return v
    if "://" not in v:
        v = f"https://{v}"
    try:
        u = urlsplit(v)
        host, _ = u.hostname or "", u.port
    except ValueError:
        host = ""
    local = host in ("localhost", "127.0.0.1", "::1")
    if not host or not (local or "." in host) or re.search(r"[\s\\]", v) or u.username is not None or u.password is not None:
        raise Bad("Type the address of the sign-in page, like accounts.google.com")
    if u.scheme != "https" and not (local and u.scheme == "http"):
        raise Bad("The sign-in page has to start with https")
    return f"{u.scheme}://{u.netloc}"


def kind_of(v):
    return "email" if re.fullmatch(r"[^\s@]+@[^\s@]+", v) else "phone" if re.fullmatch(r"\+?\d[\d\s()-]{6,}", v) else "username"


def shown(m, more=""):
    return {"id": m.id, "kind": m.kind, "label": m.label, "site": m.origin, "username": m.identifier, "code": m.has_otp, "at": m.created_at, "more": more}


def brand(n):
    return "Visa" if n[:1] == "4" else "Mastercard" if re.match(r"5[1-5]|2[2-7]", n) else "American Express" if re.match(r"3[47]", n) else "Card"


def every(store):
    out = []
    for m, secret in store.snapshot().values():
        more = ""
        if m.kind == "payment":
            n = str(secret.get("card_number") or "")
            more = f"{brand(n)} ending {n[-4:]}, expires {secret.get('exp_month', '')}/{str(secret.get('exp_year', ''))[-2:]}"
        elif m.kind == "address":
            more = str(secret.get("city") or "")
        out.append(shown(m, more))
    return {"items": out}


def fields(d, new):
    from agent.vault_store import VaultError, normalize_otp_secret, totp_now

    label, where, who = text(d, "label", 120, "name"), text(d, "site", 2048, "address"), text(d, "username", 320, "username")
    password, code = text(d, "password", 4096, "password", trim=False), text(d, "code", 2048, "code key")
    if new and not (label and where and who and password):
        raise Bad("Fill in the name, sign-in page, username and password")
    if label == "" or where == "" or who == "":
        raise Bad("The name, sign-in page and username cannot be empty")
    secret = {}
    if who:
        secret |= {"identifier": who, "identifier_type": kind_of(who)}
    if password:
        secret["password"] = password
    if code is not None:
        try:
            secret["otp_secret"] = normalize_otp_secret(code)
            if secret["otp_secret"]:
                totp_now(secret["otp_secret"])  # a key cut short makes no codes
        except (VaultError, ValueError):
            raise Bad("That code key does not look right. Copy the setup key from the site again") from None
    return label, site(where) if where else None, secret


def main():
    from agent.vault_store import get_vault_store

    d = json.loads(sys.stdin.buffer.read(24_576))
    store, do = get_vault_store(), d.pop("do")
    if do == "list":
        return every(store)
    if do == "add":
        label, where, secret = fields(d, True)
        # The same login sent twice, after an answer that got lost on the way, is still one login.
        for m, old in store.snapshot().values():
            if m.kind == "login" and m.label == label and m.origin == where and m.identifier == secret["identifier"] and all((old.get(k) or "") == (secret.get(k) or "") for k in ("password", "otp_secret")):
                return {"item": shown(m)}
        return {"item": shown(store.add_item("login", label, {k: v for k, v in secret.items() if v}, origin=where))}
    m = store.get_meta(str(d.get("id")))
    if m is None:
        return {"error": "That one is not in the vault any more", "status": 404}
    if do == "remove":
        return {"ok": store.remove_item(m.id)}
    if do == "edit" and m.kind == "login":
        label, where, secret = fields(d, False)
        return {"item": shown(store.update_item(m.id, label=label, origin=where, secret=secret))}
    raise Bad("That cannot be changed here")


try:
    answer = main()
except Bad as e:
    answer = {"error": str(e), "status": 400}
except Exception:  # Its own words could repeat what was typed, so they stay here.
    answer = {"error": "The vault could not be opened on the computer", "status": 503}
sys.stdout.write(json.dumps(answer))
