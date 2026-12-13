import { createHash } from 'node:crypto';

export function shortHash(input, length = 8) {
  return createHash('sha1').update(String(input)).digest('hex').slice(0, length);
}

export function slugify(input, fallback = 'workflow') {
  const slug = String(input == null ? '' : input)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || fallback;
}

export function jaccard(a, b) {
  if (!a || !b || a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  return intersection / (a.size + b.size - intersection);
}

export function compact(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

export function truncate(value, max = 200) {
  const text = compact(value);
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)) + '…';
}

export function firstLine(value, max = 200) {
  const lines = String(value == null ? '' : value).split(/\r?\n/);
  const line = lines.find((item) => item.trim().length > 0) || '';
  return truncate(line, max);
}

export function daysSince(ms, now = Date.now()) {
  if (!ms) return 365;
  return Math.max(0, (now - ms) / 86400000);
}

export function asSet(values) {
  return new Set(values.filter((value) => typeof value === 'string' && value.length > 0));
}

export function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}
