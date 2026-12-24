#!/bin/zsh
# Installs or updates the app on this Mac: build, background service, private address. Safe to run again.
set -e
cd "${0:A:h}/.."
APP="$PWD"; LABEL=local.hermes-pwa; PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"; DATA="$HOME/.hermes-pwa"; LOGS="$DATA/logs"
fail() { echo "$1" >&2; exit 1; }
[ "$(uname)" = Darwin ] || fail "This installer is for macOS. On other systems run 'npm run build && npm start' under your own service manager."
NODE="$(command -v node || true)"; [ -n "$NODE" ] || fail "Node.js 26 or newer is needed: https://nodejs.org"
[ "$("$NODE" -p 'parseInt(process.versions.node)')" -ge 26 ] || fail "Node.js 26 or newer is needed. This is $("$NODE" -v)."
[ -d "$HOME/.hermes" ] || fail "Hermes was not found in ~/.hermes. Install and run Hermes first."
TS="$(command -v tailscale || true)"; [ -n "$TS" ] || TS=/Applications/Tailscale.app/Contents/MacOS/Tailscale
[ -x "$TS" ] || fail "Tailscale is needed for a private address: https://tailscale.com/download"
mkdir -p "$LOGS"; chmod 700 "$DATA" "$LOGS"
[ -d node_modules ] || npm ci
[ -f "$DATA/config.json" ] || "$NODE" bin/setup.ts
# Stops here, before anything is changed, when a port or the address belongs to something else.
FOUND="$("$NODE" bin/check.ts "$DATA" "$APP" "$TS" "$PLIST")" || exit 1
read -r PORT HTTPS ORIGIN <<< "$FOUND"
# Built beside the running copy and swapped in whole, so a phone never gets half a build. Files of earlier builds stay a while for pages still open on them.
rm -rf dist.next dist.old; npm run -s build -- --logLevel warn --outDir dist.next --emptyOutDir
[ -d dist/assets ] && { cp -pRn dist/assets/. dist.next/assets/ || true; find dist.next/assets -type f -mtime +14 -delete; }
[ -d dist ] && mv dist dist.old; mv dist.next dist; rm -rf dist.old
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>server/index.ts</string></array>
  <key>WorkingDirectory</key><string>$APP</string>
  <key>EnvironmentVariables</key><dict><key>NODE_ENV</key><string>production</string><key>PATH</key><string>${NODE:h}:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>5</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$LOGS/app.log</string><key>StandardErrorPath</key><string>$LOGS/app.log</string>
</dict></plist>
P
# Written before the app starts, so running this again after a failed step knows its own port.
printf '{"app":"%s","port":%s,"https":%s}\n' "$APP" "$PORT" "$HTTPS" > "$DATA/installed.json"
launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
for i in 1 2 3 4 5; do sleep 1; launchctl bootstrap "gui/$UID" "$PLIST" 2>/dev/null && break; done
# Your own tailnet only. Never Funnel: whoever gets in can talk to your assistant.
"$TS" serve --bg --https="$HTTPS" "http://127.0.0.1:$PORT" || fail "Tailscale could not open the address. In its admin page, under DNS, turn on MagicDNS and HTTPS Certificates. Then run this again."
for i in {1..20}; do curl -sf -o /dev/null "http://localhost:$PORT/api/auth/state" && { echo "Running at $ORIGIN"; echo "Next: npm run pair"; exit 0; }; sleep 0.5; done
fail "It did not start. See $LOGS/app.log"
