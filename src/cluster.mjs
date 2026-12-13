import { daysSince, jaccard, shortHash, truncate } from './util.mjs';
import { episodeFeatures } from './episodes.mjs';

function lcsRatio(a, b) {
  if (!a || !b || a.length === 0 || b.length === 0) return 0;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = Array.from({ length: rows }, () => new Uint16Array(cols));
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      table[i][j] = a[i - 1] === b[j - 1]
        ? table[i - 1][j - 1] + 1
        : Math.max(table[i - 1][j], table[i][j - 1]);
    }
  }
  return table[a.length][b.length] / Math.max(a.length, b.length);
}

export function similarity(featuresA, featuresB) {
  const setScore = jaccard(featuresA.stepSet, featuresB.stepSet);
  const orderScore = lcsRatio(featuresA.sequence, featuresB.sequence);
  const stepScore = 0.4 * setScore + 0.2 * orderScore;
  const keywordScore = jaccard(featuresA.keywordSet, featuresB.keywordSet);
  if (stepScore === 0) return 0;
  if (featuresA.keywordSet.size > 0 && featuresB.keywordSet.size > 0 && keywordScore === 0) return 0;
  // An identical tool sequence alone is weak evidence: unrelated tasks often
  // share "mkdir -> write -> python3". Require some shared intent language.
  if (setScore === 1 && orderScore === 1 && keywordScore < 0.2) return 0;
  return stepScore + 0.4 * keywordScore;
}

function averagePairwise(members, features) {
  if (members.length < 2) return 1;
  let total = 0;
  let pairs = 0;
  for (let i = 0; i < members.length; i += 1) {
    for (let j = i + 1; j < members.length; j += 1) {
      total += similarity(features[members[i]], features[members[j]]);
      pairs += 1;
      if (pairs >= 250) break;
    }
    if (pairs >= 250) break;
  }
  return pairs === 0 ? 0 : total / pairs;
}

function cleanTitle(value) {
  const first = String(value || '').split(/\r?\n/).find((line) => line.trim()) || '';
  return truncate(
    first
      .replace(/^\s*(please|pls|帮我|请|麻烦|can you|could you|i want to|i need to)\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim(),
    80,
  );
}

export function workflowLabel(cluster, max = 4) {
  const sigs = cluster.steps.slice(0, max).map((step) => step.sig);
  if (sigs.length === 0) return 'workflow';
  return sigs.join(' → ') + (cluster.steps.length > max ? ' → …' : '');
}

function uniqueSteps(episode) {
  const steps = [];
  let previous = '';
  for (const step of episode.steps) {
    if (step.sig === previous) continue;
    steps.push(step);
    previous = step.sig;
  }
  return steps;
}

export function clusterEpisodes(episodes, options = {}) {
  const threshold = options.threshold == null ? 0.55 : options.threshold;
  const minSessions = options.minSessions == null ? 2 : Math.max(2, options.minSessions);
  const includeFailed = Boolean(options.includeFailed);
  const top = options.top == null ? 20 : options.top;

  const usable = episodes.filter((episode) => {
    const signatures = new Set(episode.steps.map((step) => step.sig));
    return episode.steps.length >= 2 && signatures.size >= 2 && (includeFailed || episode.success);
  });
  const features = usable.map(episodeFeatures);
  const parent = usable.map((_, index) => index);

  const find = (index) => {
    let root = index;
    while (parent[root] !== root) {
      parent[root] = parent[parent[root]];
      root = parent[root];
    }
    return root;
  };

  const union = (a, b) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };

  for (let i = 0; i < usable.length; i += 1) {
    for (let j = i + 1; j < usable.length; j += 1) {
      const shortWorkflow = features[i].distinctCount < 4 || features[j].distinctCount < 4;
      const required = shortWorkflow ? Math.max(threshold, 0.65) : threshold;
      if (similarity(features[i], features[j]) >= required) union(i, j);
    }
  }

  const groups = new Map();
  for (let i = 0; i < usable.length; i += 1) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(i);
  }

  const clusters = [];
  for (const members of groups.values()) {
    const groupEpisodes = members.map((index) => usable[index]);
    const sessions = new Set(groupEpisodes.map((episode) => episode.sessionId));
    if (sessions.size < minSessions) continue;

    const memberFeatures = members.map((index) => features[index]);
    const cohesion = averagePairwise(members, features);
    const shortWorkflow = groupEpisodes.some((episode) => new Set(episode.steps.map((step) => step.sig)).size < 4);
    if (cohesion < (shortWorkflow ? Math.max(threshold, 0.65) : threshold)) continue;

    let representative = groupEpisodes[0];
    let best = -1;
    for (let i = 0; i < groupEpisodes.length; i += 1) {
      let total = 0;
      for (let j = 0; j < groupEpisodes.length; j += 1) {
        if (i !== j) total += similarity(memberFeatures[i], memberFeatures[j]);
      }
      const average = total / Math.max(1, groupEpisodes.length - 1);
      if (average > best) {
        best = average;
        representative = groupEpisodes[i];
      }
    }

    const steps = uniqueSteps(representative);
    if (new Set(steps.map((step) => step.sig)).size < 2) continue;
    const signature = steps.map((step) => step.sig).sort().join('|');
    const title = cleanTitle(representative.intent) || representative.title || 'recurring workflow';
    const keywords = [...memberFeatures.reduce((set, item) => {
      for (const word of item.keywordSet) set.add(word);
      return set;
    }, new Set())].slice(0, 12);

    const successRate = groupEpisodes.filter((episode) => episode.success).length / groupEpisodes.length;
    const latest = Math.max(...groupEpisodes.map((episode) => episode.time || 0));
    const score = Math.round(100 * (
      0.35 * Math.min(1, sessions.size / 4) +
      0.3 * successRate +
      0.2 * cohesion +
      0.15 * Math.exp(-daysSince(latest) / 30)
    ));

    const errors = [];
    const seenErrors = new Set();
    for (const episode of groupEpisodes) {
      for (const step of episode.errors) {
        const key = step.sig + '|' + step.error;
        if (seenErrors.has(key)) continue;
        seenErrors.add(key);
        errors.push(step);
      }
    }

    clusters.push({
      id: 'wf-' + shortHash(signature + '#' + keywords.slice(0, 6).join(',')),
      title,
      keywords,
      steps,
      sessions: sessions.size,
      episodes: groupEpisodes,
      evidence: groupEpisodes,
      representative,
      successRate,
      cohesion,
      errors,
      score,
      lastSeen: latest,
    });
  }

  clusters.sort((a, b) => b.score - a.score || b.sessions - a.sessions || a.id.localeCompare(b.id));
  return clusters.slice(0, top);
}
