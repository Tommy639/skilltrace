import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEpisodes } from '../src/sources.mjs';
import { clusterEpisodes, similarity } from '../src/cluster.mjs';
import { episodeFeatures } from '../src/episodes.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, 'fixtures');

test('clusters repeated multi-step workflows across sessions', () => {
  const loaded = loadEpisodes([fixtures]);
  const clusters = clusterEpisodes(loaded.episodes);
  assert.equal(clusters.length, 1);
  const cluster = clusters[0];
  assert.equal(cluster.sessions, 2);
  assert.deepEqual(new Set(cluster.episodes.map((episode) => episode.sessionId)), new Set(['sess-a', 'sess-b']));
  assert.ok(cluster.score > 0 && cluster.score <= 100);
  assert.ok(cluster.steps.length >= 6);
});

test('does not merge a disjoint phone workflow', () => {
  const loaded = loadEpisodes([fixtures]);
  const clusters = clusterEpisodes(loaded.episodes);
  assert.ok(!clusters.some((cluster) => cluster.episodes.some((episode) => episode.sessionId === 'sess-c')));
});

test('similarity rejects shared tools with unrelated intents', () => {
  const a = { steps: [{ sig: 'bash:git status' }, { sig: 'bash:git push' }], intent: 'fix auth test', title: '' };
  const b = { steps: [{ sig: 'bash:git status' }, { sig: 'bash:git push' }], intent: 'deploy android app', title: '' };
  assert.equal(similarity(episodeFeatures(a), episodeFeatures(b)), 0);
});
