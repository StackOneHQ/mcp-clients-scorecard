#!/usr/bin/env bash
# Run each CLI in probe/clients.json and Antigravity CLI against server.cjs, each phase in a throwaway container (inside.sh), and write
# probe/results.json and data/cli-settings.json. Why the containers: methodology/PROBE.md#what-it-is-allowed-to-run. Logs: $PROBE_OUT/<client>.out
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
IMAGE=node:22-bookworm@sha256:452a97b71465cc1dfb61eddf8e5f3b6f156bab7de21f37d25d8a61eaccc24844
docker info > /dev/null 2>&1 || { echo "The probe runs every CLI in Docker: start a Docker daemon first (DOCKER_HOST is read as usual)." >&2; exit 1; }
# Every mount source is a folder made here that no container can write the parent of, so none can be swapped for a symlink Docker would follow
INST=$(mktemp -d) WORK=$(mktemp -d) RES=$(mktemp -d)
OUT=${PROBE_OUT:-$(mktemp -d)}
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
# Keep only plain files in the logs, which package code wrote (a symlink could point at a file here); the containers write as root
cleanup() {
  find "$OUT" -mindepth 1 ! -type f ! -type d -delete
  rm -rf "$INST" "$WORK" "$RES" 2> /dev/null || docker run --rm -v "$INST:/i" -v "$WORK:/w" "$IMAGE" sh -c "rm -rf /i/* /w/*"
}
trap cleanup EXIT

# Host networking, since some sandboxes have no bridge network; --init so a CLI's background server dies with the container
box() {
  docker run --rm --init --network=host -v "$HERE:/probe:ro" -v "$OUT:/out" \
    -e PROBE_TIMEOUT -e PROBE_MIN_AGE_HOURS "$@"
}
box -v "$INST:/inst" "$IMAGE" bash /probe/inside.sh install
# One container per CLI, with the installed CLIs read-only and a scratch folder (home, probe log) of its own
phase() { mkdir "$WORK/$1"; box -v "$INST:/inst:ro" -v "$WORK/$1:/work" "${@:2}" "$IMAGE" bash /probe/inside.sh "$1"; }
for p in claude codex antigravity opencode droid settings; do phase "$p"; done
# Copilot CLI starts no MCP server without a GitHub token. It gets PROBE_COPILOT_TOKEN only, never this shell's own
COPILOT_GITHUB_TOKEN=${PROBE_COPILOT_TOKEN:-} phase copilot -e COPILOT_GITHUB_TOKEN

# This machine never reads /work or /inst: a container with no network writes the results to a folder no package code saw
[ ! -f "$HERE/../data/cli-settings.json" ] || cp "$HERE/../data/cli-settings.json" "$RES/"
docker run --rm --network=none -v "$HERE:/probe:ro" -v "$INST:/inst:ro" -v "$WORK:/all:ro" -v "$RES:/res" "$IMAGE" bash /probe/inside.sh report
cp "$RES/results.json" "$HERE/results.json"
[ ! -f "$RES/cli-settings.json" ] || cp "$RES/cli-settings.json" "$HERE/../data/cli-settings.json"
echo "client output: $OUT"
