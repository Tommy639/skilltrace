import test from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../src/redact.mjs';

test('redacts tokens, credentials, emails, paths and devices', () => {
  const input = 'GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz123456 git push\nmail dev@example.com from /root/demo/src/auth.js password=hunter2 ip 192.168.1.10';
  const output = redact(input);
  assert.doesNotMatch(output, /ghp_/);
  assert.doesNotMatch(output, /dev@example\.com/);
  assert.doesNotMatch(output, /\/root/);
  assert.doesNotMatch(output, /hunter2/);
  assert.doesNotMatch(output, /192\.168\.1\.10/);
  assert.match(output, /\[redacted-token\]/);
  assert.match(output, /\[redacted-email\]/);
  assert.match(output, /~/);
});

test('keeps ordinary commands readable', () => {
  assert.equal(redact('npm test'), 'npm test');
  assert.equal(redact('git commit -m fix-auth-test'), 'git commit -m fix-auth-test');
});

test('truncates when asked', () => {
  const output = redact('word '.repeat(40), { maxLength: 20 });
  assert.ok(output.length <= 20);
});
