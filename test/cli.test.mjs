import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const bin = path.join(repo, 'bin', 'skilltrace.mjs');
const fixtures = path.join(here, 'fixtures');

function run(args) {
  return spawnSync(process.execPath, [bin, ...args], { cwd: repo, encoding: 'utf8' });
}

test('scan --json returns candidates and redacts step details', () => {
  const result = run(['scan', fixtures, '--json']);
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.stats.candidates, 1);
  assert.match(data.clusters[0].id, /^wf-/);
  assert.ok(data.clusters[0].sessions >= 2);
  assert.doesNotMatch(result.stdout, /ghp_/);
  assert.doesNotMatch(result.stdout, /\/root/);
});

test('scan hides prompt text unless include-prompts is set', () => {
  const hidden = run(['scan', fixtures, '--json']);
  assert.equal(hidden.status, 0, hidden.stderr);
  const hiddenData = JSON.parse(hidden.stdout);
  assert.doesNotMatch(hiddenData.clusters[0].title, /Fix the failing auth test/);
  assert.deepEqual(hiddenData.clusters[0].keywords, []);

  const shown = run(['scan', fixtures, '--json', '--include-prompts']);
  assert.equal(shown.status, 0, shown.stderr);
  const shownData = JSON.parse(shown.stdout);
  assert.match(shownData.clusters[0].title, /Fix the failing auth test/);
});

test('scan --markdown renders a table', () => {
  const result = run(['scan', fixtures, '--markdown']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^# skilltrace scan/m);
  assert.match(result.stdout, /\| # \| id \| sessions \|/);
});

test('draft writes a skill directory from a cluster id', () => {
  const scan = run(['scan', fixtures, '--json']);
  const id = JSON.parse(scan.stdout).clusters[0].id;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skilltrace-cli-'));
  const out = path.join(tmp, 'draft');
  const result = run(['draft', id, fixtures, '--out', out, '--name', 'fix-auth-test']);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(path.join(out, 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(out, 'references', 'evidence.md')));
});

test('sources lists detected formats', () => {
  const result = run(['sources', fixtures]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /dsh/);
  assert.match(result.stdout, /claude/);
  assert.match(result.stdout, /codex/);
});

test('unknown options fail with a helpful message', () => {
  const result = run(['scan', fixtures, '--nope']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown option/);
});

test('--version prints the package version', () => {
  const result = run(['--version']);
  assert.equal(result.status, 0);
  assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+$/);
});
