import { placement, preview, rankOf, SIZE } from './game.mjs';

// Score distinct open ranks at today's prices, assigning Jokers to the best
// uncovered slots. This freezes the board: no future gaps, steals or trade fees.
function potentialOn(board) {
  const slots = [];
  for (let rank = 1; rank <= SIZE; rank++) {
    if (board[rank - 1] === null) slots.push({ rank, points: placement(board, rank).points });
  }
  slots.sort((a, b) => b.points - a.points);
  return ranks => {
    let wild = 0, points = 0;
    for (const rank of ranks) if (!rank) wild++;
    for (const slot of slots) {
      if (!ranks.includes(slot.rank)) {
        if (!wild) continue;
        wild--;
      }
      points += slot.points;
    }
    return points;
  };
}

// Enumerate unordered rank combinations, weighting each by its number of
// physical hands. Taking k copies of a rank with n left has C(n,k) choices.
function meanPotential(value, ranks, pile, count) {
  const copies = Array(SIZE + 1).fill(0);
  for (const card of pile) copies[rankOf(card)]++;
  let total = 0, hands = 0;
  function draw(start, left, weight) {
    if (!left) {
      total += weight * value(ranks);
      hands += weight;
      return;
    }
    for (let rank = start; rank <= SIZE; rank++) {
      const limit = Math.min(left, copies[rank]);
      let ways = weight;
      for (let k = 1; k <= limit; k++) {
        ranks.push(rank);
        ways = ways * (copies[rank] - k + 1) / k;
        draw(rank + 1, left - k, ways);
      }
      ranks.length -= limit;
    }
  }
  draw(0, count, 1);
  return total / hands;
}

function recordDraw(stats, state, next, kind) {
  const value = potentialOn(next.board);
  const ranks = next.hands[state.turn].map(rankOf);
  const actual = value(ranks);
  const count = kind === 'redraw' ? ranks.length : 1;
  // play appends drawn cards, including those from a recycled pile.
  for (let i = ranks.length - count; i < ranks.length; i++) {
    if (!ranks[i]) stats.jokersReceived++;
  }

  // A redraw crossing the pile boundary necessarily takes the entire reserve.
  // Keep those cards fixed and sample only from the *previous* discard pile.
  const recycle = state.reserve.length < count;
  const pool = recycle ? state.discard : state.reserve;
  const needed = recycle ? count - state.reserve.length : count;
  ranks.length -= needed;
  const luck = actual - meanPotential(value, ranks, pool, needed);
  if (kind === 'trade') {
    stats.tradeDraws += count;
    stats.tradeLuck += luck;
  } else {
    stats.draws += count;
    stats.drawLuck += luck;
  }
}

// Opening compares against a uniform four-card hand from the non-seed deck.
// Luck sums actual minus mean hand potential after each draw, holding the move
// fixed. These are opportunity points, not predicted scores or decision grades.
export function summarize(states, plays) {
  const first = states[0];
  const opening = potentialOn(first.board);
  const pool = first.reserve.concat(...first.hands);
  const openingAverage = meanPotential(opening, [], pool, first.hands[0].length);
  const seats = first.hands.map((hand, seat) => ({
    score: states.at(-1).scores[seat],
    sevens: 0, fours: 0, twos: 0, trades: 0, jokersPlayed: 0, steals: 0, skips: 0,
    jokersReceived: hand.reduce((n, card) => n + Number(!rankOf(card)), 0),
    opening: opening(hand.map(rankOf)), openingAverage,
    drawLuck: 0, tradeLuck: 0, draws: 0, tradeDraws: 0
  }));
  for (const [i, move] of plays.entries()) {
    const state = states[i], next = states[i + 1];
    const stats = seats[state.turn];
    const { kind, points } = preview(state, move);
    if (kind === 'steal') {
      stats.steals++;
      continue;
    }
    if (kind === 'trade') stats.trades++;
    else if (kind === 'redraw') stats.skips++;
    else {
      if (points === 7) stats.sevens++;
      else if (points === 4) stats.fours++;
      else stats.twos++;
      if (!rankOf(move.card)) stats.jokersPlayed++;
    }
    if (next.turn !== null) recordDraw(stats, state, next, kind);
  }
  return seats;
}
