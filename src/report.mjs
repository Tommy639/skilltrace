import { redact } from './redact.mjs';
import { truncate } from './util.mjs';
import { workflowLabel } from './cluster.mjs';

const ESC = '\u001b[';

function paint(enabled, code, text) {
  return enabled ? ESC + code + 'm' + text + ESC + '0m' : String(text);
}

export function serializeCluster(cluster, options = {}) {
  const includePrompts = Boolean(options.includePrompts);
  return {
    id: cluster.id,
    title: includePrompts ? redact(cluster.title) : 'Workflow: ' + workflowLabel(cluster, 4),
    score: cluster.score,
    sessions: cluster.sessions,
    successRate: Math.round(cluster.successRate * 100) / 100,
    cohesion: Math.round(cluster.cohesion * 100) / 100,
    lastSeen: cluster.lastSeen ? new Date(cluster.lastSeen).toISOString() : null,
    keywords: includePrompts ? cluster.keywords.map((word) => redact(word)) : [],
    steps: cluster.steps.map((step) => ({ sig: redact(step.sig), detail: redact(truncate(step.detail, 240)) })),
    errors: cluster.errors.slice(0, 8).map((step) => ({ sig: redact(step.sig), error: redact(truncate(step.error, 240)) })),
  };
}

export function buildScanResult(loaded, clusters, options = {}) {
  return {
    tool: 'skilltrace',
    version: options.version || '0.1.0',
    generatedAt: new Date().toISOString(),
    stats: {
      files: loaded.files.length,
      sessions: loaded.sessions.length,
      episodes: loaded.episodes.length,
      candidates: clusters.length,
      warnings: loaded.warnings.length,
    },
    sources: loaded.sources,
    clusters: clusters.map((cluster) => serializeCluster(cluster, options)),
  };
}

export function renderJson(result) {
  return JSON.stringify(result, null, 2);
}

export function renderMarkdown(result) {
  const stats = result.stats;
  const lines = [];
  lines.push('# skilltrace scan');
  lines.push('');
  lines.push(stats.files + ' files · ' + stats.sessions + ' sessions · ' + stats.episodes + ' episodes · ' + stats.candidates + ' candidates');
  lines.push('');
  if (result.clusters.length === 0) {
    lines.push('No repeated workflow met the threshold.');
    return lines.join('\n');
  }
  lines.push('| # | id | sessions | score | success | workflow |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  result.clusters.forEach((cluster, index) => {
    lines.push('| ' + (index + 1) + ' | ' + cluster.id + ' | ' + cluster.sessions + ' | ' + cluster.score + ' | ' + Math.round(cluster.successRate * 100) + '% | ' + String(cluster.title).replace(/\|/g, '\\|') + ' |');
  });
  lines.push('');
  for (const cluster of result.clusters) {
    lines.push('## ' + cluster.id + ' — ' + cluster.title);
    lines.push('');
    lines.push('Steps: ' + cluster.steps.map((step) => step.sig).join(' → '));
    lines.push('');
  }
  return lines.join('\n');
}

export function renderPretty(result, options = {}) {
  const color = options.color !== false && Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
  const stats = result.stats;
  const lines = [];
  lines.push(paint(color, '1;36', 'skilltrace') + ' ' + paint(color, '2', result.version));
  lines.push(paint(color, '2', stats.files + ' files · ' + stats.sessions + ' sessions · ' + stats.episodes + ' episodes · ' + stats.candidates + ' candidates'));
  lines.push('');
  if (result.clusters.length === 0) {
    lines.push('No repeated workflow found yet.');
    lines.push(paint(color, '2', 'Need at least 2 sessions with the same 2+ step pattern. Try --include-failed, --threshold 0.45, or point at more logs.'));
    return lines.join('\n');
  }
  result.clusters.forEach((cluster, index) => {
    const rate = Math.round(cluster.successRate * 100);
    lines.push(paint(color, '1', '#' + (index + 1)) + ' ' + paint(color, '36', cluster.id) + '  ' + cluster.sessions + ' sessions  ' + cluster.score + '/100  ' + rate + '% success');
    lines.push('   ' + cluster.title);
    const chain = cluster.steps.map((step) => step.sig).join(' → ');
    lines.push('   ' + paint(color, '2', truncate(chain, 100)));
    lines.push('   ' + paint(color, '2', 'draft: skilltrace draft ' + cluster.id));
    lines.push('');
  });
  lines.push(paint(color, '2', 'Review drafts before committing. Redaction is best-effort.'));
  return lines.join('\n');
}
