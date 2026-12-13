import fs from 'node:fs';
import path from 'node:path';
import { redact } from './redact.mjs';
import { slugify, truncate } from './util.mjs';
import { workflowLabel } from './cluster.mjs';

const BT = String.fromCharCode(96);

function formatDate(ms) {
  if (!ms) return 'unknown';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return date.toISOString().slice(0, 10);
}

function safeInline(value, max = 160) {
  return redact(truncate(value, max)).replace(/\x60/g, "'");
}

function cleanTitle(value) {
  return redact(truncate(value || 'Recurring workflow', 90)).replace(/\s+/g, ' ');
}

function uniqueIntents(cluster) {
  const seen = new Set();
  const intents = [];
  for (const episode of cluster.episodes) {
    const intent = redact(truncate(episode.intent || '', 150));
    if (!intent || seen.has(intent)) continue;
    seen.add(intent);
    intents.push(intent);
    if (intents.length >= 3) break;
  }
  return intents;
}

function verifySteps(cluster) {
  const seen = new Set();
  const steps = [];
  for (const step of cluster.steps) {
    const command = String(step.detail || '').trim();
    if (!/^(npm|pnpm|yarn|bun|cargo|go|python3?|make|dotnet|mvn|gradle|pytest|jest|vitest|tsc|eslint|ruff|mypy)\b/i.test(command)) continue;
    if (!/\b(test|tests|build|lint|typecheck|check|verify|validate|coverage)\b/i.test(command)) continue;
    if (seen.has(step.sig)) continue;
    seen.add(step.sig);
    steps.push(step);
    if (steps.length >= 3) break;
  }
  return steps;
}

function draftTitle(cluster, includePrompts) {
  if (includePrompts) return cleanTitle(cluster.title);
  return cleanTitle('Recurring workflow: ' + workflowLabel(cluster, 4));
}

export function renderSkill(cluster, options = {}) {
  const includePrompts = Boolean(options.includePrompts);
  const shape = workflowLabel(cluster, 6);
  const fallback = 'workflow-' + cluster.id.replace(/^wf-/, '');
  const title = draftTitle(cluster, includePrompts);
  const name = slugify(options.name || (includePrompts ? cluster.title : fallback), fallback);
  const intents = includePrompts ? uniqueIntents(cluster) : [];
  const success = Math.round(cluster.successRate * 100);
  const trigger = includePrompts
    ? 'Use when a task matches: "' + safeInline(title, 80) + '".'
    : 'Use when a task involves: ' + safeInline(shape, 140) + '.';
  const lines = [];

  lines.push('---');
  lines.push('name: ' + name);
  lines.push('description: ' + trigger + ' Reconstructed from ' + cluster.sessions + ' sessions (' + success + '% success); includes the workflow, verification steps, pitfalls and evidence.');
  lines.push('---');
  lines.push('');
  lines.push('# ' + title);
  lines.push('');
  lines.push('Draft reconstructed by skilltrace from ' + cluster.sessions + ' recorded sessions. Treat it as evidence, not policy: review commands before running them and adapt paths to the current project.');
  lines.push('');
  lines.push('## When to use');
  lines.push('');
  if (includePrompts && intents.length > 0) {
    for (const intent of intents) lines.push('- ' + intent);
  } else {
    lines.push('- Workflows shaped like: ' + shape);
  }
  lines.push('');
  lines.push('## When not to use');
  lines.push('');
  lines.push('- The task deletes data, deploys to production, or rotates credentials without a review step.');
  lines.push('- The project toolchain or layout differs from the recorded sessions.');
  lines.push('- A single documented command already solves the task.');
  lines.push('');
  lines.push('## Workflow');
  lines.push('');
  cluster.steps.forEach((step, index) => {
    let line = String(index + 1) + '. **' + step.sig + '**';
    if (step.detail) line += ' — ' + BT + safeInline(step.detail, 160) + BT;
    lines.push(line);
  });
  lines.push('');
  lines.push('## Verify');
  lines.push('');
  const checks = verifySteps(cluster);
  if (checks.length > 0) {
    for (const step of checks) {
      lines.push('- Run ' + BT + safeInline(step.detail, 140) + BT + ' and confirm the expected result.');
    }
  }
  lines.push('- Inspect the changed files before reporting completion.');
  lines.push('- Re-run the representative command a second time to catch state-dependent failures.');
  lines.push('');
  lines.push('## Pitfalls');
  lines.push('');
  if (cluster.errors.length === 0) {
    lines.push('- No tool errors were recorded in the source sessions; failures may still be untested.');
  } else {
    const seen = new Set();
    for (const step of cluster.errors) {
      if (seen.has(step.sig)) continue;
      seen.add(step.sig);
      lines.push('- **' + step.sig + '** — ' + (step.error ? safeInline(step.error, 140) : 'failed in a recorded session.'));
    }
  }
  lines.push('');
  lines.push('## Safety');
  lines.push('');
  lines.push('- This draft comes from local agent logs. Review commands that delete data, publish packages, deploy services or touch credentials before running them.');
  lines.push('- Prefer a scratch branch, container or sandbox for the first run.');
  lines.push('- skilltrace redacts common secrets and home paths, but redaction is best-effort. Prompt text is omitted by default; never commit real credentials into a skill.');
  lines.push('');
  lines.push('## Example');
  lines.push('');
  if (includePrompts && intents.length > 0) {
    lines.push('User: "' + intents[0] + '"');
  } else {
    lines.push('A recorded session completed this workflow in ' + cluster.steps.length + ' steps. Prompt text is omitted by default; pass ' + BT + '--include-prompts' + BT + ' to review the redacted requests.');
  }
  lines.push('');
  lines.push('Result: completed in ' + cluster.steps.length + ' steps; the same workflow appeared in ' + cluster.sessions + ' sessions.');
  lines.push('');
  lines.push('## Evidence');
  lines.push('');
  lines.push('| Session | Source | Date | Steps | Outcome |');
  lines.push('| --- | --- | --- | --- | --- |');
  const evidence = cluster.episodes
    .slice()
    .sort((a, b) => (b.time || 0) - (a.time || 0))
    .slice(0, 12);
  for (const episode of evidence) {
    lines.push('| ' + BT + redact(String(episode.sessionId)).slice(0, 24) + BT + ' | ' + episode.source + ' | ' + formatDate(episode.time) + ' | ' + episode.steps.length + ' | ' + (episode.success ? 'success' : 'failed') + ' |');
  }
  lines.push('');
  lines.push('Full redacted evidence: [references/evidence.md](references/evidence.md).');
  lines.push('');

  return { name, title, markdown: lines.join('\n') };
}

export function renderEvidence(cluster, options = {}) {
  const includePrompts = Boolean(options.includePrompts);
  const title = draftTitle(cluster, includePrompts);
  const lines = [];
  lines.push('# Evidence: ' + title);
  lines.push('');
  lines.push('Generated by skilltrace. Every item below is redacted; review before sharing.');
  lines.push('');
  for (const episode of cluster.episodes.slice().sort((a, b) => (a.time || 0) - (b.time || 0))) {
    lines.push('## ' + redact(episode.sessionId) + ' (' + episode.source + ', ' + formatDate(episode.time) + ')');
    lines.push('');
    lines.push('- Outcome: ' + (episode.success ? 'success' : 'failed'));
    if (includePrompts && episode.intent) {
      lines.push('- Intent: ' + redact(truncate(episode.intent, 300)));
    } else {
      lines.push('- Intent: omitted by default; rerun with --include-prompts for redacted prompt text.');
    }
    lines.push('- Steps:');
    for (const step of episode.steps) {
      let line = '  - **' + step.sig + '**';
      if (step.detail) line += ' — ' + BT + safeInline(step.detail, 180) + BT;
      lines.push(line);
    }
    if (episode.errors.length > 0) {
      lines.push('- Errors:');
      for (const step of episode.errors) {
        lines.push('  - **' + step.sig + '** — ' + safeInline(step.error || 'failed', 180));
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function draftSkill(cluster, options = {}) {
  const rendered = renderSkill(cluster, options);
  const outDir = path.resolve(options.out || path.join('skills', rendered.name));
  const file = path.join(outDir, 'SKILL.md');
  if (fs.existsSync(outDir) && !options.force) {
    throw new Error('output already exists: ' + outDir + ' (use --force to overwrite)');
  }
  fs.mkdirSync(path.join(outDir, 'references'), { recursive: true });
  fs.writeFileSync(file, rendered.markdown, 'utf8');
  fs.writeFileSync(path.join(outDir, 'references', 'evidence.md'), renderEvidence(cluster, options), 'utf8');
  return {
    dir: outDir,
    file,
    name: rendered.name,
    title: rendered.title,
    markdown: rendered.markdown,
    evidence: path.join(outDir, 'references', 'evidence.md'),
  };
}
