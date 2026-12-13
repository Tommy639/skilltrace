# Clustering, scoring and redaction

## Normalization

Each tool call becomes a stable signature:

| Tool | Signature |
| --- | --- |
| bash / shell / exec_command | `bash:<command head>`, with a second word for git, npm, pnpm, cargo, docker, kubectl and similar tools |
| read / write / edit | `read`, `write`, `edit` |
| grep / search | `grep` |
| skill | `skill:<name>` |
| web fetch / browse | `web_fetch` |
| ask / question | `ask` |
| job / background | `job` |
| subagent / agent | `agent` |
| phone and other MCP tools | `mcp:<action>` |
| dsh execute | expanded into its inner `tools.<name>(` calls when possible |

Intent keywords come from English tokens of three or more characters, minus a stop-word list, plus CJK bigrams. The top 24 keywords are kept.

## Similarity

For two episodes:

- `set` is the Jaccard overlap of their step signatures.
- `order` is the longest common subsequence of their ordered step lists divided by the longer list.
- `keywords` is the Jaccard overlap of their intent keywords.
- `score = 0.4 * set + 0.2 * order + 0.4 * keywords`.

The score is zero when there is no shared step, when both sides have keywords but share none, or when the ordered sequence is identical but keyword overlap is below 0.2. That last guard stops unrelated tasks that happen to run `mkdir -> write -> python3`.

Episodes are joined with union-find at a default threshold of 0.55. A pair where either side has fewer than four distinct steps uses 0.65. A group then needs at least `--min-sessions` distinct sessions (default 2) and a cohesion of at least the threshold, or 0.65 for short groups.

## Ranking

`score = 100 * (0.35 * min(1, sessions / 4) + 0.30 * successRate + 0.20 * cohesion + 0.15 * recency)`

Recency is `exp(-daysSinceLastSeen / 30)`. The score is a triage aid, not a quality guarantee.

## Redaction

Before output, skilltrace replaces common secret shapes: GitHub and npm tokens, `sk-` keys, AWS access keys, Slack tokens, JWTs, `key=value` credentials, bearer headers, credentials in URLs, emails, mainland China phone numbers, IPv4 addresses, long hex strings, and home directories (`/root`, `/home/<user>`, `/Users/<user>`) with `~`. Replacements look like `[redacted-token]` or `[redacted-email]`.

Redaction is pattern-based and best-effort. It does not reliably catch names, addresses, customer records, student information or unusual secret formats.

## Privacy default

Drafts omit verbatim prompt text by default. The Workflow section still contains redacted commands, paths and error text because that is the useful evidence. Scan titles and keywords are prompt-free as well. Pass `--include-prompts` to add redacted request text to scan output, "When to use", the example and the evidence file; review the result before sharing.

## Limits

- Short generic workflows are the main false-positive source; the short-workflow thresholds reduce but do not eliminate them.
- Episodes are turn-level. A workflow split across turns is not reassembled.
- Nested dsh `execute` code is parsed heuristically; unusual quoting can lose a step or truncate a command.
- No semantic model is used. Two differently worded requests for the same task may not cluster.
