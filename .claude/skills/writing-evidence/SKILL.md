---
name: writing-evidence
description: How to write the evidence field of a data/clients/*.yaml cell, and any copy on the scorecard site, as readable Markdown. Use when adding a client, changing a cell, running the weekly refresh or editing page text in render/site.mjs.
---

# Writing evidence

The canonical rules are in [data/README.md#writing-evidence](../../../data/README.md#writing-evidence); this is the short form.

Every value on the scorecard is backed by a `source` URL and an `evidence` text. Cards show the first sentence of `evidence` (unless the cell has a `summary`, below) and the whole text sits behind a proof panel or Evidence disclosure, so the text has to scan.

1. **Verdict first.** One sentence, ideally under 25 words, saying what the source shows and why that gives the value. A source prefix helps when it fits: `Docs:`, `Live probe of 2.1.325:`, `Changelog 1.102:`.
2. **One fact per bullet.** Supporting facts go in `- ` bullets after a blank line. A single supporting fact is a second sentence in the same paragraph, never a one-item list.
3. **Bold the deciding fact**: the version, the setting, **off by default**, **still open**. One or two per cell.
4. **`code` for identifiers**: env vars, flags, settings keys, commands, method, capability and extension ids, file and package names.
5. *Italic* (with `*`, never `_`) for a caveat word or a doc title. `[text](https://...)` for a second source.
6. Multi-line text uses `evidence: |-`. No headings, tables or HTML. No em or en dashes.

```yaml
code_mode:
  evidence: |-
    Docs: Code Mode ships **experimental and off by default**.

    - Turned on with `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1`; needs **v2.1.323** or later.
    - The 2.1.325 bundle still refuses it when the server-side gate "isn't open to your account yet".
```

A cell can also carry `summary`: one plain sentence (no Markdown, no identifiers, 160 characters at most) that feature and client page cards show in place of the opening sentence, written only from facts already in `evidence`. Set `summary_for` to the cell's value: the check fails when the value changes and the summary was not rewritten. Reread it whenever the evidence changes too. Rules: [data/README.md#writing-summary](../../../data/README.md#writing-summary).

The full field reference is [data/README.md#writing-evidence](../../../data/README.md#writing-evidence) and the renderer is `render/evidence.mjs`. After editing, run `npm run build`, `npm run check` and `npm test`, then open the client page and click **See the proof** to read it as a visitor will.
