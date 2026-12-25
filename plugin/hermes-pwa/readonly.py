"""What a PA look may do: read, and nothing else.

While it looks, the PA reads mail, chats and pages that strangers wrote, and a stranger's words can try to give it orders.
So the plugin checks every tool it calls. Anything not plainly reading is refused, and it opens only the websites its owner listed.
On the command line only the programs, subcommands and options named here can run. Other tools go by their names and by what they are given.
This is a second lock beside its instructions, not a promise about every tool ever made.

When you add something, add what may be used. Never turn a list here into one of what may not: there is always one more.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path
from urllib.parse import unquote

NO = "that command is not one a look may use"
MORE = "it can do more than read"
SECRETS = "that file may hold secrets"
UNLISTED = "that website is not on the owner's list"

# ---- tools, by name and by what they are given -----------------------------
READ = frozenset(
    "get list ls search read fetch find query describe status view show count lookup retrieve recent upcoming unread info inspect logs ps outdated history whoami version events diff stats summary".split()
)
WRITE = frozenset(
    "send create update delete remove rm add post write edit set modify move mv copy cp trash archive unarchive label unlabel reply forward draft pay transfer execute exec run call upload insert put patch "
    "approve merge close open reopen start stop restart kill cancel invite share publish unpublish mark respond accept decline book schedule reschedule order buy purchase charge refund withdraw deploy redeploy "
    "promote rollback reset rotate invoke trigger subscribe unsubscribe import sync install uninstall enable disable login logout connect disconnect manage grant revoke rename replace apply push commit checkout "
    "click type press submit save store clear purge empty react comment follow unfollow like block mute join leave register unregister link unlink new make generate download clone fork init config eval prune "
    "append change toggle complete finish notify dismiss duplicate ack acknowledge star unstar snooze unsnooze pin unpin flag unflag assign unassign agent ask chat prompt mutate mutation watch web".split()
)
# "check" is looking only at these. A look must not check in, check out or check something off.
CHECKED = frozenset("status availability calendar mail email inbox events messages health updates conflicts".split())
SECRET = frozenset("secret secrets password passwords passwd token tokens credential credentials key keys env vault otp apikey".split())
# Hermes' own tools that only read. The rest of its own (browser, code, helpers, memory, files, pictures, jobs) can act, so they are not here.
OWN = frozenset("web_search skills_list skill_view todo_list tool_search tool_describe".split())
PATHS = frozenset("read_file search_files".split())

# Names of files that hold sign-ins or keys, wherever they are.
_PRIVATE = re.compile(
    r"^id_(rsa|dsa|ecdsa|ed25519)|(^|[.*_-])env($|\.)|\.(pem|p12|pfx|key|keychain|keychain-db|ppk|kdbx)$|\.tfstate|kubeconfig|service.?account|htpasswd|key.*\.json$"
    r"|(credential|secret|password|token|auth).*\.(json|ya?ml|toml|txt|db|ini|csv|cfg|conf)$"
    r"|(^|[^a-z0-9])(passwords?|passwd|credentials?|secrets?|(api|access|private|secret|recovery)[ ._-]?keys?)([^a-z0-9].*)?\.(txt|md|markdown|rtf|docx?|xlsx?|csv|ya?ml|toml|ini|conf|pages|numbers|od[ts])$",
    re.I,
)
# Places where programs keep sign-ins, and where the computer shows what a program was started with.
_CLOSED = frozenset("library appdata keychains cookies proc dev secrets credentials".split())
_OPEN_DOTS = frozenset((".", "..", ".git", ".github", ".gitignore"))
# Some computers open /net/<name> by asking the network for a computer of that name.
_NET = re.compile(r"(^|[/=:])(net|afs)/+[\w-]+(\.[\w-]+)+\.?(/|$)|^(/system/volumes/data)?/(net|afs)/?$")
_PATHY = re.compile(r"path|file|uri|dir|folder|root|source|target|glob", re.I)
_URL = re.compile(r"(?:[a-z][a-z0-9+.-]+:/|(?:https?|ftp|wss?):)[^\s<>]*", re.I)
_HOSTLIKE = re.compile(r"[\w-]+(\.[\w-]+)+(:\d+)?([/?#]|$)")
_ADDRESS = re.compile(r"(^|_)(ur[il]|link|href|site|website|domain|host|hostname|endpoint)s?$")
_STAMP = re.compile(r"\d{10}\.\d{6}", re.A)  # when a Slack message was sent
_OWN_IDS = re.compile(r"(collection|view)://[\w-]+(\?[\w=&-]*)?", re.A)  # how Notion names a database
_MAYBE = re.compile(r"(^|_)(address|page|server|target|base|proxy|to)$")
_ACT = re.compile(r"(^|_)(action|operation|op|mode|method|verb)$")
_GIVES = re.compile(r"(^|_)(body|data|payload|prompt|command|cmd|script|code|form|json|instructions?)$")
_SQL = re.compile(
    r"\b(insert|update|delete|drop|alter|create|truncate|replace|merge|grant|revoke|call|exec|execute|copy|attach|vacuum|into|analyze|analyse|do|set|lock|refresh|pragma|load)\b|;\s*\S|\b(pg_|lo_|dblink|setval|nextval|load_|xp_|sp_|sys_|sleep|benchmark)\w*\s*\(", re.I
)
_CHANGES = re.compile(r"^\s*(insert\s+into|update\s+\S+\s+set|delete\s+from|drop\s+\w+|alter\s+\w+|create\s+\w+|truncate\s|replace\s+into|merge\s+into|grant\s|revoke\s|call\s+\w+\s*\(|exec(ute)?\s|copy\s+\w+\s+(from|to)|(mutation|subscription)\b\s*[\w({$])", re.I)


def words(name: str) -> list[str]:
    """`mcp__mail__searchThreads` is `search threads`: the server's name says nothing about what a tool does."""
    last = name.split("__")[-1]
    return [w for w in re.split(r"[^a-z0-9]+", re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", last).lower()) if w]


def homes() -> list[str]:
    """Where Hermes keeps its things, the ways a command can write it."""
    return list(dict.fromkeys(h.rstrip("/") for h in ("~/.hermes", str(Path.home() / ".hermes"), os.environ.get("HERMES_HOME") or "") if h))


def _full(path: str) -> str:
    return os.path.normpath(os.path.expanduser(path)).replace("\\", "/").casefold()


def _roots() -> list[str]:
    """The folders of Hermes and of the app, which hold sign-ins and chats. They can also be somewhere that is not hidden."""
    return [re.sub(r"/profiles/[^/]+$", "", _full(h)) for h in (*homes(), os.environ.get("HERMES_PWA_DATA") or "~/.hermes-pwa")]


def closed(folder: str) -> bool:
    """Whether a look may not work from this folder: a private one, or one above such a folder that is not hidden, where a short name would get in."""
    at = _full(folder)
    above = any(h.startswith(at.rstrip("/") + "/") and "/." not in h for h in _roots())
    return bool(folder) and (private(folder) or above or at.rsplit("/", 1)[-1] in ("net", "afs"))


def private(path: str) -> bool:
    """Whether a path may hold secrets: anything in a hidden file or folder, what is named like a key, and another computer's folder."""
    path = path.casefold()  # some disks take ſ for s, and ﬁ for fi
    parts = [p for p in re.split(r"[/\\:=,]+", path) if p]
    if re.match(r"[/\\]{2}", path) or _NET.search(path) or _NET.search(os.path.normpath(path)):
        return True
    for at in {path, *re.split(r"[:=,]", path)}:
        at = _full(at)
        at = re.sub(r"^/system/volumes/data(?=/)", "", at)
        if any(at == h or at.startswith(h + "/") for h in _roots()):
            return True
        if not at.startswith("/"):
            # From where it is read is not known here, so any way it could lead into one of them counts.
            segs = [p for p in at.split("/") if p != ".."]
            for h in _roots():
                rs = h.strip("/").split("/")
                if "/." not in h and any(segs[: len(rs) - k] == rs[k:] for k in range(len(rs))):
                    return True
    return any(p.startswith(".") and p not in _OPEN_DOTS or p.lower() in _CLOSED or _PRIVATE.search(p) for p in parts)


def host(url: str) -> str:
    """The website an address opens, or nothing when two programs could read the address in two ways."""
    m = re.fullmatch(r"https?://([a-z0-9.-]+)(:\d+)?([/?#][^\\\s\"'<>]*)?", url, re.I | re.A)
    return m[1].lower().rstrip(".") if m else ""


def listed(url: str, sites) -> bool:
    at = host(url)
    return bool(at) and any(at == s or at.endswith(f".{s}") for s in sites)


def _pairs(v, key="", depth=0):
    """Every single value in what a tool is given, with the name it goes by."""
    if depth > 8:
        raise ValueError("too deep")  # what cannot be checked is refused
    if isinstance(v, str) and v.strip()[:1] in ("{", "["):
        # Hermes unpacks this after the check, so what is in it counts as well.
        try:
            inner = json.loads(v.strip(), strict=False)
        except ValueError:
            inner = None
        if isinstance(inner, (dict, list)):
            yield from _pairs(inner, key, depth + 1)
    if isinstance(v, dict):
        for k, x in v.items():
            yield from _pairs(x, str(k), depth + 1)
    elif isinstance(v, (list, tuple)):
        for x in v:
            yield from _pairs(x, key, depth + 1)
    else:
        yield "_".join(words(key)), v


def _acts(w: list[str]) -> bool:
    if w[:1] in (["get"], ["list"]) and not {"and", "or"}.intersection(w):
        w = [x for x in w if x not in ("run", "commit")]  # get_commit, get_workflow_run: there it is a thing
    return bool(WRITE.intersection(w)) or w[:1] == ["log"] and len(w) > 1 or any(p in (("check", "in"), ("check", "out"), ("check", "off"), ("top", "up")) for p in zip(w, w[1:]))


def _looks(w: list[str]) -> bool:
    """Whether a name made of these words only reads."""
    return not _acts(w) and bool(READ.intersection(w) or len(w) > 1 and w[-1] == "log" or any(a == "check" and b in CHECKED for a, b in zip(w, w[1:])))


def _inside(calls, name: str, more: tuple, ok: str, sites, chats) -> str | None:
    """A tool that only passes calls on is as good as each of them."""
    if not isinstance(calls, list) or not calls:
        return MORE
    for c in calls:
        if not isinstance(c, dict) or set(c) - {name, "arguments", *more} or not re.fullmatch(ok, str(c.get(name)), re.A) or not isinstance(c.get("arguments"), dict):
            return MORE
        why = refuse(c[name], c["arguments"], sites, chats)
        if why:
            return why
    return None


def refuse(tool: str, args, sites=(), chats: bool = False) -> str | None:
    """Why this call is not allowed in a look, or None when it only reads."""
    args = args if isinstance(args, dict) else {}
    if tool == "terminal":
        if any(v for k, v in args.items() if k not in ("command", "timeout", "workdir")):
            return "it would leave something running. Give only the command"
        if not re.fullmatch(r"\d{1,3}(\.0)?", str(args.get("timeout") or 0)) or float(args.get("timeout") or 0) > 600:
            return "it would run too long. Leave out the timeout"
        return SECRETS if closed(str(args.get("workdir") or "")) else command(str(args.get("command") or ""), sites)
    given = list(_pairs(args))
    if tool in PATHS or tool in OWN:
        for k, v in given:
            if isinstance(v, str) and _PATHY.search(k) and (private(v) or tool in OWN and ".." in v):
                return SECRETS
            if tool == "skill_view" and isinstance(v, str) and (".." in v or private(v)):
                return SECRETS
        if tool == "search_files":
            at = str(args.get("path") or "")
            if any(private(p.strip()) for p in (*at.split(","), *at.split())):  # Hermes also takes several in one
                return SECRETS
            if args.get("target") != "files" and args.get("output_mode") not in ("files_only", "count"):
                return "it could show lines from files that hold secrets. Use output_mode files_only, then read_file"
        return None
    last = tool.split("__")[-1]
    if tool == "tool_call":
        # Accounts connected in Hermes itself come this way. Other tools arrive under their own name.
        return _inside(args.get("calls"), "name", (), r"connectors__\w+", sites, chats) if set(args) == {"calls"} else MORE
    if last == "COMPOSIO_MULTI_EXECUTE_TOOL":
        extra = set(args) - {"tools", "thought", "session_id", "current_step", "current_step_metric", "sync_response_to_workbench"}
        return MORE if extra or args.get("sync_response_to_workbench") not in (None, False) else _inside(args.get("tools"), "tool_slug", ("account",), r"[A-Z][A-Z0-9]*(_[A-Z0-9]+)+", sites, chats)
    if tool == "session_search":
        return None if chats else "the owner did not choose their chats"
    if tool != "web_extract":
        w = words(tool)
        if not _looks(w) and last != "API-post-search":
            return MORE
        if SECRET.intersection(w):
            return "it may show secrets"
        for k, v in given:
            if str(v).strip().lower() in ("true", "yes", "on", "1", "1.0", "y", "t") and WRITE.intersection(k.split("_")) and not k.endswith("_id") and not (k == "generate_id" and last == "COMPOSIO_SEARCH_TOOLS"):
                return MORE  # `mark_as_read: true` in a tool that is called get
            if not isinstance(v, str) or not v.strip():
                continue
            if _ACT.search(k) and (_acts(words(v)) or k.endswith(("method", "verb")) and v.upper() != "HEAD" and not _looks(words(v))) or _GIVES.search(k):
                return MORE
            text = re.sub(r"/\*.*?\*/|(--|#)[^\n]*", " ", v, flags=re.S)
            if re.search(r"(^|_)(sql|statement)s?$", k) and not re.match(r"\s*(select|with|show|explain|describe)\b", text, re.I) or _CHANGES.search(text):
                return MORE
            if (re.search(r"(^|_)(sql|statement)s?$", k) or re.match(r"\s*(select|with|explain)\s.*\b(from|select|delete|update|insert)\b", text, re.I | re.S)) and _SQL.search(text):
                return MORE
            if (_PATHY.search(k) or re.match(r"[/~\\]|\.\.?/|file:|[a-z]:[/\\]", v, re.I)) and not re.match(r"https?:", v, re.I) and private(v):
                return SECRETS
    # An address may come without https:// in front, so what is meant as one is always checked, whole.
    opens = tool == "web_extract" or re.search(r"fetch|http|web|url|scrape|crawl|browse|extract|page|site", tool, re.I)
    to = []
    for k, v in given:
        if not isinstance(v, str) or not v.strip():
            continue
        v = v.strip()
        if _OWN_IDS.fullmatch(v):
            continue
        if _URL.match(v):
            to.append(v)
        elif _ADDRESS.search(k) or (opens or _MAYBE.search(k)) and _HOSTLIKE.match(v) and not _STAMP.fullmatch(v):
            to.append(f"https://{v}")
        else:
            to += [u.rstrip(".,;:!?)'\"") for u in _URL.findall(v)]
    if tool == "web_extract" and not to or any(not listed(u, sites) for u in to):
        return UNLISTED + (". Give the id of the page, not its address" if "notion" in tool.lower() else "")
    return None


# ---- the command line ------------------------------------------------------
def _reads(text: str) -> list[tuple[str, ...]]:
    return [tuple(x.split()) for x in text.split(",")]


# Programs that only print what they are given or what is in a file, with the options each may have.
PLAIN = {
    "cat": r"-[bens]+", "head": r"-[nqc]?\d*", "tail": r"-[nqc]?\+?\d*", "wc": r"-[clmw]+", "cut": r"-[dfcbs].*", "tr": r"-[cds]+", "nl": r"-[ab]+",
    "ls": r"-[1aAdFGhklLoprsStTuU]+|--color=never", "echo": r"-[ne]+", "printf": "(?!)", "pwd": "(?!)", "cd": "(?!)", "true": "(?!)", "which": "-a", "basename": "(?!)", "dirname": "(?!)", "realpath": "(?!)",
    "stat": r"-[fc]|-x|--format=.*", "file": r"-[bihL]+|--brief|--mime(-type)?", "du": r"-[ahksmcd]+\d*", "df": r"-[hkm]+", "uptime": "(?!)", "uniq": r"-[cdui]+",
    "sort": r"-[bdfghiMnRrsuVcz]+|-[bfnrhu]*[kt].*", "date": r"-u|-R|-I|-v[+-]\d+[ymwdHMS]",
    "icalBuddy": r"-(n|nc|sc|sd|ea|npn|nrd|eed)",
    "find": r"-(name|iname|path|ipath|type|mtime|mmin|newer|newermt|size|maxdepth|mindepth|print|not|o|a|empty|\d+[a-zA-Z]?)",
    # Never a whole folder: that would also read the files in it that hold secrets.
    "grep": r"-[cEFhHilnoqsvwx]*([ABCme]?\d*)|-\d+|--color=never",
}
# What each other program may be asked, word for word right after its name. One that is not here cannot run in a look.
READS = {
    "gh": _reads("pr list,pr view,pr status,pr checks,pr diff,issue list,issue view,issue status,run list,run view,workflow list,workflow view,release list,release view,repo list,repo view,label list,search prs,search issues,search repos,search commits,status"),
    "glab": _reads("mr list,mr view,issue list,issue view,ci list,ci status,release list,repo view"),
    "vercel": _reads("ls,list,inspect,whoami,logs,project ls,projects ls,project list,projects list,domains ls"),
    "netlify": _reads("status,sites:list"),
    "supabase": _reads("projects list,functions list,branches list"),
    "flyctl": _reads("status,apps list,logs"),
    "fly": _reads("status,apps list,logs"),
    "wrangler": _reads("whoami,deployments list"),
    "docker": _reads("ps,images"),
    "kubectl": _reads("get pods,get deployments,get services,get events,get nodes"),
    "himalaya": _reads("envelope list,envelope thread,folder list,account list,message read"),
    "gog": _reads("gmail search,gmail get,gmail thread get,gmail messages search,calendar events,calendar calendars,calendar search,tasks list,tasks lists,drive ls,drive search,contacts search,contacts list"),
    "remindctl": _reads("today,tomorrow,week,overdue,upcoming,all,list,show,status"),
    "gcalcli": _reads("agenda,calw,calm,list,search,conflicts"),
    "khal": _reads("list,calendar,at"),
    "imsg": _reads("chats,history"),
}
# The options each may have. None of them names a file, a server, a sign-in or something to do.
OPTIONS = {
    "gh": "--json --jq -q --limit -L --state -s --author -A --assignee -a --label -l --search -S --repo -R --head -H --base -B --branch -b --comments -c --log --log-failed --job -j --workflow --sort --order --created --updated --closed --merged --owner --status --event -e "
    "--user -u --commit --draft -d --mention --milestone -m --review-requested --reviewed-by --review --checks --involves --language --name-only --required --all --attempt --exclude --org -o --visibility --archived --no-archived --source --topic",
    "glab": "--repo -R --per-page -P --page -p --assignee --author --label --milestone --search --all -A --closed --merged --opened --comments --source-branch --target-branch --branch -b --reviewer --draft --output -F",
    "vercel": "--limit -n --json --scope -S --environment --status --next -N --since --until --level --prod --logs --no-color",
    "netlify": "--json",
    "supabase": "--output -o --project-ref",
    "flyctl": "--app -a --json -j --no-tail --region -r --machine",
    "fly": "--app -a --json -j --no-tail --region -r --machine",
    "wrangler": "--json --name",
    "docker": "--all -a --format --no-trunc --filter -n --last",
    "kubectl": "--namespace -n --all-namespaces -A --selector -l --output -o --context --no-headers --sort-by --show-labels",
    "himalaya": "--account -a --folder -f --page -p --page-size -s --output -o --preview --quiet",
    "gog": "--account -a --json -j --plain -p --max --limit --page --from --to --today --tomorrow --week --days --all --cal --query --results-only --no-input --include-body --format",
    "remindctl": "--json --plain --no-color --quiet --list -l",
    "gcalcli": "--calendar --nocolor --tsv --military --details --nostarted --nodeclined",
    "khal": "-a -d",
    "imsg": "--chat-id --limit --start --end --json --participants --attachments",
}
# owner/name, without a server in front. And the options of gh and glab whose value may be any text.
_REPO = re.compile(r"[\w.-]+/[\w.-]+", re.A)
_FREE = frozenset("--search -S --head -H --base -B --branch -b --label -l --created --updated --closed --merged --milestone -m --workflow --json --source-branch --target-branch".split())
# The options of gh and glab that take no value. Any other takes the next word as its value, also one that looks like an option.
_ALONE = frozenset("--log --log-failed --draft -d --required --name-only --all --archived --no-archived --source --paginate --slurp --merged".split())
_VALUES = frozenset("json yaml yml table wide text csv tsv name plain".split())
_GIT = frozenset("log status diff show shortlog describe blame rev-parse rev-list ls-files".split())
_GIT_SAYS = re.compile(
    r"-(\d+|n|n\d+|p|s|sb|b|v|q)|--(oneline|stat|shortstat|numstat|name-only|name-status|graph|all|decorate|short|porcelain|branch|cached|staged|merges|no-merges|no-color|abbrev-commit|abbrev-ref|left-right|count|tags|reverse|first-parent)?"
    r"|--(since|until|after|before|author|format|pretty|date|max-count|grep)=.*|--(since|until|after|before|author|max-count|grep)",
    re.S,
)
_GOOGLE = {"gmail": {"search", "get", "labels"}, "calendar": {"list"}, "drive": {"search", "get"}, "contacts": {"list"}, "sheets": {"get"}, "docs": {"get"}}
_HOME = re.compile(r"\$\{HERMES_HOME:-\$\{?HOME\}?/\.hermes\}|\$\{HERMES_HOME\}|\$HERMES_HOME(?!\w)|\$\{HOME\}|\$HOME(?!\w)")
_QUIET = re.compile(r"(?:2>&1|[12&]?>[ \t]*/dev/null)(?=\s|$|[;|])")
_NAME = re.compile(r"[A-Za-z][A-Za-z0-9_]*", re.A)
_USES = re.compile(r"\$(?:([A-Za-z]\w*)|\{([A-Za-z]\w*)\})", re.A)


def _split(line: str) -> list[tuple[str, list[tuple[str, str]]]] | None:
    """The line as a shell reads it: what joins each part to the one before, and its words. A word's second half says what it is: "" plain, "uses" a bare `$NAME`, "sets" a `NAME=…`.

    Only the plain part of the shell is known. Patterns, braces, substitutions, redirections and anything else that could turn into other words give None.
    """
    parts: list[tuple[str, list[tuple[str, str]]]] = []
    words_: list[tuple[str, str]] = []
    word: list[str] | None = None
    kind, joined, quoted, i, n = "", "", False, 0, len(line)
    began, bad = 0, False

    def end():
        nonlocal word, kind, quoted, bad
        if word is not None:
            text, raw = "".join(word), line[began:i]
            # `~` is the home folder only without quotes, and right before a `/`. In quotes it is a folder of that name.
            bad = bad or raw.startswith("~") and raw[1:2] not in ("", "/") or kind == "sets" and "~" in raw
            if text.startswith("~") and not raw.startswith("~") and not _HOME.match(raw, raw.startswith('"')):
                text = "./" + text
            words_.append((text, kind))
        word, kind, quoted = None, "", False

    while i < n:
        c = line[i]
        if word is None:
            began = i
        if c in " \t":
            end()
        elif c in "\n;|&":
            end()
            two = line[i : i + 2]
            op = two if two in ("&&", "||") else c
            if op == "&" or two in (";;", "|&", ";&"):
                return None
            if words_:
                parts.append((joined, words_))
                words_ = []
                joined = op
            elif op != "\n":
                return None
            i += len(op) - 1
        elif word is None and (m := _QUIET.match(line, i)):
            i = m.end() - 1
        elif kind == "uses":
            return None  # something glued to a `$NAME`
        elif c == "'":
            j = line.find("'", i + 1)
            if j < 0 or "$(" in line[i:j] or "`" in line[i:j]:
                return None  # harmless here, but some programs run it later
            quoted = quoted or kind != "sets"
            word = [*(word or []), line[i + 1 : j]]
            i = j
        elif c == '"':
            quoted = quoted or kind != "sets"
            word, i = word or [], i + 1
            while i < n and line[i] != '"':
                if m := _HOME.match(line, i):
                    if line[began:i] != '"' and not line[i - 1].isspace():
                        return None
                    word.append("~/.hermes" if "HERMES" in m[0] else "~")
                    i = m.end()
                    continue
                if line[i] in "$`":
                    return None
                if line[i] == "\\":
                    after = line[i + 1 : i + 2]
                    if after in ("", "\n", "$", "`"):
                        return None
                    word.append(after if after in '"\\' else "\\" + after)
                    i += 2
                    continue
                word.append(line[i])
                i += 1
            if i >= n:
                return None
        elif m := _HOME.match(line, i):
            if word is not None:
                return None
            word = [*(word or []), "~/.hermes" if "HERMES" in m[0] else "~"]
            i = m.end() - 1
        elif word is None and (m := _USES.match(line, i)):
            word, kind = [m[1] or m[2]], "uses"
            i = m.end() - 1
        elif c.isalnum() or c in "_./~+:=,@%^-":
            # Only a name and `=` without quotes sets something. In quotes it is the name of a program.
            if c == "=" and not kind and not quoted and word and _NAME.fullmatch("".join(word)):
                kind = "sets"
            word = [*(word or []), c]
        else:
            return None
        i += 1
    end()
    if words_:
        parts.append((joined, words_))
    return None if bad else parts


def command(line: str, sites=()) -> str | None:
    """Every part of the line has to be a command that only reads. What cannot be read with certainty is refused."""
    if not line.strip():
        return "there is no command"
    if len(line) > 4000 or re.search(r"[\x00-\x08\x0b-\x1f\x7f]", line):
        return NO
    parts = _split(line)
    if not parts:
        return NO + ". Keep it to one plain command at a time, with quotes around patterns and addresses"
    known: dict[str, list[str]] = {}
    for joined, words_ in parts:
        text, kind = words_[0]
        if kind == "sets":
            # The one use for it is the short name that Hermes' Google skill gives its own script.
            name, value = text.split("=", 1)
            if len(words_) > 1 or joined not in ("", ";", "\n") or name in known or name not in ("GAPI", "GSETUP") or len(value.split()) != 2 or not _script(value.split()):
                return NO
            known[name] = value.split()
            continue
        out: list[str] = []
        for at, (w, k) in enumerate(words_):
            if k == "uses" and (at or w not in known):
                return NO
            out += known[w] if k == "uses" else [w]
        why = _one(out, sites)
        if why:
            return why
    return None


def _script(part: list[str]) -> str:
    """Which script of Hermes' own Google skill this starts, if it is one. The same path in another folder is somebody else's program."""
    own = any(part[0].startswith(f"{h}/") and re.fullmatch(r"[\w./+-]+/python3?", part[0][len(h) + 1 :], re.A) for h in homes())
    if len(part) < 2 or ".." in part[0] or not own and not re.fullmatch(r"((/usr|/usr/local|/opt/homebrew)/bin/)?python3?", part[0]):
        return ""
    for home in homes():
        for name in ("google_api", "setup"):
            if part[1] == f"{home}/skills/productivity/google-workspace/scripts/{name}.py":
                return name
    return ""


def _one(part: list[str], sites) -> str | None:
    prog, args = part[0], part[1:]
    script = _script(part)
    if script:
        return None if _google(script, args[1:]) else NO
    if prog == "curl":
        return _curl(args, sites)
    if prog == "jq":
        return _jq(args)
    # Vercel writes its deployments as addresses, and asks only itself about them.
    own = r"https://[\w-]+\.vercel\.app/?" if prog == "vercel" and args[:1] in (["inspect"], ["logs"]) else r"(?!)"
    if any(not listed(u, sites) for t in args if not re.fullmatch(own, t, re.A) for u in _URL.findall(t)):
        return UNLISTED
    if prog in READS:
        return _tool(prog, args)
    if any(private(re.sub(r"^\.{2,3}(?=[A-Za-z])", "", t) if prog == "git" else t) for t in args):  # git log ..origin/main
        return SECRETS
    if any(closed(t) for t in (args if prog == "cd" else args[1:2] if prog == "git" and args[:1] == ["-C"] else [])):
        return SECRETS
    if prog in PLAIN:
        if prog in ("grep", "find") and any(re.match(r"-[a-zA-Z0-9]*[rR]|--(r|d)", t) for t in args if prog == "grep"):
            return "searching whole folders could show secrets. Use search_files with output_mode files_only"
        if prog == "tail" and any(re.fullmatch(r"\+\d*[a-zA-Z]+", t) for t in args):
            return NO
        rest = [t for t in args if not (t.startswith("-") and len(t) > 1)]
        if any(t not in rest and not re.fullmatch(PLAIN[prog], t, re.S) for t in args):
            return NO
        if prog == "icalBuddy" and any(not re.fullmatch(r"calendars|(events|tasks|uncompletedTasks|undatedUncompletedTasks)([A-Z:+][\w:+ -]*)?|to:[\w:+ -]+", t, re.A) for t in rest):
            return NO
        # A second name is where uniq writes, and a bare number is what date sets the clock to.
        return NO if prog == "uniq" and len(rest) > 1 or prog == "date" and any(not t.startswith("+") for t in rest) else None
    return _git(args) if prog == "git" else NO


def _google(script: str, args: list[str]) -> bool:
    if script == "setup":
        return args == ["--check"]
    return len(args) > 1 and args[1] in _GOOGLE.get(args[0], ()) and all(re.fullmatch(r"--(max|start|end|calendar|query|limit|range|days|tab|raw-query)(=.*)?", t, re.S) for t in args[2:] if t.startswith("-") and (t.startswith("--") or " " not in t))


def _curl(args: list[str], sites) -> str | None:
    seen, i = False, 0
    while i < len(args):
        t, value = args[i], (args[i + 1 : i + 2] or [""])[0]
        if t in ("-m", "--max-time", "--connect-timeout"):
            if not re.fullmatch(r"[\d.]+", value):
                return NO
            i += 1
        elif t in ("-o", "--output"):
            if value != "/dev/null":
                return NO
            i += 1
        elif t in ("-w", "--write-out"):
            if not re.fullmatch(r"(%\{\w+\}|[\w\s:.,/|=()-]|\\[nt])*", value):
                return NO
            i += 1
        elif re.match(r"https?:", t, re.I) and not re.search(r"[{}\[\]]", t):
            if not listed(t, sites):
                return UNLISTED
            seen = True
        elif re.fullmatch(r"-[sSfI]*L[sSfI]*|--location", t):
            return "it could be sent on to another website. Leave out -L, and open the address it answers with if that one is listed"
        elif not re.fullmatch(r"-[sSfI]+|--(silent|show-error|fail|head|compressed)", t):
            return NO
        i += 1
    return None if seen else NO


def _program(text: str) -> bool:
    """A jq filter that could show the computer's own settings, or load another file."""
    return bool(re.search(r"\$|\benv\b|\bimport\b|\binclude\b|\binput_filename\b|\bget_search_list\b", text))


def _jq(args: list[str]) -> str | None:
    rest = [t for t in args if not re.fullmatch(r"-[rcnesSMaj]+|--(raw-output|compact-output|slurp|null-input|sort-keys)", t)]
    if not rest or any(t.startswith("-") for t in rest) or _program(rest[0]):
        return NO
    return SECRETS if any(private(t) for t in rest[1:]) else None


def _git(args: list[str]) -> str | None:
    if args[:1] == ["-C"]:
        args = args[2:]
    if args[:1] == ["--no-pager"]:
        args = args[1:]
    if not args:
        return NO
    if args in (["remote"], ["stash", "list"], ["tag"], ["tag", "-l"], ["tag", "--list"]):
        return None
    if args[0] == "branch":
        return None if all(t in ("-a", "-r", "-v", "-vv", "--all", "--list", "--show-current", "--no-color") for t in args[1:]) else NO
    return None if args[0] in _GIT and all(_GIT_SAYS.fullmatch(t) for t in args[1:] if t.startswith("-")) else NO


def _tool(prog: str, args: list[str]) -> str | None:
    if prog == "himalaya" and args[:1] and args[0] in ("--account", "-a"):
        args = args[2:]
    if prog == "gh" and args == ["auth", "status"]:
        return None
    may = frozenset(OPTIONS[prog].split())
    if prog == "gh" and args[:1] == ["api"]:
        # A plain address is a read. Any way to give it a method, a body or another server is not.
        if len(args) < 2 or not re.fullmatch(r"/?(repos|user|users|orgs|notifications|search|issues)([/?][\w/.?=&%:+-]*)?", args[1], re.A) or ".." in args[1]:
            return NO
        at = unquote(args[1].split("?")[0])
        if "/contents/" in at and private(at.split("/contents/", 1)[1]) or re.search(r"/(git/blobs|tarball|zipball|zip|variables)(/|$)", at):
            return SECRETS
        lead, may = 2, frozenset(("--paginate", "--slurp", "--jq", "-q"))
    else:
        lead = next((len(r) for r in READS[prog] if tuple(args[: len(r)]) == r), 0)
        if prog == "remindctl" and re.fullmatch(r"\d{4}-\d\d-\d\d", (args or [""])[0], re.A):
            lead = 1
        if not lead and (prog != "remindctl" or args):
            return NO
    rest, i = args[lead:], 0
    if prog in ("gh", "glab"):
        alone = _ALONE | ({"--comments", "-c"} if args[1:2] == ["view"] else set()) | ({"--opened", "--closed"} if prog == "glab" else set())
        if any(b.startswith("-") and a.startswith("-") and "=" not in a and a not in alone and not re.fullmatch(r"-L\d+", a) for a, b in zip(rest, rest[1:])):
            return NO + ". Give each option its value"
    # `gog tasks lists` shows them, `gog tasks lists create` makes one.
    if prog == "gog" and args[:2] == ["tasks", "lists"] and any(not re.fullmatch(r"-.*|\d+|list|[^@\s]+@[^@\s]+", t) for t in rest):
        return NO
    if prog == "himalaya" and args[:2] == ["message", "read"] and "--preview" not in rest:
        return "it would mark the message as read. Add --preview"
    while i < len(rest):
        t = rest[i]
        name, _, value = t.partition("=")
        if not t.startswith("-"):
            # `gh repo view server/owner/name` would ask another server.
            if t == "@me" and prog in ("gh", "glab"):
                pass
            elif re.match(r"[@/\\~]", t) or prog in ("gh", "glab") and args[0] != "search" and re.search(r"[/:@]", t) and not _REPO.fullmatch(t) and not (i and rest[i - 1] in _FREE - alone):
                return NO
        elif name not in may and not (prog == "gh" and re.fullmatch(r"-L\d+", t)):
            return f"{prog} may not have {name[:30]} in a look"
        elif not value:
            value = (rest[i + 1 : i + 2] or [""])[0]
        if name in ("--jq", "-q") and prog == "gh":
            if _program(value):
                return NO
            i += "=" not in t
        elif name in ("--output", "--format") or name == "-o" and prog != "gh" or name == "-F":
            # The whole of a pod also shows the passwords it was given.
            if value not in ({"wide", "name"} if prog == "kubectl" else {"full", "metadata"} if prog == "gog" else _VALUES):
                return NO
        elif name in ("--repo", "-R") and not _REPO.fullmatch(value):
            return NO
        i += 1
    return None
