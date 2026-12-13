import { DECK, SIZE, moves, placement, play, preview, rankOf } from './game.mjs';
import { describeMove, replyContrast } from './insights.mjs';

// A synthetic stock, never the match's queue. Rank order also makes the samples
// invariant under a change of suits. Recycled cards stay separate until needed.
const deck = Array.from({ length: DECK }, (_, i) => i + 1).sort((a, b) => rankOf(a) - rankOf(b));
function position(view) {
  const shown = new Set([...view.hands[0], ...view.hands[1], ...view.board, ...view.discard]);
  return { ...view, reserve: deck.filter(c => !shown.has(c)),
    discard: view.discard.slice().sort((a, b) => rankOf(a) - rankOf(b)) };
}

// Naturals on permanently occupied ranks are interchangeable, even if recycled.
function group(board, card) {
  const rank = rankOf(card);
  return rank && board[rank - 1] && rankOf(board[rank - 1]) ? SIZE + 1 : rank;
}

function key(board, move) {
  if (move.trade) return -1 - group(board, move.trade);
  if (move.redraw) return 0;
  return move.rank + (rankOf(move.card) ? 0 : SIZE);
}

// Independent deterministic streams per observation. Sibling decisions get
// common random numbers, so changing their enumeration cannot change the odds.
function mix(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}

const fraction = seed => seed / 0x100000000;

// Sample without replacement by moving the selected cards to the front just
// for play(). The engine handles crossing piles, fresh cards and turn changes.
function sample(state, move, seed, u = fraction(seed), i = 0) {
  if (move.card && state.board[move.rank - 1]) return play(state, move);
  const left = state.reserve.length;
  const pile = i < left ? state.reserve : state.discard;
  const a = i < left ? i : i - left;
  const b = a + Math.floor(u * (pile.length - a));
  const saved = pile[a];
  pile[a] = pile[b];
  pile[b] = saved;
  const next = move.redraw && i < 3 ? sample(state, move, mix(seed + 1), undefined, i + 1) : play(state, move);
  pile[b] = pile[a];
  pile[a] = saved;
  return next;
}

// All root choices survive. Below the root, order placements by score, saving
// wildcards on ties, and consider one low-opportunity-cost trade per decision.
function choices(state, root = false, projected = false) {
  const list = [];
  const hand = state.hands[state.turn];
  let trade, loss = Infinity;
  for (const move of moves(state)) {
    if (move.trade && projected) continue;
    const id = key(state.board, move);
    if (move.trade && !root) {
      const card = move.trade;
      const rank = rankOf(card);
      const duplicate = hand.some(c => c !== card && rankOf(c) === rank);
      const cost = id === -SIZE - 2 ? 0 : duplicate ? 1 : !rank ? 10 :
        state.board[rank - 1] ? 2 : placement(state.board, rank).points + 1;
      if (cost < loss || (cost === loss && id > trade.id)) {
        loss = cost;
        trade = { move, id, points: -1 };
      }
      continue;
    }
    if (list.some(option => option.id === id)) continue;
    const points = preview(state, move).points;
    list.push({ move, id, points });
  }
  list.sort((a, b) => b.points - a.points || a.id - b.id);
  // Do not spend both reply branches on the very same placement when
  // a natural and a Joker can make it. Keep both at the root for grading.
  if (!root && list.length > 1 && list[0].move.rank === list[1].move.rank) list.splice(1, 1);
  if (!trade || list[0].points === 7) return list;

  // Expected immediate improvement from a random trade. This screens the
  // opponent's alternatives, NOT the player's root trades. A draw never gets
  // inspected to decide whether the player should have traded for it.
  const base = list[0].points;
  const values = state.board.map((c, i) => c ? 0 : placement(state.board, i + 1).points);
  const wild = Math.max(...values);
  if (wild <= base + 1) return list;
  const pool = state.reserve.length ? state.reserve : state.discard;
  let gain = 0;
  for (const card of pool) {
    const rank = rankOf(card);
    gain += Math.max(0, (rank ? values[rank - 1] : wild) - base);
  }
  const upside = gain / pool.length - 1;
  if (upside > 0 && loss <= base + 1) list.unshift(trade);
  else if ((upside > -0.5 && loss <= 1) || (list[0].move.redraw && gain > 0)) list.splice(1, 0, trade);
  return list;
}

// At the stochastic frontier, choose the rollout's first play with a further
// five-ply alpha-beta search on known cards. No guessed future card is playable
// here. Stop after a blocked hand's rival reply rather than passing forever.
function tactics(state, options, depth, alpha, beta) {
  if (depth === 1) return { points: options[0].points, move: options[0].move };
  let best = -Infinity, choice;
  for (let i = 0; i < Math.min(2, options.length); i++) {
    const { move, points } = options[i];
    const next = play(state, move);
    const reply = next.turn === null ? 0 : tactics(next, choices(next, false, true),
      move.redraw ? 1 : depth - 1, points - beta, points - alpha).points;
    if (points - reply > best) {
      best = points - reply;
      choice = move;
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }
  }
  return { points: best, move: choice };
}

function margin(state, seat) {
  return state.scores[seat] - state.scores[1 - seat];
}

function terminal(value) {
  return { win: Number(value > 0), draw: Number(value === 0), value, worst: value };
}

function total() {
  return { win: 0, draw: 0, value: 0, worst: Infinity };
}

function add(result, branch, weight) {
  result.win += weight * branch.win;
  result.draw += weight * branch.draw;
  result.value += weight * branch.value;
  result.worst = Math.min(result.worst, branch.worst);
}

function average(result, count) {
  result.win /= count;
  result.draw /= count;
  result.value /= count;
  return result;
}

// Expected match result, not the size of the win. A draw is half a win.
const equity = r => r.win + r.draw / 2;
function compare(a, b) {
  const delta = equity(a) - equity(b);
  if (Math.abs(delta) > 1e-9) return delta;
  return a.worst - b.worst || a.value - b.value;
}

// Finish with actual engine moves and new draws, not the score at a fixed
// horizon. The guard bounds even a pathological cycle of blocked redraws.
function finish(state, seed, seat, options) {
  for (let i = 0; i < 64; i++) {
    let move = options[0].move;
    if (!move.trade && options.length > 1) {
      const publicOnly = { ...state, reserve: undefined };
      move = tactics(publicOnly, options.filter(o => !o.move.trade), i === 0 ? 5 : 3, -Infinity, Infinity).move;
    }
    state = sample(state, move, seed);
    if (state.turn === null) break;
    seed = mix(seed + 1);
    options = choices(state);
  }
  return margin(state, seat);
}

// Both searches decide after each public draw, not before. Only exhaustive
// branches can prove a result. A blocked four-card redraw can exceed the
// budget on its own; return unknown rather than treating it as a pass.
function search(state, seat, seed, budget, depth, exact) {
  if (state.turn === null) return terminal(margin(state, seat));
  const options = choices(state, !!exact);
  const maximize = state.turn === seat;
  const sign = maximize ? 1 : -1;
  if (options[0].points > 0 && state.board.indexOf(null) === state.board.lastIndexOf(null)) {
    return terminal(margin(state, seat) + sign * options[0].points);
  }
  if (!exact && (budget < 4 || depth === 0)) return terminal(finish(state, seed, seat, options));
  const width = exact ? options.length : Math.min(budget >= 64 ? 4 : 2, options.length);
  const draws = exact && firstDraws(state);
  let best, floor = Infinity;
  for (let i = 0; i < width; i++) {
    const { move } = options[i];
    const branch = outcomes(state, move, seat, draws, seed, Math.floor(budget / width), depth, exact);
    if (!branch) return null;
    floor = Math.min(floor, branch.worst);
    if (!best || sign * compare(branch, best) > 0) best = branch;
  }
  // Opponents can choose a damaging reply even if it is not their best on average.
  if (!maximize) best.worst = floor;
  return best;
}

// Enumerate the first draw exactly by rank and multiplicity. For a four-card
// redraw use stratified samples; a steal simply passes the turn without a draw.
function firstDraws(state) {
  const pool = state.reserve.length ? state.reserve : state.discard;
  const groups = new Map();
  for (let i = 0; i < pool.length; i++) {
    const id = group(state.board, pool[i]);
    if (groups.has(id)) groups.get(id).weight++;
    else groups.set(id, { index: i, weight: 1 });
  }
  return { groups: [...groups.values()], size: pool.length };
}

function outcomes(state, move, seat, draws, seed, budget, depth, exact) {
  if (move.card && (state.board[move.rank - 1] || state.board.indexOf(null) === state.board.lastIndexOf(null))) {
    return search(play(state, move), seat, seed, budget, depth - 1, exact);
  }
  if (exact && move.redraw) return null;
  // A single unlikely trade can break a winning setup. Include every rank
  // when there is room, rather than hoping a small sample contains the outs.
  if (!draws && move.trade && budget >= 16) draws = firstDraws(state);
  const grouped = draws && !move.redraw;
  const count = grouped ? draws.groups.length : draws ? 24 : Math.min(budget, move.trade || move.redraw ? 4 : 2);
  const result = total();
  for (let i = 0; i < count; i++) {
    if (exact && --exact.left < 0) return null;
    const branch = mix(seed + i + 1);
    const u = grouped ? (draws.groups[i].index + .5) / draws.size : (i + fraction(branch)) / count;
    const next = sample(state, move, branch, u);
    const reply = search(next, seat, mix(branch + 1), Math.floor(budget / count), depth - 1, exact);
    if (!reply) return null;
    add(result, reply, grouped ? draws.groups[i].weight : 1);
  }
  return average(result, grouped ? draws.size : count);
}

// Bound every unfilled interior rank by seven, and A/K by two. If the
// opponent must redraw, a scoring card already in hand is guaranteed to
// survive. Ignore all new cards, even ones that would help the mover.
function guarantee(view, move) {
  const seat = view.turn;
  const next = play(view, move);
  function floor(s) {
    let lead = margin(s, seat);
    s.board.forEach((card, i) => {
      if (!card) lead -= i === 0 || i === SIZE - 1 ? 2 : 7;
    });
    return lead;
  }
  let bound = floor(next);
  const replies = moves(next);
  if (next.turn === seat || (replies.length === 1 && replies[0].redraw)) {
    const again = { ...next, turn: seat };
    for (const m of moves(again)) if (m.card) bound = Math.max(bound, floor(play(again, m)));
  }
  return bound;
}

const budgets = {
  quick: { rounds: 1, work: 480, nodes: 350 },
  extreme: { rounds: 5, work: 2048, nodes: 6000 },
  deep: { rounds: 8, work: 3072, nodes: 30000 }
};

function analyse(view, level) {
  const state = position(view);
  const options = choices(state, true);
  const draws = firstDraws(state);
  const { rounds, work, nodes } = budgets[level];
  const ending = state.board.filter(c => !c).length <= 3;
  const publicOnly = { ...state, reserve: undefined };
  for (const option of options) {
    const proof = guarantee(publicOnly, option.move);
    const solved = ending && outcomes(state, option.move, state.turn, draws, 0, 0, 0,
      { left: Math.ceil(nodes / options.length) });
    option.exact = !!solved;
    option.bound = solved ? solved.worst : proof;
    option.forced = option.bound > 0;
    if (solved) Object.assign(option, solved);
  }

  const grading = level !== 'extreme';
  let active = options.filter(o => !o.exact);
  for (let round = 0; round < rounds && active.length; round++) {
    const budget = Math.floor(work / active.length);
    const seed = mix(0x413a38d1 + round);
    for (const option of active) {
      // A trade is preparation, not the end of the turn. Give the player
      // another decision layer, with the new card visible, before replies.
      const batch = outcomes(state, option.move, state.turn, draws, seed, budget, grading && option.move.trade ? 8 : 7);
      if (grading) (option.samples ??= []).push(equity(batch));
      const combined = total();
      if (round) add(combined, option, round);
      add(combined, batch, 1);
      Object.assign(option, average(combined, round + 1));
      if (option.forced) {
        option.win = 1;
        option.draw = 0;
        option.worst = Math.max(option.bound, option.worst);
        option.value = Math.max(option.bound, option.value);
      }
    }
    if (!grading && round >= 1) {
      const cutoff = Math.max(...options.map(equity)) - .16 / Math.sqrt(round);
      active = active.filter(o => equity(o) >= cutoff);
      if (active.length === 1 && !options.some(o => o.exact)) break;
    }
  }
  return options.sort((a,b) => Number(b.forced) - Number(a.forced) || compare(b,a));
}

function extremeReason(view, top, second) {
  const contrast = second && replyContrast(view, top.move, second.move);
  if (top.forced) return contrast || 'It found a way to guarantee a win regardless of the draw.';
  if (contrast && Math.abs(equity(top) - equity(second)) > 1e-9) return contrast;
  if (!second) return 'All its legal choices were equivalent.';
  if (Math.abs(equity(top) - equity(second)) <= 1e-9) {
    if (top.worst !== second.worst) return 'With the same expected result, it preferred the safer worst case it found.';
    if (top.value !== second.value) return 'The expected results tied, so it chose the better average score difference.';
    return 'Its top choices tied on both outcome and score, so it took the first.';
  }
  const chance = o => `${(100 * o.win).toFixed(1)}% win, ${(100 * o.draw).toFixed(1)}% draw`;
  return `It estimated ${chance(top)} here versus ${chance(second)} for ${describeMove(second.move)}.`;
}

export function extremeMove(view, explain) {
  if (view.turn === null) return null;
  const legal = moves(view);
  if (legal.length === 1) {
    explain?.('It had no other legal move.');
    return legal[0];
  }
  const [top, second] = analyse(view, 'extreme');
  explain?.(extremeReason(view, top, second));
  return top.move;
}

// Compare paired batches: a lucky seed for one line is also used for its
// rivals. A stable lead over the played move alone doesn't prove which
// alternative to recommend, so check all contenders.
function confidence(options, chosen) {
  if (chosen.forced || options.every(o => o.exact)) return 'Proven';
  if (options.length === 1) return 'Uncertain';
  if (options[0].forced && chosen.exact) return 'Proven';
  const top = options[0];
  for (const other of options.slice(1)) {
    if (top.forced && other.forced) continue;
    if (top.exact && other.exact) continue;
    if (equity(top) - equity(other) < .05) return 'Uncertain';
    const n = top.samples?.length ?? other.samples?.length ?? 0;
    if (n < 4) return 'Uncertain';
    let wins = 0;
    for (let i = 0; i < n; i++) {
      const a = top.forced ? 1 : top.samples?.[i] ?? equity(top);
      const b = other.samples?.[i] ?? equity(other);
      if (a > b) wins++;
    }
    if (wins / n < .875) return 'Uncertain';
  }
  return 'High';
}

export function evaluate(view, actual, level = 'deep') {
  const alternatives = analyse(view, level);
  const chosen = alternatives.find(o => o.id === key(view.board, actual));
  const top = alternatives[0];
  const gap = equity(top) - equity(chosen);
  const loss = gap < 1e-9 ? 0 : Math.min(1, gap);
  const tied = !loss && (chosen.forced || !top.forced);
  const best = tied ? actual : top.move;
  const brilliant = tied && actual.card && alternatives.some(o => o.points >= chosen.points + 2) &&
    alternatives.every(o => o === chosen || equity(chosen) - equity(o) >= .1);
  const certainty = confidence(alternatives, chosen);
  for (const option of alternatives) delete option.samples;
  const rating = certainty === 'Uncertain' && !tied ? 'Possible improvement' :
    brilliant && certainty !== 'Uncertain' ? 'Brilliant' : tied ? 'Best' : loss < .05 ? 'Good' :
    loss < .12 ? 'Inaccuracy' : loss < .25 ? 'Mistake' : 'Blunder';
  return { ...chosen, confidence: certainty, move: actual, best, alternatives, bestWin: tied ? chosen.win : top.win,
    bestValue: tied ? chosen.value : top.value, actualValue: chosen.value,
    cost: loss * 100, rating, quality: 100 * (1 - loss) };
}
