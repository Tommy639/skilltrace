# Session formats

skilltrace accepts `.jsonl`, `.ndjson`, `.json`, `.zstd` and `.zst` files. Compressed dsh sessions are decompressed with Node's built-in zstd support when available, otherwise with an external `zstd -dc`. If neither is available, the file is skipped with a warning.

## dsh

Default root: `~/.dsh/sessions`. A typical path is `<workspace-slug>/<session-id>/session.v4.jsonl.zstd`.

Records are JSON lines with `type`, `seq`, `time` and `data`. The parser uses:

- `session` for the id and creation time.
- `session/title` for the display title.
- `turn/start` and `turn/end`; the end reason is `completed`, `error` or `aborted`.
- `user/message` with text content blocks.
- `tool/call` with `name` and a JSON-string `arguments`.
- `tool/result` with `message.toolCallId`, `message.isError` and content.
- `assistant/message` for the final text.

One episode is produced per turn that contains at least one tool call. A completed turn counts as a success even if an intermediate command failed and was fixed. If no end event is present, success means no tool errors were recorded.

Nested `execute` calls: dsh can wrap several tool calls in one meta-tool. skilltrace scans the `code` or `script` argument for `tools.<name>(` patterns and extracts quoted `command`, `file_path`/`path` and `pattern`/`query` values. Each inner call becomes a step. The JavaScript body is never written to a draft.

## Claude Code

Default root: `~/.claude/projects`. Files are JSONL transcripts under one directory per project.

The parser starts an episode at each human `user` message with text. Assistant `tool_use` blocks become steps and matching `tool_result` blocks set their outcome. `summary` records supply a session title.

## Codex

Default root: `~/.codex/sessions`. The parser handles `session_meta`, `response_item` messages with a user role, and `function_call` / `function_call_output` pairs. One episode is produced per user message.

## Generic JSONL

Any JSONL file with tool-call records falls back to the generic parser. It recognizes common shapes such as `{"tool":"bash","arguments":{...}}`, `{"name":"read","input":{...}}`, user text records and result records with `ok` or `error` fields. Use `--source generic` when auto-detection is ambiguous.

## What is not read

skilltrace never reads environment files, shell history, browser data or repositories. It only reads the transcript paths you pass, or the default roots above. Drafts omit prompt text unless `--include-prompts` is set.
