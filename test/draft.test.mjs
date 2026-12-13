import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEpisodes } from '../src/sources.mjs';
import { clusterEpisodes } from '../src/cluster.mjs';
import { renderSkill, draftSkill } from '../src/draft.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, 'fixtures');

function fixtureCluster() {
  const loaded = loadEpisodes([path.join(fixtures, 'dsh')]);
  return clusterEpisodes(loaded.episodes)[0];
}

test('renders a reviewable SKILL.md without raw secrets or home paths', () => {
  const cluster = fixtureCluster();
  const { markdown, name } = renderSkill(cluster, { name: 'fix-auth-test' });
  assert.equal(name, 'fix-auth-test');
  assert.match(markdown, /^---\nname: fix-auth-test/m);
  assert.match(markdown, /## Workflow/);
  assert.match(markdown, /## Verify/);
  assert.match(markdown, /## When not to use/);
  assert.match(markdown, /\[references\/evidence\.md\]\(references\/evidence\.md\)/);
  assert.doesNotMatch(markdown, /ghp_/);
  assert.doesNotMatch(markdown, /\/root/);
  assert.match(markdown, /\[redacted/);
  assert.ok((markdown.match(/npm test/g) || []).length >= 2);
});

test('omits verbatim prompts unless includePrompts is set', () => {
  const cluster = fixtureCluster();
  const hidden = renderSkill(cluster, { name: 'fix-auth-test' }).markdown;
  assert.doesNotMatch(hidden, /Fix the failing auth test/);
  assert.match(hidden, /--include-prompts/);
  const shown = renderSkill(cluster, { name: 'fix-auth-test', includePrompts: true }).markdown;
  assert.match(shown, /Fix the failing auth test/);
});

test('writes SKILL.md and redacted evidence files', () => {
  const cluster = fixtureCluster();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skilltrace-'));
  const out = path.join(tmp, 'draft');
  const result = draftSkill(cluster, { out, name: 'fix-auth-test' });
  assert.ok(fs.existsSync(result.file));
  assert.ok(fs.existsSync(result.evidence));
  assert.doesNotMatch(fs.readFileSync(result.file, 'utf8'), /ghp_/);
  assert.doesNotMatch(fs.readFileSync(result.evidence, 'utf8'), /ghp_/);
  assert.throws(() => draftSkill(cluster, { out, name: 'fix-auth-test' }), /already exists/);
});
