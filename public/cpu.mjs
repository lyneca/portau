import { label, moves, placement, play, preview, rankOf, DECK, SIZE } from './game.mjs';
import { extremeMove } from './evaluate.mjs';
import { describeMove, replyContrast } from './insights.mjs';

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

// Retain the selected reply in each branch. For a draw, use the branch
// closest to the weighted mean as an example, never the actual deck.
function representative(samples, mean) {
  let closest;
  for (const sample of samples) {
    if (!closest || Math.abs(sample.value - mean) < Math.abs(closest.value - mean)) closest = sample;
  }
  return closest;
}

function search(state, unseen, depth, seat, consider, trace = !!consider) {
  const maximize = state.turn === seat;
  let best = maximize ? -Infinity : Infinity;
  let choice = null, continuation;
  for (const move of moves(state)) {
    // Trades do not consume a ply. The policy decides on them before searching.
    if (move.trade) continue;
    let value, reply;
    if (depth === 1) {
      value = state.scores[seat] - state.scores[1 - seat] + preview(state, move).points;
    } else {
      const next = play(state, move);
      if (next.turn === null) value = next.scores[seat] - next.scores[1 - seat];
      else {
        let weighted = 0, count = 0;
        const samples = trace && depth === 3 ? [] : null;
        // Only the opening draw can be played within this three-ply search.
        if (depth === 3 && move.card && state.board[move.rank - 1] === null) {
          const hand = next.hands[seat];
          for (const cards of unseen) {
            if (!cards.length) continue;
            hand.push(cards[0]);
            const branch = search(next, unseen, depth - 1, seat, null, trace);
            samples?.push(branch);
            weighted += cards.length * branch.value;
            count += cards.length;
            hand.pop();
          }
        }
        if (count) {
          value = weighted / count;
          if (samples) reply = representative(samples, value);
        } else {
          reply = search(next, unseen, depth - 1, seat, null, trace);
          value = reply.value;
        }
      }
    }
    consider?.(move, value, reply);
    if ((maximize ? value > best : value < best) ||
        (value === best && preferred(move, choice))) {
      best = value;
      choice = move;
      if (trace) continuation = reply;
    }
  }
  return { move: choice, value: best, reply: continuation };
}

// A dead card or a duplicate can be traded without sacrificing a scoring option.
// Compare the immediate upside across every unseen copy with the one-point fee.
function usefulTrade(view, options, pool, explain) {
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
  let hits = 0, ceiling = 0;
  for (const card of pool) {
    const rank = rankOf(card);
    const points = rank ? values[rank - 1] : wild;
    if (points > best) {
      gain += points - best;
      hits++;
      ceiling = Math.max(ceiling, points);
    }
  }
  if (gain <= pool.length) return null;
  if (explain) {
    const type = options.some(m => m.card === trade.trade) ? 'duplicate' : 'blocked card';
    explain(`It could give up a ${type} without losing a scoring option. ${hits} of ${pool.length} unseen cards beat its best score of ${best}, with up to ${ceiling} points available.`);
  }
  return trade;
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
function deepSearch(state, pool, depth, consider, trace = !!consider) {
  const choices = candidates(state, depth);
  if (depth === 1) return { value: choices[0].points, move: choices[0].move };
  let best = -Infinity, choice = null, continuation;
  for (const { move, points } of choices) {
    const next = play(state, move);
    let value = points;
    let reply;
    if (next.turn !== null) {
      const hand = next.hands[state.turn];
      const needed = 4 - hand.length;
      // A card drawn in the last two plies cannot be played in this search.
      if (depth > 2 && needed && pool.length >= needed) {
        const samples = Math.min(depth === 5 ? 5 : 2, pool.length);
        let replies = 0;
        const branches = trace ? [] : null;
        for (let i = 0; i < samples; i++) {
          const remaining = pool.slice();
          for (let j = 0; j < needed; j++) {
            const fraction = ((i + .5) / samples + j / needed) % 1;
            const index = Math.floor(fraction * remaining.length);
            hand.push(remaining.splice(index, 1)[0]);
          }
          const branch = deepSearch(next, remaining, depth - 1, null, trace && depth === 5);
          branches?.push(branch);
          replies += branch.value;
          hand.length -= needed;
        }
        value -= replies / samples;
        if (branches) reply = representative(branches, replies / samples);
      } else {
        reply = deepSearch(next, pool, depth - 1, null, trace && depth === 5);
        value -= reply.value;
      }
    }
    consider?.(move, value, reply);
    if (value > best || (value === best && preferred(move, choice))) {
      best = value;
      choice = move;
      if (trace) continuation = reply;
    }
  }
  return { move: choice, value: best, reply: continuation };
}

function example(view, move, reply, alternative) {
  if (!reply) return '';
  const next = play(view, move);
  const response = reply.move;
  const points = preview(next, response).points;
  const first = response.redraw ? 'you redrew' : points ?
    `you scored ${points} points with ${describeMove(response)}` : `you stole a Joker with ${describeMove(response)}`;
  const answer = reply.reply?.move;
  if (!answer) return `In one line it considered, ${first} and the game ended.`;
  if (answer.redraw) return `It considered what would happen if ${first} and it had to redraw.`;
  const after = play(next, response);
  const drawn = !after.hands[view.turn].includes(answer.card);
  const score = after.board[answer.rank - 1] ? 0 : placement(after.board, answer.rank).points;
  if (drawn) {
    const needed = rankOf(answer.card) ? `a matching card for the ${label(answer.rank)}` : 'a Joker';
    const payoff = score ? `score ${score} points on the ${label(answer.rank)}` : `steal the Joker on the ${label(answer.rank)}`;
    return `One line depended on drawing ${needed}. If ${first}, it could then ${payoff}.`;
  }
  const card = describeMove(answer);
  // Compare the same reply on both boards, but only if it is legal on both.
  if (alternative && score && !response.redraw) {
    const other = play(view, alternative);
    const counter = play(other, response);
    if (counter?.turn === view.turn) {
      let best = 0;
      for (const option of moves(counter)) {
        if (option.card) best = Math.max(best, preview(counter, option).points);
      }
      if (score > best) {
        return `Against ${describeMove(response)}, it could answer with ${card} for ${score} points. After ${describeMove(alternative)} and that same reply, its remaining cards could score at most ${best}.`;
      }
    }
  }
  const follow = score ? `score ${score} points with ${card}` : `steal a Joker with ${card}`;
  return `If ${first}, it could ${follow} from its hand.`;
}

// Keep the runner-up from the actual root search, not a later review.
function searchedMove(view, depth, pool, explain) {
  const seat = view.turn;
  let best, second, reply, high = -Infinity, low = -Infinity;
  function consider(move, value, continuation) {
    if (value > high || (value === high && preferred(move, best))) {
      second = best;
      low = high;
      best = move;
      high = value;
      reply = continuation;
    } else if (value > low) {
      second = move;
      low = value;
    }
  }
  const report = explain && consider;
  const {move} = depth === 5 ? deepSearch(view, pool, depth, report) : search(view, pool, depth, seat, report);
  if (!explain) return move;
  if (!second) {
    explain(move.redraw ? 'A trade wasn’t worth the fee in its estimate.' : 'It had only one distinct play without trading.');
  } else if (high === low) {
    const tie = move.rank !== second.rank ? 'the lower rank' :
      rankOf(second.card) !== rankOf(move.card) ? 'the matching card over a Joker' : 'the first equivalent card';
    const line = depth > 1 ? example(view, move, reply) : '';
    explain(`It rated ${describeMove(second)} equally and picked ${tie}.${line ? ' ' + line : ''}`);
  } else if (depth === 1) {
    explain(`It took the most points available now. ${describeMove(second)} was worth only ${preview(view, second).points}.`);
  } else {
    const contrast = replyContrast(view, move, second);
    if (contrast) explain(contrast);
    else {
      const immediate = preview(view, move).points - preview(view, second).points;
      const alt = describeMove(second);
      const reason = immediate > 0 ? `It took ${immediate} extra points now rather than playing ${alt}.` :
        immediate < 0 ? `It passed up ${-immediate} extra points from ${alt} for a better follow-up.` :
        `${alt} offered the same points up front.`;
      explain(`${reason} ${example(view, move, reply, second)}`.trim());
    }
  }
  return move;
}

export function chooseMove(view, level, random = Math.random, explain) {
  if (view.turn === null) return null;
  if (level === 'extreme') return extremeMove(view, explain);
  const options = moves(view);
  if (level === 'easy') {
    explain?.(options.length === 1 ? 'It had no other legal move.' : `It picked at random from ${options.length} legal moves.`);
    return options[Math.floor(random() * options.length)];
  }
  if (options.length === 1) {
    explain?.('It had no other legal move.');
    return options[0];
  }
  if (level === 'very-hard') {
    const pool = unseenCards(view).flat();
    return usefulTrade(view, options, pool, explain) ?? searchedMove(view, 5, pool, explain);
  }
  if (options[0].redraw) {
    explain?.('It had no playable card and traded for a chance to keep the turn.');
    return options.find(m => m.trade);
  }
  return level === 'hard' ? searchedMove(view, 3, unseenCards(view), explain)
    : searchedMove(view, 1, null, explain);
}
