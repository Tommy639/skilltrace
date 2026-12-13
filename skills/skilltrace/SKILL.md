---
name: skilltrace
description: Use when repeated agent sessions should become a reusable SKILL.md draft. Mines local dsh, Claude Code, Codex and generic JSONL transcripts, clusters similar successful turns, and emits a redacted workflow with evidence. Trigger on "turn my session logs into a skill", "mine my agent logs", "find my repeated workflows", "what do I keep doing", or skilltrace.
license: MIT
---

# skilltrace

skilltrace reads local agent transcripts and finds the same multi-step workflow succeeding in two or more sessions. It writes a reviewable SKILL.md draft plus a redacted evidence file. It is a drafting tool, not an auto-publisher: a human reviews commands, paths and safety notes before committing anything.

## When to use

- You repeat a build, test, release or content workflow across sessions and want a first draft.
- You want to see which commands actually ran, with session-level evidence instead of memory.
- You are writing a skill and need realistic verification steps and pitfalls.

## When not to use

- Do not use it on someone else's logs without permission.
- Do not treat a draft as policy; short generic tool chains can cluster for the wrong reason.
- Do not publish credentials, customer text or personal prompts; redaction is best-effort.

## Quick start

~~~bash
# scan the default local sources
node bin/skilltrace.mjs scan

# scan explicit folders and inspect machine-readable output
node bin/skilltrace.mjs scan ~/.claude/projects --json --top 5

# write a draft for one candidate
node bin/skilltrace.mjs draft wf-abc123 --name deploy-check --out skills/deploy-check

# include redacted prompt text only after reviewing the privacy tradeoff
node bin/skilltrace.mjs draft wf-abc123 --include-prompts
~~~

Default sources are `~/.dsh/sessions`, `~/.claude/projects` and `~/.codex/sessions`. Use `--source` to limit a scan, and `sources` to print what was detected.

## Example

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

That fixture produces two sessions of the same edit-test-commit-push workflow. The generated draft contains a Workflow section, a Verify section, pitfalls and an evidence table; it omits prompt text unless `--include-prompts` is set.

## Review checklist

- Run the workflow once in a scratch branch, container or sandbox.
- Replace `~` paths and project-specific names before sharing.
- Remove publish, deploy, delete and credential commands unless the skill truly needs them.
- Add a license and keep a real "When not to use" section.
- Run skillcheck or another linter on the draft before committing.

## How it works

1. Parse one episode per user turn from dsh, Claude Code, Codex or generic JSONL.
2. Normalize tool calls into stable signatures such as `bash:npm test`, `read`, `edit` and `mcp:open`.
3. Cluster episodes with shared steps, step order and intent keywords; require at least two distinct sessions.
4. Pick a representative episode and render the workflow, verification commands, pitfalls and evidence.
5. Redact tokens, credentials, emails, phone numbers, IPs and home paths before writing files.

## Limits

- Clustering is heuristic; false positives remain possible, especially for short generic tool chains.
- One long session is not enough evidence; the default minimum is two distinct sessions.
- Granularity is turn-level. Nested calls inside a dsh `execute` block are expanded on a best-effort basis.
- Redaction is pattern-based; names, customer data and unusual secrets can survive. Review before sharing.
- No LLM is required. Optional semantic summaries are future work.
- Compressed `.zstd` sessions need Node with zstd support or an external `zstd` binary; older runtimes skip them with a warning.

## Verification

~~~bash
node --test
node bin/skilltrace.mjs scan test/fixtures --no-color
node bin/skilltrace.mjs draft <cluster-id> test/fixtures --out /tmp/skilltrace-draft
~~~

Expected: all tests pass, the fixture scan returns one candidate, and the generated draft has a Workflow section with no raw token.

## References

- [Session formats and paths](references/sessions.md)
- [Clustering, scoring and redaction](references/algorithm.md)