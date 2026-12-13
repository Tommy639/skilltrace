# skilltrace

**Turn your agent sessions into skills you can reuse.**

[![CI](https://github.com/Tommy639/skilltrace/actions/workflows/ci.yml/badge.svg)](https://github.com/Tommy639/skilltrace/actions/workflows/ci.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D20-3c873a)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

You have already written the same build-test-fix workflow a dozen times. The commands, the failed attempts, the file that had to be edited first — all of it is sitting in your local agent transcripts. Hand-writing a skill from memory throws that evidence away.

**skilltrace** reads those transcripts, finds repeated successful workflows, and drafts a reviewable `SKILL.md` with a workflow, verification steps, pitfalls and a redacted evidence table.

- **Local-only.** No upload, no API key, no telemetry.
- **Evidence-backed.** Every draft cites the sessions it came from.
- **Privacy-first.** Prompt text is omitted by default; secrets and home paths are redacted.
- **No LLM required.** Deterministic parsing, clustering and rendering.

## Demo

~~~text
$ node bin/skilltrace.mjs scan test/fixtures --no-color
skilltrace 0.1.0
5 files · 5 sessions · 5 episodes · 1 candidates

#1 wf-c2ea6c5b  2 sessions  72/100  100% success
   Workflow: bash:git status → bash:npm test → read → edit → …
   bash:git status → bash:npm test → read → edit → bash:npm test → bash:git add → bash:git commit → ba…
   draft: skilltrace draft wf-c2ea6c5b

Review drafts before committing. Redaction is best-effort.
~~~

The draft is a normal skill:

~~~markdown
---
name: fix-auth-test
description: Use when a task involves: bash:git status → bash:npm test → read → edit → …. Reconstructed from 2 sessions (100% success).
---

# Recurring workflow: bash:git status → bash:npm test → read → edit → …

## Workflow
1. **bash:git status** — `git status --short`
2. **bash:npm test** — `npm test -- --runInBand`
3. **read** — `src/auth/session.js`
4. **edit** — `src/auth/session.js`
...

## Evidence
| Session | Source | Date | Steps | Outcome |
| --- | --- | --- | --- | --- |
| `sess-a` | dsh | 2026-02-10 | 8 | success |
| `sess-b` | dsh | 2026-02-12 | 8 | success |
~~~

No prompt text, no tokens, no home paths.

## Quick start

~~~bash
git clone https://github.com/Tommy639/skilltrace.git
cd skilltrace

# Node 20+ is enough for JSONL sources; Node 22.15+ also reads .zstd directly.
node --version

# Scan the default local sources
node bin/skilltrace.mjs scan

# Scan one source, machine-readable
node bin/skilltrace.mjs scan ~/.claude/projects --json --top 5

# Write a draft for one candidate
node bin/skilltrace.mjs draft wf-c2ea6c5b test/fixtures --name fix-auth-test

# Help
node bin/skilltrace.mjs --help
~~~

No build step and no dependencies. The package is not published to npm yet; run it from a clone.

## Supported sources

| Source | Default path | What is read |
| --- | --- | --- |
| dsh | `~/.dsh/sessions` | zstd-compressed or plain JSONL, session and turn events, tool calls/results, nested `execute` calls |
| Claude Code | `~/.claude/projects` | JSONL transcripts with `tool_use` / `tool_result` blocks |
| Codex | `~/.codex/sessions` | rollout JSONL with `function_call` and `function_call_output` |
| Generic | any path you pass | JSONL with common `tool` / `name` / `arguments` shapes |

Use `--source dsh`, `claude`, `codex` or `generic` to restrict parsing. `skilltrace sources [paths...]` prints what was detected without clustering.
## How it decides

1. **Parse** one episode per user turn that contains tool calls, and record whether the turn completed.
2. **Normalize** each call to a signature: `bash:npm test`, `read`, `edit`, `grep`, `skill:name`, `mcp:open`, and so on. Nested calls inside a dsh `execute` block are expanded on a best-effort basis.
3. **Cluster** episodes using 40% shared steps, 20% step order and 40% intent keywords. Identical tool sequences with unrelated intent are rejected, and workflows with fewer than four distinct steps need a higher threshold.
4. **Require evidence**: at least two distinct sessions, a cohesion gate, and a good success rate. A single long session is not enough.
5. **Draft** the representative workflow, verification commands, pitfalls, safety notes and an evidence table.

Ranking is `100 × (0.35 frequency + 0.30 success + 0.20 cohesion + 0.15 recency)`. The score is a triage aid, not a quality guarantee.

## Privacy model

- **Nothing leaves the machine.** There is no network code and no model call.
- **Prompts are omitted by default.** Drafts contain redacted commands, paths and error text, not what you asked the agent. Scan labels and keywords are prompt-free too.
- **Opt in to prompt text** with `--include-prompts`. The text is still redacted, but review it before sharing; prompts often contain personal or project context.
- **Pattern redaction** covers GitHub/npm tokens, `sk-` keys, AWS keys, Slack tokens, JWTs, `key=value` credentials, bearer headers, credentials in URLs, emails, mainland China phone numbers, IPv4 addresses, long hex strings and home directories.
- **Redaction is best-effort.** Names, customer records, student details and unusual secret formats can survive. Always read the draft before committing it.

The only files read are the transcript paths you pass, or the three default roots. Environment files, shell history and repositories are not scanned.

## CLI

~~~text
skilltrace scan [paths...] [options]     # find repeated workflows
skilltrace draft <id> [paths...]         # write a SKILL.md draft
skilltrace sources [paths...]            # show detected formats
skilltrace --version
~~~

Scan options:

| Flag | Default | Meaning |
| --- | --- | --- |
| `--source` | auto | only parse one of auto, dsh, claude, codex, generic |
| `--min-sessions` | 2 | distinct sessions required |
| `--threshold` | 0.55 | similarity threshold, 0..1 |
| `--include-failed` | off | include failed episodes |
| `--include-prompts` | off | show redacted prompt titles and keywords |
| `--top` | 10 | candidates to show |
| `--json` / `--markdown` | off | machine-readable or Markdown report |
| `--no-color` | off | disable ANSI color |

Draft options:

| Flag | Default | Meaning |
| --- | --- | --- |
| `--out` | `skills/<name>` | output directory |
| `--name` | derived | skill name |
| `--force` | off | overwrite an existing directory |
| `--include-prompts` | off | add redacted prompt text |

## Real-world check

The first version was tested against a real 17-session, 114-episode local dsh corpus. It surfaced a 3-session `mkdir → write → python3` cluster. Reading the evidence showed three unrelated content-generation tasks that happened to share generic tools. After adding a keyword floor and stricter short-workflow thresholds, that false positive disappeared; the default scan then found one 2-session candidate at 70/100.

That is the intended behavior: **fewer, evidence-backed drafts, not a feed of guesses.** The synthetic fixtures still produce one clean candidate at 72/100.

On a real 3-session content workflow, the generated draft scored **100/100 A+** under [skillcheck](https://github.com/Tommy639/skillcheck), and the default draft contained no raw prompt text, tokens, emails or home paths.

## What it is not

- Not an autonomous skill publisher. You review and commit.
- Not a semantic summarizer. A differently worded request for the same task may not cluster.
- Not a privacy scanner. Redaction is pattern-based; it cannot certify a transcript as safe.
- Not a replacement for tests. The draft records what happened, not what is correct.

## Limits

- Heuristic clustering can still produce false positives, especially for short generic tool chains.
- Episodes are turn-level; a workflow split across several turns is not reassembled.
- Nested dsh `execute` bodies are parsed heuristically and unusual quoting may lose a step.
- `.zstd` needs Node with built-in zstd support or an external `zstd` binary; otherwise the file is skipped with a warning.
- The source parsers target the formats above; unknown formats fall back to generic JSONL.

## Roadmap

- Optional LLM summarization for titles and "when to use" text, with the same evidence links.
- More local sources: OpenCode, Cursor and generic OpenTelemetry traces.
- A small eval harness that replays a drafted workflow in a scratch container.
- Better semantic intent matching without sending transcripts to a server.

## Development

~~~bash
node --test                       # 19 tests
node bin/skilltrace.mjs scan test/fixtures --no-color
node bin/skilltrace.mjs draft wf-c2ea6c5b test/fixtures --out /tmp/skilltrace-draft
~~~

The repo includes its own skill at [`skills/skilltrace/SKILL.md`](skills/skilltrace/SKILL.md), which scores 100/100 under skillcheck.

## License

MIT © 2026 Tommy639