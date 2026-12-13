import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEpisodes, readSessionFile, detectFormat, parseSession } from '../src/sources.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, 'fixtures');

test('parses dsh sessions into turns with success flags', () => {
  const loaded = loadEpisodes([path.join(fixtures, 'dsh')]);
  assert.equal(loaded.files.length, 3);
  assert.equal(loaded.episodes.length, 3);
  const byId = new Map(loaded.episodes.map((episode) => [episode.sessionId, episode]));
  assert.equal(byId.get('sess-a').success, true);
  assert.equal(byId.get('sess-b').success, true);
  assert.equal(byId.get('sess-c').success, true);
  assert.equal(byId.get('sess-a').steps.length, 8);
  assert.equal(byId.get('sess-a').errors.length, 1);
  assert.match(byId.get('sess-a').steps[0].sig, /^bash:git/);
});

test('parses Claude Code transcripts', () => {
  const file = path.join(fixtures, 'claude', 'session-1.jsonl');
  const loaded = readSessionFile(file);
  assert.equal(detectFormat(loaded.records), 'claude');
  const parsed = parseSession(loaded.records, file, 'claude');
  assert.equal(parsed.episodes.length, 1);
  const episode = parsed.episodes[0];
  assert.equal(episode.sessionId, 'claude-1');
  assert.equal(episode.success, true);
  assert.deepEqual(episode.steps.map((step) => step.sig), ['read', 'edit', 'bash:npm test']);
});

test('parses Codex rollout transcripts', () => {
  const file = path.join(fixtures, 'claude', 'codex-1.jsonl');
  const loaded = readSessionFile(file);
  assert.equal(detectFormat(loaded.records), 'codex');
  const parsed = parseSession(loaded.records, file, 'codex');
  assert.equal(parsed.episodes.length, 1);
  assert.equal(parsed.episodes[0].steps[0].sig, 'bash:ls');
});
