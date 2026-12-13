import { DECK, SIZE, moves, placement, play, preview, rankOf, shuffled, visibleState } from './game.mjs';

const deck = Array.from({ length: DECK }, (_, i) => i + 1);
function unseen(view, order = deck) {
  const shown = new Set([...view.hands[0], ...view.hands[1], ...view.board, ...view.discard]);
  return order.filter(card => !shown.has(card));
}

function payouts(board) {
  const values = [0];
  board.forEach((slot, i) => values.push(slot ? 0 : placement(board, i + 1).points));
  values[0] = Math.max(...values);
  return values;
}

// Only consider giving up a dead card or a duplicate. When blocked and facing
// a scoring reply, even a long shot can be preferable to passing the turn.
function exchange(view, options) {
  const hand = view.hands[view.turn];
  const trade = options.find(({ trade }) => trade && rankOf(trade) &&
    (!options.some(m => m.card === trade) || hand.some(c => c !== trade && rankOf(c) === rankOf(trade))));
  if (!trade) return null;
  let best = 0;
  for (const move of options) if (move.card) best = Math.max(best, preview(view, move).points);
  if (best === 7) return null;
  const values = payouts(view.board);
  const pool = view.remaining ? unseen(view) : view.discard;
  let gain = 0;
  for (const card of pool) gain += Math.max(0, values[rankOf(card)] - best);
  if (gain > pool.length) return trade;
  if (gain && options[0].redraw && view.hands[1 - view.turn].some(c => values[rankOf(c)])) return trade;
  return null;
}

// Three plies on open cards only. play() on a public view does not refill a
// hand, so a reply can use a stolen Joker, but never a not-yet-drawn card.
function tactics(view, options, depth) {
  let choice, value = -Infinity, immediate = -1, seen = 0;
  for (const move of options) {
    if (move.trade) continue;
    const wild = move.card && !rankOf(move.card);
    const bit = move.redraw ? 1 : 1 << (move.rank + (wild ? SIZE : 0));
    if (seen & bit) continue;
    seen |= bit;
    const { points } = preview(view, move);
    let net = points;
    if (depth > 1) {
      const next = play(view, move);
      if (next.turn !== null) net -= tactics(next, moves(next), depth - 1).value;
    }
    if (net > value || (net === value && (points > immediate ||
        (points === immediate && !wild && !rankOf(choice.card))))) {
      choice = move;
      value = net;
      immediate = points;
    }
  }
  return { move: choice, value };
}

// Stage a miss or a strong draw for the first exchange/response. These are
// illustrative lines, not probability samples. Respect the stock/discard cut.
function stage(state, board, offset, hit) {
  const pile = offset < state.reserve.length ? state.reserve : state.discard;
  const start = pile === state.reserve ? offset : offset - state.reserve.length;
  const values = payouts(board);
  let low = 0, high = 0;
  for (let i = 1; i < pile.length; i++) {
    const points = values[rankOf(pile[i])];
    if (points < values[rankOf(pile[low])]) low = i;
    if (points > values[rankOf(pile[high])]) high = i;
  }
  let pick = hit ? high : low;
  // When a refill precedes the response, leave both possibilities in the
  // pool if we can. Otherwise a lone counter may vanish before a trade.
  if (start && pile.length > 2) {
    let spare = 0;
    while (spare === low || spare === high) spare++;
    [pile[0], pile[spare]] = [pile[spare], pile[0]];
    if (pick === 0) pick = spare;
  }
  [pile[start], pile[pick]] = [pile[pick], pile[start]];
}

// Compare lines with the same short, public-hand policy used by the board
// explorer. These illustrate responses, not guaranteed or recorded draws.
export function examplePlan(view, move, draw) {
  let state = view;
  const line = [];
  let reply = false;
  for (let step = 0; step < 3; step++) {
    const { points } = preview(state, move);
    line.push({ seat: state.turn, move, points });
    state = play(state, move);
    if (move.trade && draw) state.hands[state.turn].push(draw);
    if (state.turn === null || reply) break;
    reply = state.turn !== view.turn;
    move = tactics(state, moves(state), 3).move;
  }
  return line;
}

// Group tactical uses of the replacement by rank. A steal is an alternative
// use, not a card that can fill a gap. Never count it in the headline odds.
export function tradePlan(view, trade, placementMove) {
  const pool = view.remaining ? unseen(view) : view.discard;
  const retained = placementMove?.card && placementMove.card !== trade.trade;
  const traded = play(view, trade);
  const base = retained ? placementMove : tactics(traded, moves(traded), 3).move;
  const after = play(traded, base);
  // The fallback can be a redraw that was illegal before the trade.
  const freeDraw = after.turn !== null && !!base.card && traded.board[base.rank - 1] === null;
  const gaps = [];
  if (freeDraw) {
    after.board.forEach((c, i) => {
      if (!c && placement(after.board, i+1).points === 7 &&
          placement(view.board, i+1).points !== 7) gaps.push(i+1);
    });
  }
  const options = moves(traded);
  const ranks = new Map();
  for (const card of pool) {
    const rank = rankOf(card);
    if (!ranks.has(rank)) ranks.set(rank, { card, rank, count: 0 });
    ranks.get(rank).count++;
  }
  const targets = [], steals = [];
  let hits = 0;
  for (const entry of ranks.values()) {
    const { rank, count } = entry;
    const slot = view.board[rank-1];
    if (slot) {
      if (!rankOf(slot)) steals.push(entry);
      continue;
    }
    const points = rank ? placement(view.board, rank).points : Math.max(...payouts(view.board));
    const contest = gaps.includes(rank) && view.hands[1-view.turn].some(c => rankOf(c) === rank);
    const follow = gaps.includes(rank) && !contest;
    if (rank && !contest && !follow && (gaps.length || options.some(m => m.rank === rank && rankOf(m.card)))) continue;
    entry.points = points;
    entry.contest = contest;
    entry.follow = follow;
    targets.push(entry);
    hits += count;
  }
  const miss = pool.find(c => rankOf(c) && view.board[rankOf(c)-1] && rankOf(view.board[rankOf(c)-1]));
  const fallback = miss && examplePlan(view, trade, miss)[1].move;
  return { targets, steals, hits, size: pool.length, retained, base, freeDraw, gaps, fallback };
}

export function continuation(view, move, variant = 0) {
  const first = preview(view, move);
  if (!first) return [];
  let seed = variant;
  const order = shuffled(() => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000);
  let state = { ...view, reserve: unseen(view, order), discard: order.filter(c => view.discard.includes(c)) };
  const hit = variant % 2 === 1;
  if (first.kind === 'place') {
    // Leave a possible counter in the pile even when there is just one out.
    const after = play(view, move);
    if (after.turn !== null) stage(state, after.board, 1, hit);
  }

  const line = [];
  let traded = false;
  // All non-redraws consume a trade, fill a space or lock in a natural.
  // Consecutive redraws drain the pile until a playable card reaches a hand.
  while (true) {
    if (move.trade && !traded) {
      stage(state, state.board, 0, hit);
      traded = true;
    }
    const { turn, hands, board } = state;
    state = play(state, move);
    const drawn = state.hands[turn].filter(c => !hands[turn].includes(c) && !board.includes(c));
    const next = visibleState(state);
    line.push({ state: next, move, drawn });
    if (next.turn === null) return line;
    const options = moves(next);
    move = exchange(next, options) ?? tactics(next, options, 3).move;
  }
}
