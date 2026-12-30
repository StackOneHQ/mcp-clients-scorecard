# Rubric

Tiers come from three numbers. The rules below are the same ones in `rubricTier` in [render/data.mjs](../render/data.mjs), so the build can tell when the data moves a client.

## Feature score

Each of the twelve feature columns (everything except the spec version) scores 1 for yes, 0.5 for partial and 0 for no or not applicable. The maximum is 12.

## Overdue features

A spec feature becomes **due** two months after it entered the MCP spec or became an official extension. From then on, a client marked no on it loses 0.5 points instead of scoring 0. The score never goes below 0.

| | Points |
| --- | --- |
| Yes | 1 |
| Partial | 0.5 |
| No, feature not yet due | 0 |
| Not applicable (MCP Apps in a terminal CLI) | 0 |
| No, feature due | -0.5 |

- **The date is `spec_date`** in [data/features.yaml](../data/features.yaml): when the feature entered the spec, or when its extension became official. A `spec_date` whose `spec_event` names a draft dates a draft, so that feature is not due until the date moves to the official release. A spec column with no `spec_date` (Live tool lists) has been in the spec since its first release, so it is always due.
- **Only spec features are due.** Code mode, Tool search, Admin policy and Project trust are client designs outside the spec (`kind: harness`), so lacking them costs nothing beyond the point.
- **Partial support is never penalised.** Shipping a feature behind a flag counts as starting.
- **Each client page says what it lost.** The tier explanation lists the due features the client lacks and the points they cost, and the changelog names the features that became due in a week a client moved.

Today the due columns are MCP Apps, Tasks, Skills, CIMD, ID-JAG, Elicitation and Live tool lists. Events (official Beta on 2026-11-19) becomes due on 2027-01-19.

The rule is `DUE_MONTHS`, `OVERDUE_PENALTY` and `dueColumns` in [render/data.mjs](../render/data.mjs). It took effect on 2026-12-08: history snapshots before that date are scored without it, so the changelog explains older moves as the rubric scored them at the time.

## Spec grade

The newest protocol version the client negotiates, compared with the list in `spec_versions` in [data/meta.yaml](../data/meta.yaml):

| Grade | Meaning |
| --- | --- |
| Current | The newest spec version |
| One behind | The version before it |
| Older | Anything older |
| Not published | Hosted clients that do not say which version they speak |

When a new spec version ships, add it to the front of `spec_versions` and every client moves down a grade until it catches up.

## MCP bugs fixed

Issues closed as completed, divided by issues minus those closed as duplicates. Only issues opened since the current spec was released (`bug_window_start`) count, and only those with "mcp" in the title, except for trackers that are only about MCP. Below 20 issues the rate is not shown, and clients without a public tracker show none.

The rate is coloured green at 40% or more, amber from 15%, and red below 15%. It is a measure of how a team responds to MCP reports, not of how many bugs a client has: a popular client gets more reports.

## Tier rules

Applied in order. The first rule that matches sets the tier.

1. **D** if the client is no longer maintained, or scores 1 or less on an older spec.
2. **S** if it scores at least 60% of the feature columns on the current spec or one behind: 7.5 or more with today's twelve columns. The bar rises when a column is added.
3. **C** if it scores 3 or more on an older spec and fixes under 15% of its MCP issues.
4. **B** if it scores 3 or more but publishes neither a spec version nor a tracker.
5. **A** if it scores 3 or more.
6. **B** if it scores 2 or more.
7. **C** for everything else.

Every client page answers "Why is this client in this tier?" with the rule that matched and each single change that would lift it a tier. The site works both out by running the same rules again, so the answer changes when the data does.

## Why these rules

The board answers one question: which clients can a server author count on for MCP today. Each rule serves that question.

- **Every feature column counts the same.** Weighting MCP Apps above Elicitation would be our opinion, and readers could not check it. A flat point per column, half for partial support, is a sum anyone can redo from the matrix.
- **A feature the spec has had for two months costs points to skip.** Without it, a client that ignores every new feature loses nothing but the point it never had, and keeps its tier while the rest of the field moves on. Two months is enough for a client to ship a first version or put it behind a flag, which already scores 0.5. The penalty is half a point, the value of partial support, so lacking a due feature costs as much as shipping it behind a flag earns. Few clients ship Tasks, Skills or ID-JAG yet, so the rule moved 16 clients down a tier when it took effect, Copilot CLI and opencode out of S among them.
- **The spec version is a gate, not a point.** It is the version a server agrees in the handshake, so it decides what a server can rely on, whatever features the client lists. A client on an older spec, or one that publishes no version, cannot reach S however many features it has.
- **S allows one version behind.** New spec versions have shipped three to eight months apart (see `spec_versions`), and clients take weeks or months to catch up. If S required the current version only, S would be empty for a while after each release, which says more about the release date than about the clients.
- **S is a share of the columns, not a count.** S should mean the client supports most of what MCP offers. A fixed count gets easier every time a column is added: the old bar of 5 out of 8 became 5 out of 10 when Live tool lists and Skills were added. At 60%, the bar rises with each new column.
- **A starts at 3 points.** Three points means a client goes beyond connecting and calling tools: it ships several of the newer features. Below that, B (2 points or more) and C (under 2) separate clients that cover some of the spec from those that cover almost none.
- **The fix rate only matters on an older spec.** A popular client gets more MCP reports, so a low rate on its own would punish popularity. A client two or more versions behind that also fixes under 15% of its MCP reports is not keeping up, so a client with 3 points or more in that position is C instead of A. One version behind is exempt, like it is for S.
- **Unverifiable clients cap at B.** A client that publishes neither its spec version nor an issue tracker gives readers nothing to check a high score against, so it can rank no higher than B.
- **Unmaintained clients are D.** A client nobody updates falls further behind with every spec release, whatever it supports today. A client that scores 1 or less on an older spec is D for the same reason: it is already too far behind to rely on.

What the rubric leaves out on purpose: how popular a client is, how good its model is, and how its interface looks. None of these tell a server author what will work.

The 60% S rule was chosen on 2026-11-27 out of three options ([#23](https://github.com/StackOneHQ/mcp-clients-scorecard/pull/23)). The weekly refresh reviews the ranking each run and proposes rule changes in its pull request. It never changes a rule on its own.

## Exceptions

A client can sit in a tier the rubric does not give it only with a `tier_note` in its file in [data/clients/](../data/clients/). The build fails on any other mismatch. No client has one today.
