const MULTI_WORD_TOOLS = new Set([
  'git', 'npm', 'pnpm', 'yarn', 'bun', 'cargo', 'go', 'python', 'python3', 'node',
  'deno', 'docker', 'kubectl', 'make', 'apt', 'apt-get', 'pip', 'pip3', 'uv',
  'poetry', 'rustup', 'brew', 'systemctl', 'adb', 'gh',
]);

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'for', 'with', 'without',
  'to', 'of', 'in', 'on', 'at', 'by', 'from', 'into', 'over', 'under', 'again', 'please',
  'help', 'me', 'my', 'we', 'our', 'you', 'your', 'it', 'its', 'this', 'that', 'these',
  'those', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'done',
  'can', 'could', 'would', 'should', 'will', 'shall', 'may', 'might', 'must', 'have', 'has',
  'had', 'i', 'he', 'she', 'they', 'them', 'us', 'so', 'not', 'no', 'yes', 'all', 'any',
  'some', 'more', 'most', 'other', 'such', 'just', 'also', 'very', 'really', 'like', 'want',
  'need', 'make', 'made', 'use', 'using', 'get', 'got', 'run', 'runs', 'running',
]);

function commandOf(args) {
  const value = args.command || args.cmd || args.script || '';
  return typeof value === 'string' ? value : '';
}

function commandHead(command) {
  let rest = String(command || '').trim();
  for (let index = 0; index < 4; index += 1) {
    const before = rest;
    rest = rest
      .replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)+/, '')
      .replace(/^cd\s+(?:"[^"]+"|'[^']+'|\S+)\s*&&\s*/, '')
      .replace(/^sudo\s+/, '');
    if (rest === before) break;
  }
  const match = rest.match(/^([A-Za-z0-9._-]+)/);
  if (!match) return 'sh';
  const head = match[1];
  if (!MULTI_WORD_TOOLS.has(head)) return head;
  const after = rest.slice(head.length).trim();
  const sub = after.match(/^([A-Za-z0-9._-]+)/);
  if (!sub || sub[1].startsWith('-')) return head;
  return head + ' ' + sub[1];
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

export function normalizeCall(tool, args) {
  const name = String(tool || 'unknown');
  const input = args && typeof args === 'object' ? args : {};
  let sig = name;
  let detail = '';

  if (name === 'bash' || name === 'shell' || name === 'exec_command') {
    const command = commandOf(input);
    sig = 'bash' + (command ? ':' + commandHead(command) : '');
    detail = command;
  } else if (name === 'read' || name === 'view' || name === 'view_file') {
    sig = 'read';
    detail = firstString(input.file_path, input.path, input.filename);
  } else if (name === 'write' || name === 'create_file' || name === 'write_file') {
    sig = 'write';
    detail = firstString(input.file_path, input.path, input.filename);
  } else if (name === 'edit' || name === 'str_replace' || name === 'apply_patch' || name === 'patch') {
    sig = 'edit';
    detail = firstString(input.file_path, input.path, input.filename);
  } else if (name === 'grep' || name === 'rg' || name === 'search') {
    sig = 'grep';
    detail = firstString(input.pattern, input.query, input.regex);
  } else if (name === 'skill') {
    sig = 'skill:' + String(input.name || input.skill || 'unknown');
    detail = String(input.name || input.skill || '');
  } else if (name === 'web_fetch' || name === 'fetch' || name === 'web_search') {
    sig = 'web_fetch';
    detail = firstString(input.url, input.query);
  } else if (name === 'ask_user_question') {
    sig = 'ask';
  } else if (name === 'job_output' || name === 'job_list' || name === 'job_kill') {
    sig = 'job';
  } else if (name === 'task' || name === 'subagent' || name === 'subagent_fork') {
    sig = 'agent';
    detail = firstString(input.description, input.prompt);
  } else if (name.startsWith('mcp__')) {
    const match = name.match(/^mcp__(.+)__([^_]+)$/);
    sig = match ? 'mcp:' + match[2] : name;
    detail = firstString(input.action, input.description);
  }

  return {
    sig,
    tool: name,
    detail: String(detail || ''),
    ok: true,
    error: '',
    callId: '',
  };
}

function quotedValue(segment, keys) {
  const pattern = new RegExp('(?:' + keys.join('|') + ')\\s*:\\s*(?:"([^"]{1,300})"|\'([^\']{1,300})\'|\x60([^\x60]{1,300})\x60)');
  const match = segment.match(pattern);
  if (!match) return '';
  return match[1] || match[2] || match[3] || '';
}

export function expandCall(tool, args) {
  const name = String(tool || 'unknown');
  const input = args && typeof args === 'object' ? args : {};
  if (name !== 'execute') return [normalizeCall(name, input)];

  const code = String(input.code || input.script || '');
  const matches = [...code.matchAll(/\btools\.([A-Za-z0-9_]+)\s*\(/g)];
  if (matches.length === 0) return [normalizeCall(name, input)];

  const steps = [];
  for (let index = 0; index < matches.length; index += 1) {
    const innerName = matches[index][1];
    if (innerName === 'execute') continue;
    const start = matches[index].index + matches[index][0].length;
    const end = index + 1 < matches.length ? matches[index + 1].index : Math.min(code.length, start + 4000);
    const segment = code.slice(start, end);
    const inner = {};
    const command = quotedValue(segment, ['command', 'cmd']);
    if (command) inner.command = command;
    const filePath = quotedValue(segment, ['file_path', 'path']);
    if (filePath) inner.file_path = filePath;
    const pattern = quotedValue(segment, ['pattern', 'query']);
    if (pattern) inner.pattern = pattern;
    steps.push(normalizeCall(innerName, inner));
  }
  return steps.length > 0 ? steps : [normalizeCall(name, input)];
}

export function intentKeywords(text) {
  const lower = String(text || '').toLowerCase();
  const counts = new Map();
  const add = (word) => {
    if (!word || word.length < 2 || STOP_WORDS.has(word)) return;
    counts.set(word, (counts.get(word) || 0) + 1);
  };

  for (const match of lower.match(/[a-z][a-z0-9_-]{2,}/g) || []) add(match);
  for (const run of lower.match(/[\u4e00-\u9fff]{2,}/g) || []) {
    for (let index = 0; index < run.length - 1; index += 1) {
      add(run.slice(index, index + 2));
    }
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 24)
    .map(([word]) => word);
}

export function episodeFeatures(episode) {
  const stepSet = new Set(episode.steps.map((step) => step.sig));
  const keywordSet = new Set(intentKeywords(String(episode.intent || '') + ' ' + String(episode.title || '')));
  return {
    stepSet,
    keywordSet,
    stepCount: episode.steps.length,
    distinctCount: stepSet.size,
    sequence: episode.steps.map((step) => step.sig),
  };
}

export function displayStep(step) {
  return step.sig + (step.detail ? ' (' + step.detail + ')' : '');
}
