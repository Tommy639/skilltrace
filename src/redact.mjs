import { truncate } from './util.mjs';

export const MASK = '[redacted]';

const RULES = [
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '[redacted-token]'],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[redacted-key]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[redacted-key]'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/gi, '[redacted-token]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[redacted-jwt]'],
  [/((?:password|passwd|secret|token|api[_-]?key)\s*[=:]\s*)(?!\[redacted)[^\s,;]+/gi, '$1' + MASK],
  [/(Authorization:\s*Bearer\s+)\S+/gi, '$1' + MASK],
  [/https?:\/\/[^\s/@]+@[^\s]+/g, '[redacted-url]'],
  [/([?&](?:token|key|access_token|api_key)=)[^&\s]+/gi, '$1' + MASK],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]'],
  [/\b1[3-9]\d{9}\b/g, '[redacted-phone]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[redacted-ip]'],
  [/\b[0-9a-f]{32,}\b/gi, '[redacted-hash]'],
  [/\/(?:root|home\/[^/\s]+|Users\/[^/\s]+)(?=\/|\b)/g, '~'],
];

export function redact(value, options = {}) {
  let text = String(value == null ? '' : value);
  for (const [pattern, replacement] of RULES) {
    text = text.replace(pattern, replacement);
  }
  if (options.maxLength) text = truncate(text, options.maxLength);
  return text;
}

export function redactDeep(value) {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map((item) => redactDeep(item));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = redactDeep(item);
    return out;
  }
  return value;
}
