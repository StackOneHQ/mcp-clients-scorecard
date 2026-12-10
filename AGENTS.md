# Agent instructions

Instructions for coding agents (Claude Code, Codex, Copilot and others) working in this repository. People should read [CONTRIBUTING.md](CONTRIBUTING.md) for the data rules.

## Generated files

`data/` is the source of truth. These files are generated from it and must never be edited by hand:

- the marked sections of `README.md`
- `EVIDENCE.md`
- `data/history/<as_of>.json`
- `assets/badges/*.svg`
- the four charts `assets/tiers.png`, `assets/matrix.png`, `assets/history-features.png` and `assets/history-clients.png`, and the website share cards `assets/og/*.png`, with their hashes in `assets/images.json`

To change a chart, change `data/` or the templates in `render/images.mjs` (share cards: `render/site.mjs`), then rebuild.

## After any change to data/ or render/

1. Run `npm ci` once, then `npm run build`. It needs Chrome to draw the charts. The build looks for `CHROME_PATH`, then `google-chrome`, `chromium` and the Chrome that `agent-browser` installs under `~/.agent-browser/browsers/`. If none is found, install one (`npx @puppeteer/browsers install chrome@stable`) and set `CHROME_PATH` to it.
2. Run `npm run check`. It must print `images up to date`. It fails when a chart is stale, for example after a build with `--no-images`.
3. Look at every PNG that changed before you commit it, to catch overlapping labels or a broken layout.
4. Commit the regenerated files in the same commit as the data or template change.

Only use `npm run build -- --no-images` when no Chrome can be installed. It warns which charts it left stale. Say so in the pull request: the build workflow redraws the charts and commits them to the branch after you push, so wait for that commit and pull it before you push again. On a fork the workflow only runs if Actions is enabled there; otherwise a maintainer has to rebuild the charts.

## Writing evidence and site copy

Every claim on the site is backed by a cell's `source` and `evidence`, and the client pages show the whole evidence in a proof panel. Write `evidence` as structured Markdown, never as one long run-on sentence:

- open with the verdict in one sentence (a card shows only that line, unless the cell has a plain `summary`: see [data/README.md#writing-summary](data/README.md#writing-summary)),
- when there are two or more supporting facts, put each in its own `- ` bullet (one fact stays a second sentence, never a one-item list),
- **bold** the one or two facts that decide the value, *italic* for a caveat word, `code` for env vars, flags, settings keys, method and extension ids.

The full rules and an example are in [data/README.md#writing-evidence](data/README.md#writing-evidence). `render/evidence.mjs` renders the subset; anything else (headings, tables, HTML) shows as plain text. Page copy in `render/site.mjs` follows the same habit: short sentences, lists for parallel items, bold for the one fact a reader must not miss. No em or en dashes anywhere.

## Keeping the feature pages current

Each feature page shows who supports the feature today, its adoption over time, early and late adopters and its recent changes. Everything comes from `data/`, so the weekly refresh keeps it current by keeping the data complete:

- **Date every upgrade.** A cell that moves to `y` or `p` gets a `since` block for the first release that shipped it ([CONTRIBUTING.md](CONTRIBUTING.md#changing-a-cell)). Without one the client sits under No release date yet and joins the chart only at today. A feature with no dated supporter at all has no chart: its supporters show under Supports it, and its milestones only under Recent changes and in the changelog.
- **Backfill old cells.** Each refresh dates some supporting cells that still have no `since`, starting with the feature that has the most of them, and reports how many remain per feature.
- **Record feature news.** When a feature itself moves (a SEP goes Final, a draft is released, a part leaves the core spec for an extension), add a `milestones` entry to it in `data/features.yaml` with its `date`, a one-line plain-text `event` and an https `source` ([data/README.md](data/README.md)). Its first date stays in `spec_date`, and each milestone is dated after `spec_date` and after the one before it.
- **Check the pages after the build.** On a feature page that changed this run, the chart has one point per dated supporter, the adoption numbers match the table, and this run's changes lead Recent changes.

## CI

- `.github/workflows/build.yml` runs on every push, `main` included. Its `build` job rebuilds the tables and badges, redraws with Chrome any chart whose HTML changed, and runs `npm run check` and `npm test`, with a read-only token. When those pass, the `commit` job, which runs no repository code, commits the regenerated files back to the branch with the write token.
- Deploys are not in GitHub Actions: Cloudflare Workers Builds runs `npm ci && npm run site` and `npx wrangler deploy` on every push to `main` (README.md#website). That build has no Chrome, which is why the share cards are committed. On `main`, the `live` job in `build.yml` then checks that https://mcpclients.dev/version.json reports the commit the `commit` job pushed (or found up to date), or a newer one. A 403 from the zone's bot protection falls back to the same Worker on workers.dev (`WORKER_URL` in `build.yml`); any other failure fails the job.
- `.github/workflows/check.yml` runs `npm run check` and `npm test` on pull requests. A pull request with stale charts fails it.
- `.github/workflows/automerge.yml` squash-merges a weekly refresh pull request (branch `data/refresh-YYYY-MM-DD`) only when `s2d2-agent[bot]` opened it, s2d2 itself added the `automerge` label, it changes only data YAML and JSON, the generated charts, badges, share cards and logos in `assets/`, `methodology/*.md`, `README.md` and `EVIDENCE.md`, s2d2's newest review on the PR is a comment starting `s2d2 verified` on the head commit, every check on the head commit is green and no review thread is open. It reads and merges through the API and never runs code from the branch. Every other pull request waits for a person.

## Other commands

- `npm run site` builds the website into `dist/` (never committed). It reads `data/` and the generated charts, so run `npm run build` first. It needs no Chrome. `worker/index.js` serves `dist/` and sets the security headers, including the Content-Security-Policy (Cloudflare skips `_headers` once a Worker runs first). It also hands `/mcp`, `/mcp/server-card` and `/.well-known/ai-catalog.json` to `worker/mcp.js`, the read-only MCP server, which answers from `data.json`, so it needs no change when the data changes. Add a tool there only for a question the site already answers, and keep every tool read-only. Page templates live in `render/site.mjs` (the interactive adoption timelines in `render/timeline.mjs`: the home page's, each client's and each feature's, drawn as SVG from the `since` dates and the features' `spec_date` on every build (a feature page's chart also marks the feature's `milestones`), so they need no Chrome and no committed image; a feature page's adoption numbers and its early and late list come from the same dates, so dating cells is what keeps them current), the styles in `render/site/style.css` and the browser script (search palette, filters, compare, matrix sorting) in `render/site/app.js`. Keep every style and script in those two files: the site's Content-Security-Policy blocks inline styles and scripts (JSON-LD is data and is fine). Fonts are self-hosted in `assets/fonts/`. Filters, compare and the palette must stay additions on top of server-rendered HTML, so every page still works without JavaScript.
- `npm test` runs the probe and benchmark unit tests and the website build tests.
- `npm run build -- --all-images` redraws every chart, not only the ones whose HTML changed. Use it when something outside the HTML changed, such as the web font or the Chrome version.
