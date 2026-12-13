import { moves, placement, play, preview, rankOf, DECK, SIZE } from './game.mjs';
import { extremeMove } from './evaluate.mjs';

// Suits are interchangeable. Keep one branch per rank, weighted by copies left.
function unseenCards(view) {
  const visible = new Set([...view.hands[0], ...view.hands[1], ...view.board, ...view.discard]);
  const groups = Array.from({ length: SIZE + 1 }, () => []);
  for (let card = 1; card <= DECK; card++) {
    if (!visible.has(card)) groups[rankOf(card)].push(card);
  }
  return groups;
}

function preferred(move, prior) {
  if (move.rank !== prior.rank) return move.rank < prior.rank;
  return !rankOf(prior.card) && rankOf(move.card) !== 0;
}

function search(state, unseen, depth, seat) {
  const maximize = state.turn === seat;
  let best = maximize ? -Infinity : Infinity;
  let choice = null;
  for (const move of moves(state)) {
    // Trades do not consume a ply. The policy decides on them before searching.
    if (move.trade) continue;
    let value;
    if (depth === 1) {
      value = state.scores[seat] - state.scores[1 - seat] + preview(state, move).points;
    } else {
      const next = play(state, move);
      if (next.turn === null) value = next.scores[seat] - next.scores[1 - seat];
      else {
        let weighted = 0, count = 0;
        // Only the opening draw can be played within this three-ply search.
        if (depth === 3 && move.card && state.board[move.rank - 1] === null) {
          const hand = next.hands[seat];
          for (const cards of unseen) {
            if (!cards.length) continue;
            hand.push(cards[0]);
            weighted += cards.length * search(next, unseen, depth - 1, seat).value;
            count += cards.length;
            hand.pop();
          }
        }
        value = count ? weighted / count : search(next, unseen, depth - 1, seat).value;
      }
    }
    if ((maximize ? value > best : value < best) ||
        (value === best && preferred(move, choice))) {
      best = value;
      choice = move;
    }
  }
  return { move: choice, value: best };
}

// A dead card or a duplicate can be traded without sacrificing a scoring option.
// Compare the immediate upside across every unseen copy with the one-point fee.
function usefulTrade(view, options, pool) {
  const hand = view.hands[view.turn];
  const trade = options.find(m => {
    if (!m.trade) return false;
    const rank = rankOf(m.trade);
    return rank && (!options.some(p => p.card === m.trade) ||
      hand.some(c => c !== m.trade && rankOf(c) === rank));
  });
  if (!trade || !pool.length) return null;
  let best = 0;
  for (const m of options) {
    if (m.card) best = Math.max(best, preview(view, m).points);
  }
  if (best === 7) return null;
  const values = view.board.map((card, i) => card ? 0 : placement(view.board, i + 1).points);
  const wild = Math.max(...values);
  let gain = 0;
  for (const card of pool) {
    const rank = rankOf(card);
    gain += Math.max(0, (rank ? values[rank - 1] : wild) - best);
  }
  return gain > pool.length ? trade : null;
}

// Same-rank suits have identical futures. Search every distinct opening, but
// bound replies when Jokers give both seats a large number of choices.
function candidates(state, depth) {
  const seen = new Set();
  const choices = [];
  for (const m of moves(state)) {
    if (m.trade) continue;
    const key = m.redraw ? 0 : m.rank + (rankOf(m.card) ? 0 : SIZE);
    if (seen.has(key)) continue;
    seen.add(key);
    choices.push({ move: m, points: preview(state, m).points });
  }
  choices.sort((a, b) => b.points - a.points || Number(!rankOf(a.move.card)) - Number(!rankOf(b.move.card)));
  if (depth < 5 && choices.length > 4) choices.length = 4;
  return choices;
}

// Negamax: values are future points for the side to move minus its rival's.
// Sample evenly across the unseen deck, without replacement on each branch.
// Each reply is chosen after the draw; average replies before choosing a move.
function deepSearch(state, pool, depth) {
  const choices = candidates(state, depth);
  if (depth === 1) return { value: choices[0].points };
  let best = -Infinity, choice = null;
  for (const { move, points } of choices) {
    const next = play(state, move);
    let value = points;
    if (next.turn !== null) {
      const hand = next.hands[state.turn];
      const needed = 4 - hand.length;
      // A card drawn in the last two plies cannot be played in this search.
      if (depth > 2 && needed && pool.length >= needed) {
        const samples = Math.min(depth === 5 ? 5 : 2, pool.length);
        let replies = 0;
        for (let i = 0; i < samples; i++) {
          const remaining = pool.slice();
          for (let j = 0; j < needed; j++) {
            const fraction = ((i + .5) / samples + j / needed) % 1;
            const index = Math.floor(fraction * remaining.length);
            hand.push(remaining.splice(index, 1)[0]);
          }
          replies += deepSearch(next, remaining, depth - 1).value;
          hand.length -= needed;
        }
        value -= replies / samples;
      } else {
        value -= deepSearch(next, pool, depth - 1).value;
      }
    }
    if (value > best || (value === best && preferred(move, choice))) {
      best = value;
      choice = move;
    }
  }
  return { move: choice, value: best };
}

export function chooseMove(view, level, random = Math.random) {
  if (view.turn === null) return null;
  if (level === 'extreme') return extremeMove(view);
  const options = moves(view);
  if (level === 'easy') return options[Math.floor(random() * options.length)];
  if (level === 'very-hard') {
    const pool = unseenCards(view).flat();
    return usefulTrade(view, options, pool) ?? deepSearch(view, pool, 5).move;
  }
  if (options[0].redraw) {
    // Try to salvage this turn; otherwise take the free four-card redraw.
    return options.find(m => m.trade) ?? options[0];
  }
  return level === 'hard' ? search(view, unseenCards(view), 3, view.turn).move
    : search(view, null, 1, view.turn).move;
}
