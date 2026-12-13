import { deal, play, visibleState } from './game.mjs';

const key = 'portau.history.v1';
export const history = [];
let worker, busy = false;
export let failed = false;
export let stored = true;
const queue = [];
export const updates = new EventTarget();

function persist() {
  try {
    localStorage.setItem(key, JSON.stringify(history));
    stored = true;
  } catch { stored = false; }
}

function positions(record) {
  const states = [deal(record.order, record.starter)];
  for (const move of record.plays) states.push(play(states.at(-1), move));
  return states;
}

// Only unfinished analysis needs the deal. Completed entries retain aggregates.
export function completed(record) {
  const states = positions(record);
  const entry = { mode: record.mode, scores: states.at(-1).scores, pending: record };
  history.push(entry);
  persist();
  const match = { entry, states, plays: record.plays, results: [] };
  queue.unshift(match);
  run();
  return match;
}

function aggregate(match, seat) {
  let quality = 0, moves = 0;
  const mistakes = {};
  match.results.forEach((result, i) => {
    if (match.states[i].turn !== seat) return;
    moves++;
    quality += result.quality;
    if (result.mistake) mistakes[result.mistake] = (mistakes[result.mistake] || 0) + 1;
  });
  return { quality, moves, mistakes };
}

function analysisError() {
  worker?.terminate();
  worker = null;
  failed = true;
  busy = false;
  updates.dispatchEvent(new Event('change'));
}

export function run() {
  if (!queue.length || busy) return;
  busy = true;
  failed = false;
  const match = queue[0];
  const { entry, results } = match;
  try {
    if (!worker) {
      worker = new Worker(new URL('./analysis-worker.mjs', import.meta.url), { type: 'module' });
      worker.onerror = analysisError;
    }
    match.states ??= positions(entry.pending);
    const moves = entry.pending.plays;
    const quick = results.length < moves.length;
    const i = quick ? results.length : match.refined ?? 0;
    const level = quick ? 'quick' : 'deep';
    worker.onmessage = ({ data }) => {
      results[i] = { ...data, level };
      if (!quick) match.refined = i + 1;
      if (match.refined === moves.length) {
        entry.analysis = [aggregate(match, 0), aggregate(match, 1)];
        entry.outcomeGrading = true;
        delete entry.pending;
        queue.splice(queue.indexOf(match), 1);
        persist();
      }
      busy = false;
      updates.dispatchEvent(new CustomEvent('change', { detail: { match, i } }));
      run();
    };
    worker.postMessage({ view: visibleState(match.states[i]), move: moves[i], level });
  } catch { analysisError(); }
}

try {
  const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (Array.isArray(saved)) for (const entry of saved) {
    if (entry?.scores?.length !== 2 || !Array.isArray(entry.scores) || !entry.scores.every(Number.isFinite)) continue;
    history.push(entry);
    if (entry.pending?.plays?.length) queue.push({ entry, results: [] });
  }
} catch { stored = false; }
run();
