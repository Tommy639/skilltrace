#!/usr/bin/env node
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  loadEpisodes,
  discoverFiles,
  readSessionFile,
  detectFormat,
  parseSession,
  defaultInputs,
  clusterEpisodes,
  draftSkill,
  redact,
  buildScanResult,
  renderJson,
  renderMarkdown,
  renderPretty,
} from '../src/index.mjs';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');

const HELP = [
  'skilltrace — mine agent session logs into SKILL.md drafts',
  '',
  'Usage:',
  '  skilltrace scan [paths...] [options]',
  '  skilltrace draft <cluster-id> [paths...] [options]',
  '  skilltrace sources [paths...]',
  '  skilltrace --version',
  '',
  'Scan options:',
  '  --source <auto|dsh|claude|codex|generic>  only read one format (default auto)',
  '  --min-sessions <n>   sessions that must repeat a workflow (default 2)',
  '  --threshold <n>      similarity threshold 0..1 (default 0.55)',
  '  --include-failed     include failed sessions (default off)',
  '  --include-prompts    show redacted prompt titles and keywords',
  '  --top <n>            max candidates to show (default 10)',
  '  --json               machine-readable output',
  '  --markdown           Markdown report',
  '  --no-color           disable ANSI color',
  '',
  'Draft options:',
  '  --out <dir>          output directory (default skills/<name>)',
  '  --name <slug>        override the skill name',
  '  --force              overwrite an existing directory',
  '  --include-prompts    include redacted prompt text (default: omit prompts)',
  '',
  'Defaults search ~/.dsh/sessions, ~/.claude/projects and ~/.codex/sessions.',
  'Everything runs locally. Drafts are redacted, but review them before sharing.',
].join('\n');

function parseArgv(argv) {
  const options = {
    json: false,
    markdown: false,
    color: true,
    top: 10,
    minSessions: 2,
    threshold: 0.55,
    includeFailed: false,
    includePrompts: false,
    source: 'auto',
    out: '',
    name: '',
    force: false,
    help: false,
    version: false,
  };
  let command = 'scan';
  const rest = argv.slice();
  if (rest[0] && !rest[0].startsWith('-')) command = rest.shift();
  const positional = [];

  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    const next = () => {
      index += 1;
      if (index >= rest.length) throw new Error('missing value for ' + arg);
      return rest[index];
    };
    if (arg === '--json') options.json = true;
    else if (arg === '--markdown') options.markdown = true;
    else if (arg === '--no-color') options.color = false;
    else if (arg === '--include-failed') options.includeFailed = true;
    else if (arg === '--include-prompts') options.includePrompts = true;
    else if (arg === '--force') options.force = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--version' || arg === '-v') options.version = true;
    else if (arg === '--top') options.top = Number(next());
    else if (arg === '--min-sessions') options.minSessions = Number(next());
    else if (arg === '--threshold') options.threshold = Number(next());
    else if (arg === '--source') options.source = next();
    else if (arg === '--out') options.out = next();
    else if (arg === '--name') options.name = next();
    else if (arg.startsWith('-')) throw new Error('unknown option: ' + arg);
    else positional.push(arg);
  }

  if (!Number.isFinite(options.top) || options.top < 1) throw new Error('--top must be a positive number');
  if (!Number.isFinite(options.threshold) || options.threshold < 0 || options.threshold > 1) throw new Error('--threshold must be between 0 and 1');
  if (!Number.isFinite(options.minSessions) || options.minSessions < 2) throw new Error('--min-sessions must be at least 2');
  if (!['auto', 'dsh', 'claude', 'codex', 'generic'].includes(options.source)) throw new Error('--source must be auto, dsh, claude, codex or generic');

  return { command, positional, options };
}

function load(positional, options) {
  const inputs = positional.length > 0 ? positional : defaultInputs();
  if (inputs.length === 0) {
    const roots = defaultInputs();
    throw new Error('no session directories found. Pass a path, or use one of: ~/.dsh/sessions, ~/.claude/projects, ~/.codex/sessions');
  }
  return loadEpisodes(inputs, { source: options.source });
}

function printWarnings(warnings) {
  if (!warnings || warnings.length === 0) return;
  for (const warning of warnings.slice(0, 5)) process.stderr.write('warning: ' + warning + '\n');
  if (warnings.length > 5) process.stderr.write('warning: ' + (warnings.length - 5) + ' more warnings suppressed\n');
}

function scan(positional, options) {
  const loaded = load(positional, options);
  printWarnings(loaded.warnings);
  if (loaded.files.length === 0) {
    throw new Error('no session files found under: ' + (positional.length ? positional.join(', ') : defaultInputs().join(', ')));
  }
  const clusters = clusterEpisodes(loaded.episodes, {
    threshold: options.threshold,
    minSessions: options.minSessions,
    includeFailed: options.includeFailed,
    top: options.top,
  });
  const result = buildScanResult(loaded, clusters, {
    version: pkg.version,
    includePrompts: options.includePrompts,
  });
  if (options.json) process.stdout.write(renderJson(result) + '\n');
  else if (options.markdown) process.stdout.write(renderMarkdown(result) + '\n');
  else process.stdout.write(renderPretty(result, { color: options.color }) + '\n');
}

function draft(positional, options) {
  const id = positional[0];
  if (!id) throw new Error('usage: skilltrace draft <cluster-id> [--out dir] [--name slug] [--force]');
  const loaded = load(positional.slice(1), options);
  printWarnings(loaded.warnings);
  const clusters = clusterEpisodes(loaded.episodes, {
    threshold: options.threshold,
    minSessions: options.minSessions,
    includeFailed: options.includeFailed,
    top: Math.max(options.top, 50),
  });
  const matches = clusters.filter((cluster) => cluster.id === id || cluster.id.startsWith(id));
  if (matches.length === 0) throw new Error('cluster not found: ' + id + '. Run skilltrace scan first.');
  if (matches.length > 1) throw new Error('ambiguous cluster id: ' + id + ' matches ' + matches.map((cluster) => cluster.id).join(', '));
  const cluster = matches[0];
  const result = draftSkill(cluster, {
    out: options.out || undefined,
    name: options.name || undefined,
    force: options.force,
    includePrompts: options.includePrompts,
  });
  process.stdout.write('draft: ' + result.file + '\n');
  process.stdout.write('name: ' + result.name + '\n');
  process.stdout.write('cluster: ' + cluster.id + ' (' + cluster.sessions + ' sessions, score ' + cluster.score + ')\n');
  process.stdout.write('evidence: ' + result.evidence + '\n');
  process.stdout.write('next: review the files, then run skillcheck on ' + result.dir + '\n');
}

function sources(positional, options) {
  const inputs = positional.length > 0 ? positional : defaultInputs();
  const files = discoverFiles(inputs);
  if (files.length === 0) {
    process.stdout.write('no session files found\n');
    return;
  }
  const rows = [];
  for (const file of files) {
    try {
      const loaded = readSessionFile(file);
      const format = detectFormat(loaded.records);
      const parsed = format === 'unknown' ? { episodes: [], sessionId: file } : parseSession(loaded.records, file, format);
      rows.push({ file, format, sessions: parsed.episodes.length > 0 ? 1 : 0, episodes: parsed.episodes.length, badLines: loaded.badLines });
    } catch (error) {
      rows.push({ file, format: 'error', sessions: 0, episodes: 0, badLines: 0, error: error.message });
    }
  }
  if (options.json) {
    process.stdout.write(JSON.stringify({ files: rows.length, items: rows.map((row) => ({ file: row.file, format: row.format, episodes: row.episodes, badLines: row.badLines })) }, null, 2) + '\n');
    return;
  }
  for (const row of rows) {
    const suffix = row.error ? ' error: ' + row.error : ' ' + row.episodes + ' episodes' + (row.badLines ? ' (' + row.badLines + ' bad lines)' : '');
    process.stdout.write(row.format.padEnd(8) + ' ' + row.file + suffix + '\n');
  }
}

function main() {
  let parsed;
  try {
    parsed = parseArgv(process.argv.slice(2));
  } catch (error) {
    process.stderr.write('error: ' + error.message + '\n');
    process.exitCode = 2;
    return;
  }
  if (parsed.options.version) {
    process.stdout.write(pkg.version + '\n');
    return;
  }
  if (parsed.options.help || parsed.command === 'help') {
    process.stdout.write(HELP + '\n');
    return;
  }
  try {
    if (parsed.command === 'scan') scan(parsed.positional, parsed.options);
    else if (parsed.command === 'draft') draft(parsed.positional, parsed.options);
    else if (parsed.command === 'sources') sources(parsed.positional, parsed.options);
    else throw new Error('unknown command: ' + parsed.command + '. Try skilltrace --help');
  } catch (error) {
    process.stderr.write('error: ' + redact(error.message) + '\n');
    process.exitCode = 2;
  }
}

main();
