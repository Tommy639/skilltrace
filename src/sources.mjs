import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { normalizeCall, expandCall } from './episodes.mjs';
import { firstLine, daysSince } from './util.mjs';

const EXTENSIONS = new Set(['.jsonl', '.ndjson', '.json', '.zstd', '.zst']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'coverage', '.cache', '.next', '.venv', 'venv', '__pycache__']);
const MAX_FILE_BYTES = 256 * 1024 * 1024;

export const DEFAULT_ROOTS = [
  path.join(os.homedir(), '.dsh', 'sessions'),
  path.join(os.homedir(), '.claude', 'projects'),
  path.join(os.homedir(), '.codex', 'sessions'),
];

export function defaultInputs() {
  return DEFAULT_ROOTS.filter((root) => {
    try { return fs.existsSync(root); } catch { return false; }
  });
}

export function discoverFiles(inputs, options = {}) {
  const found = [];
  const maxFiles = options.maxFiles || 5000;
  for (const input of inputs) {
    const absolute = path.resolve(input);
    let stat;
    try { stat = fs.statSync(absolute); } catch { continue; }
    if (stat.isFile()) {
      if (EXTENSIONS.has(path.extname(absolute).toLowerCase())) found.push(absolute);
      continue;
    }
    if (!stat.isDirectory()) continue;
    walk(absolute, found, 0, maxFiles);
    if (found.length >= maxFiles) break;
  }
  return [...new Set(found)].sort();
}

function walk(dir, found, depth, maxFiles) {
  if (depth > 8 || found.length >= maxFiles) return;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (found.length >= maxFiles) return;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
      walk(full, found, depth + 1, maxFiles);
    } else if (entry.isFile()) {
      if (!EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      try {
        if (fs.statSync(full).size > MAX_FILE_BYTES) continue;
      } catch { continue; }
      found.push(full);
    }
  }
}

function readZstd(file) {
  if (typeof zlib.zstdDecompressSync === 'function') {
    return zlib.zstdDecompressSync(fs.readFileSync(file));
  }
  try {
    return execFileSync('zstd', ['-dc', file], { maxBuffer: MAX_FILE_BYTES });
  } catch {
    throw new Error('zstd support unavailable: use Node 22.15+ (zlib.zstd) or install the zstd binary');
  }
}

export function readSessionFile(file) {
  const lower = file.toLowerCase();
  let text;
  if (lower.endsWith('.zstd') || lower.endsWith('.zst')) {
    text = readZstd(file).toString('utf8');
  } else {
    text = fs.readFileSync(file, 'utf8');
  }
  text = text.trim();
  if (!text) return { records: [], badLines: 0 };

  if (text.startsWith('[')) {
    try {
      const value = JSON.parse(text);
      if (Array.isArray(value)) return { records: value.filter((item) => item && typeof item === 'object'), badLines: 0 };
    } catch {}
  }

  const records = [];
  let badLines = 0;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const value = JSON.parse(trimmed);
      if (value && typeof value === 'object') records.push(value);
      else badLines += 1;
    } catch {
      badLines += 1;
    }
  }
  return { records, badLines };
}

export function detectFormat(records) {
  if (!records.length) return 'unknown';
  if (records.some((record) => record.type === 'session' && typeof record.version === 'number')) return 'dsh';
  if (records.some((record) => typeof record.type === 'string' && (record.type === 'turn/start' || record.type === 'tool/call'))) return 'dsh';
  if (records.some((record) => record.type === 'session_meta' || record.type === 'response_item' || (record.payload && record.payload.type))) return 'codex';
  if (records.some((record) => (record.type === 'user' || record.type === 'assistant') && record.message)) return 'claude';
  if (records.some((record) => record.role)) return 'generic';
  return 'unknown';
}

export function textOfContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((block) => {
      if (!block) return '';
      if (typeof block === 'string') return block;
      if (typeof block.text === 'string') return block.text;
      if (typeof block.content === 'string') return block.content;
      if (block.type === 'tool_result') return textOfContent(block.content);
      return '';
    }).filter(Boolean).join('\n');
  }
  if (content && typeof content === 'object' && typeof content.text === 'string') return content.text;
  return '';
}

function makeEpisode(input) {
  const steps = input.steps.filter((step) => step && step.sig);
  const errors = input.errors.filter(Boolean);
  const end = input.end || '';
  const failedEnd = end === 'error' || end === 'aborted';
  const success = failedEnd ? false : (end === 'completed' ? true : errors.length === 0);
  return {
    id: String(input.sessionId) + ':' + String(input.turn),
    sessionId: input.sessionId,
    source: input.source,
    file: input.file,
    title: input.title || '',
    turn: input.turn,
    intent: String(input.intent || '').trim(),
    steps,
    errors,
    end,
    success,
    finalText: String(input.finalText || '').trim(),
    time: input.time || 0,
  };
}

function parseDsh(records, file) {
  let sessionId = path.basename(file).replace(/\.(jsonl|ndjson|json|zstd|zst)$/i, '');
  let title = '';
  let startedAt = 0;
  let current = null;
  const calls = new Map();
  const episodes = [];

  const push = () => {
    if (!current) return;
    if (current.steps.length > 0) {
      episodes.push(makeEpisode({
        sessionId, source: 'dsh', file, title, startedAt,
        turn: current.turn, intent: current.intent, steps: current.steps,
        errors: current.errors, end: current.end, finalText: current.finalText, time: current.time,
      }));
    }
    current = null;
    calls.clear();
  };

  for (const record of records) {
    const type = record.type;
    const data = record.data || {};
    if (type === 'session') {
      sessionId = record.id || sessionId;
      startedAt = record.createdAt || startedAt;
      continue;
    }
    if (type === 'session/title') {
      title = data.title || title;
      continue;
    }
    if (type === 'turn/start') {
      push();
      current = { turn: data.turn || 1, intent: '', steps: [], errors: [], finalText: '', end: '', time: record.time || 0 };
      continue;
    }
    if (!current) continue;
    if (type === 'user/message') {
      const text = textOfContent(data.content).trim();
      if (text) current.intent = current.intent ? current.intent + '\n' + text : text;
    } else if (type === 'tool/call') {
      let args = {};
      try { args = JSON.parse(data.arguments || '{}'); } catch {}
      const steps = expandCall(data.name, args);
      for (const step of steps) {
        step.callId = data.callId;
        if (step.sig) current.steps.push(step);
      }
      if (steps.length > 0) calls.set(data.callId, steps);
    } else if (type === 'tool/result') {
      const message = data.message || {};
      const steps = calls.get(message.toolCallId) || [];
      for (const step of steps) {
        step.ok = !message.isError;
        if (message.isError) {
          step.error = firstLine(textOfContent(message.content), 300);
          current.errors.push(step);
        }
      }
    } else if (type === 'assistant/message') {
      const text = textOfContent((data.message || {}).content).trim();
      if (text) current.finalText = text;
    } else if (type === 'turn/end') {
      current.end = (data.reason || {}).kind || '';
      push();
    }
  }
  push();
  return { sessionId, source: 'dsh', file, title, startedAt, episodes };
}

function parseClaude(records, file) {
  let sessionId = path.basename(file).replace(/\.(jsonl|ndjson|json)$/i, '');
  let title = '';
  let current = null;
  let turn = 0;
  const calls = new Map();
  const episodes = [];

  const push = () => {
    if (!current) return;
    if (current.steps.length > 0) {
      episodes.push(makeEpisode({
        sessionId, source: 'claude', file, title, startedAt: 0,
        turn: current.turn, intent: current.intent, steps: current.steps,
        errors: current.errors, end: current.end, finalText: current.finalText, time: current.time,
      }));
    }
    current = null;
    calls.clear();
  };

  for (const record of records) {
    if (record.sessionId) sessionId = record.sessionId;
    if (record.type === 'summary' && record.summary) title = record.summary;
    const message = record.message;
    if (!message) continue;
    const role = message.role || record.type;
    const content = message.content;
    const time = Date.parse(record.timestamp || '') || 0;

    if (role === 'user') {
      const results = Array.isArray(content) ? content.filter((block) => block && block.type === 'tool_result') : [];
      if (results.length > 0) {
        for (const result of results) {
          const step = calls.get(result.tool_use_id);
          if (!step) continue;
          step.ok = !result.is_error;
          if (result.is_error) {
            step.error = firstLine(textOfContent(result.content), 300);
            if (current) current.errors.push(step);
          }
        }
        continue;
      }
      const text = textOfContent(content).trim();
      if (!text) continue;
      push();
      turn += 1;
      current = { turn, intent: text, steps: [], errors: [], finalText: '', end: '', time };
      continue;
    }

    if (role !== 'assistant') continue;
    if (!current) {
      turn += 1;
      current = { turn, intent: '', steps: [], errors: [], finalText: '', end: '', time };
    }
    const blocks = Array.isArray(content) ? content : [{ type: 'text', text: String(content || '') }];
    const texts = [];
    for (const block of blocks) {
      if (!block) continue;
      if (block.type === 'text') {
        texts.push(block.text || '');
      } else if (block.type === 'tool_use') {
        const step = normalizeCall(block.name, block.input || {});
        step.callId = block.id;
        if (step.sig) {
          current.steps.push(step);
          calls.set(block.id, step);
        }
      }
    }
    const text = texts.join('\n').trim();
    if (text) current.finalText = text;
  }
  push();
  return { sessionId, source: 'claude', file, title, startedAt: 0, episodes };
}

function parseCodex(records, file) {
  let sessionId = path.basename(file).replace(/\.(jsonl|ndjson|json)$/i, '');
  let current = null;
  let turn = 0;
  const calls = new Map();
  const episodes = [];

  const push = () => {
    if (!current) return;
    if (current.steps.length > 0) {
      episodes.push(makeEpisode({
        sessionId, source: 'codex', file, title: '', startedAt: 0,
        turn: current.turn, intent: current.intent, steps: current.steps,
        errors: current.errors, end: current.end, finalText: current.finalText, time: current.time,
      }));
    }
    current = null;
    calls.clear();
  };

  for (const record of records) {
    const payload = record.payload || record;
    const type = payload.type || record.type;
    const time = Date.parse(record.timestamp || payload.timestamp || '') || 0;
    if (type === 'session_meta') {
      sessionId = payload.id || payload.session_id || sessionId;
      continue;
    }
    if (type === 'message') {
      const role = payload.role;
      const text = textOfContent(payload.content).trim();
      if (!text) continue;
      if (role === 'user') {
        push();
        turn += 1;
        current = { turn, intent: text, steps: [], errors: [], finalText: '', end: '', time };
      } else if (role === 'assistant') {
        if (!current) {
          turn += 1;
          current = { turn, intent: '', steps: [], errors: [], finalText: '', end: '', time };
        }
        current.finalText = text;
      }
      continue;
    }
    if (type === 'function_call' || type === 'tool_call') {
      if (!current) {
        turn += 1;
        current = { turn, intent: '', steps: [], errors: [], finalText: '', end: '', time };
      }
      let args = payload.arguments;
      if (typeof args === 'string') {
        try { args = JSON.parse(args); } catch { args = {}; }
      }
      const step = normalizeCall(payload.name, args || {});
      step.callId = payload.call_id || payload.id;
      if (step.sig) {
        current.steps.push(step);
        calls.set(step.callId, step);
      }
      continue;
    }
    if (type === 'function_call_output' || type === 'tool_result') {
      const step = calls.get(payload.call_id || payload.id);
      if (!step) continue;
      const output = textOfContent(payload.output || payload.content || '');
      const failed = /(^|\n)\s*(error|failed)\b/i.test(output) || /exit code:?\s*[1-9]/i.test(output);
      step.ok = !failed;
      if (failed) {
        step.error = firstLine(output, 300);
        if (current) current.errors.push(step);
      }
      continue;
    }
  }
  push();
  return { sessionId, source: 'codex', file, title: '', startedAt: 0, episodes };
}

function parseGeneric(records, file) {
  let sessionId = path.basename(file).replace(/\.(jsonl|ndjson|json)$/i, '');
  const episodes = [];
  let current = null;
  let turn = 0;
  const calls = new Map();

  const push = () => {
    if (!current) return;
    if (current.steps.length > 0) {
      episodes.push(makeEpisode({
        sessionId, source: 'generic', file, title: '', startedAt: 0,
        turn: current.turn, intent: current.intent, steps: current.steps,
        errors: current.errors, end: current.end, finalText: current.finalText, time: current.time,
      }));
    }
    current = null;
    calls.clear();
  };

  for (const record of records) {
    const role = record.role;
    if (!role) continue;
    const time = Date.parse(record.timestamp || '') || 0;
    if (role === 'user') {
      const text = textOfContent(record.content).trim();
      if (!text) continue;
      push();
      turn += 1;
      current = { turn, intent: text, steps: [], errors: [], finalText: '', end: '', time };
      continue;
    }
    if (!current) continue;
    if (role === 'assistant') {
      const text = textOfContent(record.content).trim();
      if (text) current.finalText = text;
      const toolCalls = record.tool_calls || [];
      for (const call of toolCalls) {
        const fn = call.function || call;
        let args = fn.arguments;
        if (typeof args === 'string') {
          try { args = JSON.parse(args); } catch { args = {}; }
        }
        const step = normalizeCall(fn.name, args || {});
        step.callId = call.id || fn.id;
        if (step.sig) {
          current.steps.push(step);
          calls.set(step.callId, step);
        }
      }
      continue;
    }
    if (role === 'tool') {
      const step = calls.get(record.tool_call_id);
      if (!step) continue;
      const text = textOfContent(record.content);
      const failed = /(^|\n)\s*(error|failed)\b/i.test(text);
      step.ok = !failed;
      if (failed) {
        step.error = firstLine(text, 300);
        current.errors.push(step);
      }
    }
  }
  push();
  return { sessionId, source: 'generic', file, title: '', startedAt: 0, episodes };
}

export function parseSession(records, file, format) {
  if (format === 'dsh') return parseDsh(records, file);
  if (format === 'claude') return parseClaude(records, file);
  if (format === 'codex') return parseCodex(records, file);
  if (format === 'generic') return parseGeneric(records, file);
  return { sessionId: file, source: 'unknown', file, title: '', startedAt: 0, episodes: [] };
}

export function loadEpisodes(inputs, options = {}) {
  const list = inputs && inputs.length > 0 ? inputs : defaultInputs();
  const files = discoverFiles(list, options);
  const episodes = [];
  const warnings = [];
  const sessions = new Set();
  const sources = {};

  for (const file of files) {
    let loaded;
    try {
      loaded = readSessionFile(file);
    } catch (error) {
      warnings.push(path.basename(file) + ': ' + error.message);
      continue;
    }
    if (!loaded.records.length) continue;
    const format = options.source && options.source !== 'auto' ? options.source : detectFormat(loaded.records);
    if (format === 'unknown') {
      warnings.push(path.basename(file) + ': unrecognized session format');
      continue;
    }
    const parsed = parseSession(loaded.records, file, format);
    if (parsed.episodes.length === 0) continue;
    sessions.add(parsed.sessionId);
    sources[format] = (sources[format] || 0) + 1;
    for (const episode of parsed.episodes) episodes.push(episode);
  }

  return {
    files,
    episodes,
    sessions: [...sessions],
    sources,
    warnings,
  };
}

export function summarizeEpisode(episode) {
  return {
    id: episode.id,
    source: episode.source,
    steps: episode.steps.length,
    success: episode.success,
    ageDays: Math.round(daysSince(episode.time) * 10) / 10,
  };
}
