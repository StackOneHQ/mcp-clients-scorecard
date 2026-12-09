#!/usr/bin/env bash
# One phase of the probe, run by run.sh inside a throwaway container with /probe (this directory, read-only) and /out mounted.
#   install:  the server's dependencies, the CLIs pick.mjs allows and Antigravity CLI, into /inst
#   claude, codex, antigravity, opencode, droid, copilot: one CLI each, with /inst read-only and a /work of its own,
#             so no CLI can touch another's log or home. Only copilot gets a credential (COPILOT_GITHUB_TOKEN)
#   settings: each CLI's settings and flags
#   report:   every phase's /work read-only under /all; writes results.json and cli-settings.json into /res, which no other phase sees
set -euo pipefail
WORK=/work INST=/inst OUT=/out T=${PROBE_TIMEOUT:-90}
export PROBE_LOG="$WORK/probe.log"
SRV="$INST/server/server.cjs"
BIN="$INST/clients/node_modules/.bin"
AGY="$INST/clients/antigravity-cli"

install() {
  mkdir -p "$INST/server" "$AGY"
  cp /probe/server.cjs /probe/package.json /probe/package-lock.json "$INST/server/"
  npm ci --prefix "$INST/server" --ignore-scripts --no-audit --no-fund --silent
  agy_install > "$OUT/antigravity-cli-install.out" 2>&1 || echo "Antigravity CLI not installed, see antigravity-cli-install.out" >&2
  mapfile -t PKGS < <(node /probe/pick.mjs /probe/clients.json 2> "$OUT/pick.out")
  cat "$OUT/pick.out" >&2
  # With no npm CLI allowed, Antigravity CLI still runs and the npm clients report no handshake
  [ ${#PKGS[@]} -gt 0 ] || { echo "no npm CLI passed the checks in pick.mjs" >&2; return 0; }
  # The cool-off applies to every dependency too, not only to the release pick.mjs chose
  local before
  before=$(node /probe/pick.mjs /probe/clients.json --before)
  npm install --prefix "$INST/clients" --before "$before" --ignore-scripts --no-audit --no-fund --silent "${PKGS[@]}"
  npm audit signatures --prefix "$INST/clients" > "$OUT/signatures.out" 2>&1 || { cat "$OUT/signatures.out" >&2; echo "registry signature check failed" >&2; exit 1; }
  # Only the allowlisted CLIs run their install scripts: by directory, so no nested copy or bundled dependency runs one
  local p dirs=()
  for p in "${PKGS[@]}"; do dirs+=("$INST/clients/node_modules/${p%@*}"); done
  npm rebuild --prefix "$INST/clients" --rebuild-bundle=false --silent "${dirs[@]}"
}

# Antigravity CLI is not on npm: fetch the build its installer (antigravity.google/cli/install.sh) picks, and check its sha512.
# The manifest is kept only after the binary is in place, since report.mjs reads the probed version from it
agy_install() {
  [ "$(uname -s)-$(uname -m)" = Linux-x86_64 ] || { echo "only the linux x64 build is probed"; return 1; }
  local get=(curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 20 --max-time 300)
  "${get[@]}" --url https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_amd64.json -o "$AGY/manifest.tmp" || return 1
  local url sha
  url=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).url' "$AGY/manifest.tmp") || return 1
  sha=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).sha512' "$AGY/manifest.tmp") || return 1
  [[ "$sha" =~ ^[0-9a-f]{128}$ ]] || { echo "manifest has no valid sha512"; return 1; }
  "${get[@]}" --url "$url" -o "$AGY/agy.tar.gz" || return 1
  echo "$sha  $AGY/agy.tar.gz" | sha512sum -c --quiet || return 1
  tar -xzf "$AGY/agy.tar.gz" -C "$AGY" antigravity || return 1
  mv "$AGY/manifest.tmp" "$AGY/manifest.json"
}

home() { local h="$WORK/home-$1"; mkdir -p "$h"; echo "$h"; }
# Run one client with only PATH and the log path; a failing or timed-out client does not stop the phase
run() { local name=$1; shift; env -i PATH="$PATH" PROBE_LOG="$PROBE_LOG" "$@" < /dev/null > "$OUT/$name.out" 2>&1 || echo "$name exited $?" >> "$OUT/$name.out"; }
# JSON strings for the server and log paths, for the config files
S=$(node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$SRV")
L=$(node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$PROBE_LOG")

copilot() {
  local CP=(); [ -n "${COPILOT_GITHUB_TOKEN:-}" ] && CP=(COPILOT_GITHUB_TOKEN="$COPILOT_GITHUB_TOKEN")
  H=$(home copilot); echo "{\"mcpServers\":{\"probe\":{\"type\":\"local\",\"command\":\"node\",\"args\":[$S,\"@github/copilot\"],\"tools\":[\"*\"]}}}" > "$H/m.json"
  run copilot env HOME="$H" "${CP[@]}" timeout -k 5 "$T" "$BIN/copilot" -p "reply hi" --additional-mcp-config "@$H/m.json" --allow-all-tools
  # Again with --experimental, which turns on features before they ship by default (MCP skills, tasks)
  H=$(home copilot-exp); echo "{\"mcpServers\":{\"probe\":{\"type\":\"local\",\"command\":\"node\",\"args\":[$S,\"@github/copilot --experimental\"],\"tools\":[\"*\"]}}}" > "$H/m.json"
  run copilot-experimental env HOME="$H" "${CP[@]}" timeout -k 5 "$T" "$BIN/copilot" --experimental -p "reply hi" --additional-mcp-config "@$H/m.json" --allow-all-tools
}

claude() {
  H=$(home claude); echo "{\"mcpServers\":{\"probe\":{\"command\":\"node\",\"args\":[$S,\"@anthropic-ai/claude-code\"]}}}" > "$H/m.json"
  run claude env HOME="$H" timeout -k 5 "$T" "$BIN/claude" -p --mcp-config "$H/m.json" --strict-mcp-config "reply hi"
}

# A JSON string is also a valid TOML string. Codex does not pass its environment to MCP servers, so the log path goes in the server config
codex() {
  H=$(home codex); mkdir -p "$H/.codex"
  run codex env HOME="$H" CODEX_HOME="$H/.codex" timeout -k 5 "$T" "$BIN/codex" exec --skip-git-repo-check \
    -c 'mcp_servers.probe.command="node"' -c "mcp_servers.probe.args=[$S,\"@openai/codex\"]" -c "mcp_servers.probe.env.PROBE_LOG=$L" "reply hi"
}

# Antigravity CLI connects its MCP servers before it checks sign-in. The log path goes in the server config, as for Codex
antigravity() {
  [ -x "$AGY/antigravity" ] || return 0
  H=$(home agy); mkdir -p "$H/.gemini/config" "$H/ws"
  echo "{\"mcpServers\":{\"probe\":{\"command\":\"node\",\"args\":[$S,\"antigravity-cli\"],\"env\":{\"PROBE_LOG\":$L}}}}" > "$H/.gemini/config/mcp_config.json"
  (cd "$H/ws" && run antigravity-cli env HOME="$H" timeout -k 5 "$T" "$AGY/antigravity" -p "reply hi")
}

opencode() {
  H=$(home opencode); mkdir -p "$H/.config/opencode"
  echo "{\"mcp\":{\"probe\":{\"type\":\"local\",\"command\":[\"node\",$S,\"@opencode/cli\"],\"enabled\":true}}}" > "$H/.config/opencode/opencode.json"
  (cd "$H" && run opencode env HOME="$H" XDG_CONFIG_HOME="$H/.config" XDG_DATA_HOME="$H/.local/share" timeout -k 5 "$T" "$BIN/opencode" mcp list)
  # `mcp list` leaves the connecting to a background service it starts, which outlives it: give that service up to $T seconds
  # to reach the probe server, then time to relist after the change notice, before the container ends it
  local end=$((SECONDS + T)); while ((SECONDS < end)); do timeout 2 grep -q '"label":"@opencode/cli"' "$PROBE_LOG" 2> /dev/null && break; sleep 1; done
  sleep 10
}

droid() {
  H=$(home droid)
  run droid-add env HOME="$H" timeout -k 5 "$T" "$BIN/droid" mcp add probe node "$SRV" @factory/cli
  run droid env HOME="$H" timeout -k 5 "$T" "$BIN/droid" exec "reply hi"
}

# Each CLI's settings and flags, so a new opt-in feature shows as a diff even when no changelog names it.
# A failed, empty or oversized run keeps the last snapshot
settings() {
  mkdir -p "$WORK/settings"
  snap claude "$BIN/claude" --help
  snap copilot "$BIN/copilot" help config
  snap codex "$BIN/codex" --help
  snap opencode "$BIN/opencode" --help
  snap droid "$BIN/droid" --help
}

snap() {
  local name=$1 h ok size; shift; h=$(home "settings-$name")
  env -i PATH="$PATH" HOME="$h" timeout -k 5 60 "$@" < /dev/null 2> /dev/null | head -c 200001 > "$h/settings.txt" && ok=0 || ok=$?
  size=$(wc -c < "$h/settings.txt")
  if [ "$ok" = 0 ] && [ "$size" -gt 0 ] && [ "$size" -le 200000 ]; then mv "$h/settings.txt" "$WORK/settings/$name.txt"; fi
}

# Every file under /all was written by package code: each step is time-limited, so a FIFO cannot hang it
report() {
  timeout -k 5 60 node /probe/settings.mjs /all/settings/settings /res/cli-settings.json || echo "settings snapshot failed; handshake results still follow" >&2
  timeout -k 5 60 node /probe/merge.mjs /all /tmp/probe.log
  timeout -k 5 60 node /probe/report.mjs /tmp/probe.log "$INST/clients" /res/results.json
}

case "${1:-}" in
  install|claude|codex|antigravity|opencode|droid|copilot|settings|report) "$1" ;;
  *) echo "usage: inside.sh install|claude|codex|antigravity|opencode|droid|copilot|settings|report" >&2; exit 2 ;;
esac
