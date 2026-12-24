"""The app's window on Hermes' plugin marketplace. Reads Hermes' own reviewed catalog and prints it as JSON.

Looks only: adding, turning on and removing go through the running Hermes. Its loader keeps the shared copy fresh,
prefers the newer pin and never raises, so what is shown here is what an install would get.
"""
import json
import os
import sys

sys.path.insert(0, sys.argv[1])
if os.path.isfile(os.path.join(sys.argv[1], "hermes_bootstrap.py")):
    import hermes_bootstrap  # noqa: F401  Hermes finds its own packages through this

import logging

logging.disable(logging.CRITICAL)
from hermes_cli.plugin_catalog import load_catalog_live, match_removed, resolved_removed_entries
from hermes_cli.plugins_cmd_catalog import catalog_hermes_error, normalized_platforms
from hermes_platform.host.facts import os_family

here = os_family()
gone = resolved_removed_entries()
out = []
for e in load_catalog_live():
    if e.platforms and here not in normalized_platforms(e.platforms):
        continue
    if gone and (match_removed(e.name, gone) or match_removed(e.repo, gone)):
        continue
    c = e.capabilities
    out.append({
        "name": e.name, "title": e.title, "about": e.description[:6000], "by": e.maintainer, "tier": e.tier, "kind": e.category,
        "version": e.version, "sha": e.sha, "repo": e.repo, "needs": list(c.requires_env), "issues": list(e.known_issues),
        "tools": len(c.provides_tools), "parts": len(c.provides_tools) + len(c.provides_hooks) + len(c.provides_middleware),
        "tooOld": bool(catalog_hermes_error(e)),
    })
sys.stdout.write(json.dumps(out))
