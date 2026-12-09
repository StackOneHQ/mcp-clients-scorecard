# Live probe

The probe checks which protocol version a CLI really sends, and which capabilities it declares in its handshake, rather than what its docs say. It fills the spec version cell for the CLIs, and is live evidence for the cells whose method is `probe`.

## What it runs

[probe/run.sh](../probe/run.sh) installs each CLI at its latest release (npm, or the vendor installer manifest for Antigravity CLI) into a temporary directory, gives each one an empty `HOME` so no local config leaks in, and points it at [probe/server.cjs](../probe/server.cjs). The server is a one-tool MCP server built on the official SDK (`@modelcontextprotocol/server`). It answers both the 2026-07-28 `server/discover` handshake and the older `initialize`, and logs every request it receives, the client capabilities each one carries, and the reply it sends to each handshake. It also adds a tool mid-session: once after it answers the first `tools/list`, and once more for the first `subscriptions/listen` stream that asks for tool changes, so a 2026-07-28 client that opens the stream after its first list still gets a change notice. And it declares the Skills extension (`io.modelcontextprotocol/skills`) and serves one skill through `skills/list` and `skills/get`, so a client that loads skills from servers shows it by calling them.

| Client | Package | How it is started |
| --- | --- | --- |
| Claude Code | `@anthropic-ai/claude-code` | `claude -p` with `--mcp-config` |
| Copilot CLI | `@github/copilot` | `copilot -p` with `--additional-mcp-config` |
| Codex | `@openai/codex` | `codex exec` with the server set through `-c` |
| opencode | `opencode-ai` | `opencode mcp list` |
| Droid | `@factory/cli` | `droid mcp add`, then `droid exec` |
| Copilot CLI, experimental | `@github/copilot` | the same, with `--experimental`, which turns on features before they ship by default |
| Antigravity CLI | not on npm: the build named in its installer manifest, sha512 checked | `antigravity -p` (the binary the `agy` installer names) with the server in `~/.gemini/config/mcp_config.json`; it connects before sign-in |

A run listed in `VARIANTS` in report.mjs starts a client a second time with an experimental or opt-in switch, under its own label. Today that is Copilot CLI with `--experimental` (`@github/copilot --experimental`); add a variant when another CLI gains such a switch. A feature that shows up only in that run is `p`.

[probe/report.mjs](../probe/report.mjs) turns the log into `probe/results.json`: per run label, the installed version, the versions it asked for, and the version the server agreed. On the `initialize` path, a client that asks for a version the probe server does not support, then sends `notifications/initialized` on the older version the server offers, is recorded under `accepted_downgrade`: use the version it asked for, not the one it accepted. A `server/discover` client sends its version on every later request, so a switch to an older version shows up in its requested list instead. It exits 1 when no client completed a handshake.

The same report records what each client declares, under two fields per package:

- `capabilities`: the raw capabilities object, `extensions` and `experimental` included. On `initialize` it is `params.capabilities`. On the 2026-07-28 path there is no handshake, so it is read from `_meta["io.modelcontextprotocol/clientCapabilities"]`, which the client sends on `server/discover` and on every later request. It is `null` when no request carried one.
- `declares`: booleans derived from it: `elicitation_form`, `elicitation_url`, `tasks`, `apps`, `skills`, `roots` and `sampling`. A bare `elicitation: {}` counts as form only, which is what it meant before the modes existed. `tasks` is true for `capabilities.tasks`, the `io.modelcontextprotocol/tasks` extension or `experimental.tasks`. `apps` is true for the `io.modelcontextprotocol/ui` extension (MCP Apps), `skills` for `io.modelcontextprotocol/skills`.

And what each client did with what the server offered:

- `calls`: every method the client sent, sorted.
- `uses.skills`: the client called `skills/list` or `skills/get`, so it loads skills from servers. Copilot CLI 1.0.123 does so only with `--experimental`.

The report also records `live_tools`, for the Live tool lists column:

- `notified`: the server sent `notifications/tools/list_changed`. Before 2026-07-28 every connected client gets it. From 2026-07-28 it goes only to a `subscriptions/listen` stream that asked for `toolsListChanged`.
- `listened`: the client opened such a stream. It is `null` below 2026-07-28, where no stream is needed.
- `relisted`: the client sent a fresh `tools/list` (not a request for a later page) to the same server process after the notice, which is how it picks up the new tool. Each log line carries the server's `pid`, so a client that restarts the server does not count.

Declared is not the same as working: a client can declare a capability and still handle it badly, and a capability that is absent here may exist in a session path the probe does not start. Check the per-client output in `PROBE_OUT` first: a CLI that needs sign-in or failed to install also gives no handshake.

## Reproducing it

```bash
npm run probe
# or, keeping the per-client output:
PROBE_OUT=/tmp/probe-out PROBE_TIMEOUT=120 bash probe/run.sh
```

Some clients send the handshake before they check credentials. Others need a signed-in account or an API key in the environment (for example `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`) before they start MCP servers. Each client's output goes to `$PROBE_OUT/<client>.out`.

The same run saves each CLI's own list of settings and flags (`copilot help config`, `--help` for the others) to `data/cli-settings.json`, which is committed. A new setting shows up as a diff in the weekly refresh, even when no changelog names it.

`probe/results.json` is not committed. Copy the result into the client's `protocol` cell, with the version you probed in `version_checked` and today's date in `checked`.

## Limits

- Only the CLIs in the table are probed: the ones on npm, plus Antigravity CLI from its installer manifest (linux x64 only). Pi, Continue and the apps and IDEs are checked from source and docs.
- Antigravity CLI is a closed binary, so it runs with an empty environment (only `PATH` and `HOME`). If its download or checksum fails, the other clients still run, and its entry in the results has no version and `connected: false`.
- The probe sees the handshake, the methods a client calls without a prompt (skills), and tool list changes. It does not run tasks or elicitation, or a tool call written by the model (code mode), which are checked from source, docs and changelogs. Copilot CLI's code mode was tested by hand against this server; the result is in its [code mode cell](../data/clients/copilot-cli.yaml).
- opencode is started with `mcp list`, which connects with a minimal client. Its declared capabilities may differ from a real chat session, so treat an empty `declares` there as unconfirmed.
- Antigravity CLI connects its MCP servers before it asks to sign in, then waits for a login the probe never completes. It re-listed tools after the change notice in only 5 of 11 runs on 2026-11-27, so a single run says little either way.
- A CLI that stops at sign-in after the handshake (Claude Code, Droid) still shows what it declared, but later requests, such as a tool call, are not seen.
- A short run can end before the client relists, and `mcp list` lists tools once and exits, so `relisted: false` is unconfirmed rather than a no. A `relisted: true` shows the client fetched the list again, not that the model saw the new tool: a client that lists tools before every turn also passes, so check it against the client's source before you grade the cell.
