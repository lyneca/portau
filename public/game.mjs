export const SIZE = 13;
export const DECK = 56;
export const rankOf = card => card > 52 ? 0 : (card - 1) % SIZE + 1;
const labels = ['Joker','A','2','3','4','5','6','7','8','9','10','J','Q','K'];
export const label = rank => labels[rank];

export function shuffled(random = Math.random) {
  const order = Array.from({ length: DECK }, (_, i) => i + 1);
  for (let i = DECK - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function deal(order, starter) {
  const reserve = order.slice();
  const [seed] = reserve.splice(reserve.findIndex(rankOf), 1);
  const board = Array(SIZE).fill(null);
  board[rankOf(seed) - 1] = seed;
  const hands = [[], []];
  for (const [i, card] of reserve.splice(0, 8).entries()) hands[(starter + i) % 2].push(card);
  return { hands, reserve, board, discard: [], scores: [0, 0], trades: [4, 4], fresh: [], turn: starter };
}

export function visibleState({ reserve, discard, ...publicState }) {
  // Discarded cards are public, but their order after recycling is not.
  return { ...publicState, remaining: reserve.length, discard: discard.slice().sort((a,b) => a - b) };
}

function playable(board, card) {
  const rank = rankOf(card);
  return !rank || board[rank - 1] === null || !rankOf(board[rank - 1]);
}

export function moves(state) {
  const { turn, hands, board, scores, trades, fresh } = state;
  if (turn === null) return [];
  const result = [];
  for (const card of hands[turn]) {
    if (!playable(board, card)) continue;
    const rank = rankOf(card);
    if (rank) result.push({ card, rank });
    else board.forEach((slot, i) => {
      if (slot === null) result.push({ card, rank: i + 1 });
    });
  }
  if (!result.length) result.push({ redraw: true });
  if (scores[turn] > 0 && trades[turn] > 0) {
    for (const card of hands[turn]) if (!fresh.includes(card)) result.push({ trade: card });
  }
  return result;
}

export function preview(state, move) {
  if (!move || state.turn === null) return null;
  const { board, turn, hands, scores, trades, fresh } = state;
  const hand = hands[turn];
  if (move.redraw === true) {
    return hand.some(c => playable(board, c)) ? null : { kind: 'redraw', points: 0 };
  }
  if (move.trade !== undefined) {
    return scores[turn] > 0 && trades[turn] > 0 && hand.includes(move.trade) && !fresh.includes(move.trade)
      ? { kind: 'trade', points: -1 } : null;
  }
  const { card, rank } = move;
  if (!hand.includes(card) || !Number.isInteger(rank) || rank < 1 || rank > SIZE) return null;
  const natural = rankOf(card);
  if (natural && natural !== rank) return null;
  const slot = board[rank - 1];
  if (slot !== null) return natural && !rankOf(slot) ? { kind: 'steal', points: 0 } : null;
  return placement(board, rank);
}

// Open slots have the same value for a matching card and a Joker.
export function placement(board, rank) {
  let left = rank - 1, right = rank + 1;
  while (left > 0 && board[left - 1] === null) left--;
  while (right <= SIZE && board[right - 1] === null) right++;
  const points = !left || right > SIZE ? 2 : rank - left === right - rank ? 7 : 4;
  return { kind: 'place', left, right, points };
}

export function play(state, move) {
  const action = preview(state, move);
  if (!action) return null;
  const { kind, points } = action;
  const seat = state.turn;
  const hands = state.hands.slice();
  const hand = hands[seat] = hands[seat].slice();
  const scores = state.scores.slice();
  scores[seat] += points;
  const next = { ...state, hands, scores, fresh: [], turn: 1 - seat };

  if (kind === 'place' || kind === 'steal') {
    next.board = state.board.slice();
    next.board[move.rank - 1] = move.card;
    const index = hand.indexOf(move.card);
    if (kind === 'steal') {
      hand[index] = state.board[move.rank - 1];
      return next;
    }
    hand.splice(index, 1);
    if (!next.board.includes(null)) {
      next.turn = null;
      return next;
    }
  } else if (kind === 'trade') {
    hand.splice(hand.indexOf(move.trade), 1);
    next.trades = state.trades.slice();
    next.trades[seat]--;
    next.turn = seat;
  } else {
    hand.length = 0;
  }

  // Search projections have no hidden deck. The CPU models the next draw separately.
  if (!state.reserve) return next;
  const count = 4 - hand.length;
  let pile = state.reserve;
  if (pile.length < count) {
    pile = pile.concat(state.discard);
    next.discard = [];
  }
  const drawn = pile.slice(0, count);
  next.reserve = pile.slice(count);
  hand.push(...drawn);
  if (kind === 'trade') {
    next.fresh = state.fresh.concat(drawn);
    next.discard = next.discard.concat(move.trade);
  } else if (kind === 'redraw') {
    next.discard = next.discard.concat(state.hands[seat]);
  }
  return next;
}

export function winner(state) {
  if (state.turn !== null) return undefined;
  return state.scores[0] === state.scores[1] ? -1 : state.scores[0] > state.scores[1] ? 0 : 1;
}
