import { DECK, SIZE, label, moves, placement, play, preview, rankOf } from './game.mjs';

const names = ranks => ranks.map(label).join(' or ');
const percent = p => `${+(100 * p).toFixed(1)}%`;
const trades = n => `${n} trade${n === 1 ? '' : 's'}`;

// A natural and a Joker may score on the same rank. Neither that nor extra
// suits make a second threat. Keep steals (zero points) distinct from a pass.
function plays(view, turn = view.turn) {
  const state = turn === view.turn ? view : { ...view, turn };
  const options = new Map();
  for (const move of moves(state)) {
    if (move.card && !options.has(move.rank)) options.set(move.rank, { move, ...preview(state, move) });
  }
  return options;
}

function ranksAt(options, points) {
  const ranks = [];
  for (const [rank, action] of options) if (action.points === points) ranks.push(rank);
  return ranks;
}

function bestPlay(options) {
  let best;
  for (const action of options.values()) if (!best || action.points > best.points) best = action;
  return best;
}

// Before any face-down refill, the opponent's subsequent draws are themselves
// a uniform sample of the public unknowns. Cards taken by the mover reduce the
// number of available draws, not the denominator of that sample.
function misses(hits, size, count) {
  let p = 1;
  for (let i = 0; i < count; i++) p *= 1 - hits / (size - i);
  return p;
}

function tradeOdds(view, refill, budget, targets) {
  const possible = card => targets.includes(rankOf(card));
  const shown = new Set([...view.board, ...view.hands[0], ...view.hands[1], ...view.discard]);
  let hits = 0;
  for (let card = 1; card <= DECK; card++) if (!shown.has(card) && possible(card)) hits++;
  const available = Math.max(0, view.remaining - refill);
  const draws = Math.min(available, budget);
  let miss = misses(hits, view.remaining, draws);
  let count = `${hits} of ${view.remaining} unseen cards`;
  if (budget > draws) {
    // Only reached on misses. If recycling starts during the trades, each
    // previous trade has added one non-target to the discard pile.
    const extra = refill === 4 && view.remaining >= refill ? 4 : 0;
    const size = view.discard.length + draws + extra;
    const recycled = view.discard.filter(possible).length;
    miss *= misses(recycled, size, budget - draws);
    count = `${draws ? count + ' and ' : ''}${recycled} of ${size} recycled cards`;
  }
  return { probability: 1 - miss, budget, count, targets: names(targets) };
}

// Compare two visible replies over the same two turns. A tempting score or
// steal is bait only if another reply actually improves the opponent's net.
function trap(next, replies, bait, rival) {
  if (replies.size < 2 || !bait.length) return;
  const lines = [];
  for (const [rank, { move, points }] of replies) {
    const after = play(next, move);
    const response = bestPlay(plays(after));
    lines.push({ rank, points, response, net: points - (response?.points ?? 0) });
  }
  const safer = lines.reduce((a, b) => a.net >= b.net ? a : b);
  for (const { rank, points, response, net } of lines) {
    if (!bait.includes(rank) || response?.points !== 7 || net >= safer.net) continue;
    const lure = points ? `Taking ${points} points on the ${label(rank)}` : `Stealing the Joker at ${label(rank)}`;
    return `${lure} leaves the ${label(response.move.rank)} worth 7 points. Over the next two plays, ${rival} would be ${safer.net - net} points better off playing the ${label(safer.rank)} instead.`;
  }
}

function difficulty(view, action, patterns, grade) {
  const choices = new Set();
  let top = -1, unique = false;
  for (const move of moves(view)) {
    // Permanently blocked cards are interchangeable trade fodder.
    if (move.trade) {
      const r = rankOf(move.trade), slot = view.board[r - 1];
      choices.add(slot && rankOf(slot) ? 'blocked' : `trade${r}`);
    } else {
      const id = move.redraw ? 'redraw' : move.rank + (rankOf(move.card) ? 0 : SIZE);
      if (choices.has(id)) continue;
      choices.add(id);
      const { points } = preview(view, move);
      if (points >= top) {
        unique = points > top;
        top = points;
      }
    }
  }
  if (choices.size === 1) return 'Forced';
  if (grade?.best?.trade) return 'Strategic';
  const planning = patterns.some(p => ['Setup', 'Trap', 'Sacrifice', 'Calculated risk'].includes(p));
  if (grade?.forced && planning && (action.points < top || patterns.includes('Trap'))) return 'Exceptional';
  if (planning || action.kind === 'trade') return 'Strategic';
  if (patterns.includes('Counterplay')) return 'Tactical';
  if (action.kind === 'place' && unique && action.points === top && (top === 7 ||
    !patterns.some(p => ['Denial', 'Tempo', 'Joker Saving'].includes(p)))) return 'Obvious';
  return 'Tactical';
}

const equity = grade => grade.win + grade.draw / 2;

function alternative(move) {
  if (move.redraw) return 'redrawing';
  if (move.trade) return `trading ${label(rankOf(move.trade))}`;
  return `playing ${rankOf(move.card) ? '' : 'a Joker as '}${label(move.rank)}`;
}

// Compare with the strongest alternative in the relevant group. Giving up
// points is not a sacrifice if a higher score is just as good for the match.
function tradeoffs(view, move, action, grade, note) {
  if (grade.quality < 100 || grade.win < grade.bestWin) return;
  let higher, safer;
  for (const option of grade.alternatives) {
    if (move.card && preview(view, option.move).points > action.points &&
        (!higher || equity(option) > equity(higher))) higher = option;
    if (option.worst > grade.worst && (!safer || equity(option) > equity(safer))) safer = option;
  }
  if (higher && !higher.forced && equity(grade) - equity(higher) >= 0.01) {
    const points = preview(view, higher.move).points;
    note('Sacrifice', `Takes ${action.points} instead of ${points} at ${label(higher.move.rank)} for a higher match value (${percent(equity(grade))} vs ${percent(equity(higher))}).`);
  }
  if (safer && !grade.forced && grade.worst < 0 && grade.win - safer.win >= 0.01) {
    note('Calculated risk', `Compared with ${alternative(safer.move)}, the worst margin seen falls from ${safer.worst} to ${grade.worst}, but the win chance rises from ${percent(safer.win)} to ${percent(grade.win)}.`);
    const deficit = view.scores[1 - view.turn] - view.scores[view.turn];
    if (deficit > 0) note('Comeback', `From ${deficit} ${deficit === 1 ? 'point' : 'points'} behind, the riskier play has a higher estimated chance of winning.`);
  }
}

export function strategy(view, move, grade, players = ['Player 1', 'Player 2']) {
  const patterns = [], reasons = [], threats = [], chances = [];
  let exchange;
  const note = (pattern, reason) => {
    patterns.push(pattern);
    if (pattern === 'Setup') reasons.unshift(reason);
    else reasons.push(reason);
  };
  const seat = view.turn, rival = 1 - seat;
  const who = i => players[i] === 'CPU' ? 'The CPU' : players[i];
  const actor = who(seat), opponent = who(rival);
  const action = preview(view, move);
  const next = play(view, move);
  if (grade?.forced) patterns.push('Forced win');

  if (action.kind === 'trade') {
    note('Preparation', `${actor} can play the new card right away. The trade costs 1 point.`);
  } else if (next.turn !== null) {
    const replies = plays(next);
    const budget = Math.min(next.scores[rival], next.trades[rival], next.hands[rival].length);
    const refill = action.kind === 'redraw' ? 4 : action.kind === 'steal' ? 0 : 1;
    const best = bestPlay(replies);
    function chance(goal, targets) {
      if (!budget) return;
      const odds = tradeOdds(view, refill, budget, targets);
      if (odds.probability > 0) chances.push({ ...odds, goal });
    }
    if (!best) {
      const blocked = budget ? `${opponent} can’t play right now but can try ${trades(budget)} before a redraw.` :
        `${opponent} must redraw and skip a turn.`;
      if (move.card) {
        note('Tempo', blocked);
        if (!budget) note('Exhaust', next.trades[rival] ? `${opponent} can’t pay for a trade.` : `${opponent} can’t trade again this match.`);
      } else threats.push(blocked);
    } else if (best.points) {
      if (action.points > 0 && best.points >= action.points) {
        patterns.push('Counterplay');
        const reply = play(next, best.move);
        const gap = reply.scores[seat] - reply.scores[rival];
        if (best.points === action.points) patterns.push('Equal exchange');
        exchange = { move: best.move, points: best.points, scores: reply.scores, gap, equal: best.points === action.points };
      }
      if (!exchange) threats.push(`${opponent} can play the ${names(ranksAt(replies, best.points))} for ${best.points} points.`);
    }
    const steals = ranksAt(replies, 0);
    if (steals.length) threats.push(`${opponent} can steal a Joker at ${names(steals)} for 0 points.`);
    const wild = move.card && !rankOf(move.card);
    if (wild && !steals.includes(move.rank)) reasons.push(`${opponent} can’t steal the Joker with the cards in hand.`);
    if (budget && !steals.length) {
      const jokers = [];
      next.board.forEach((card, i) => {
        if (card && !rankOf(card)) jokers.push(i + 1);
      });
      if (jokers.length) chance('steal a Joker', jokers);
    }

    if (move.card) {
      const before = plays(view, rival);
      if (action.kind === 'place' && (grade?.best?.trade || grade?.alternatives.some(o => o.move.trade))) patterns.push('Free draw');
      const denied = ranksAt(before, 7).filter(r => replies.get(r)?.points !== 7);
      if (denied.length) note('Denial', `${opponent} can no longer score 7 points on the ${names(denied)}.`);
      if (action.kind === 'place' && !wild && next.hands[seat].some(c => !rankOf(c))) {
        note('Joker Saving', 'Playing a matching card keeps a Joker for any open rank.');
      }
      const hand = plays(view), follow = plays(next, seat);
      const sevens = ranksAt(follow, 7);
      const created = sevens.filter(r => hand.get(r)?.points !== 7);
      if (created.length) {
        if (!best && !budget) {
          const score = next.scores[seat] + 7;
          note('Setup', `${actor} can play the ${names(created)} next for 7 points. After the redraw, that would make the score ${score}–${next.scores[rival]}.`);
        } else note('Setup', `${actor} can play the ${names(created)} for 7 points next turn if the gap stays open.`);
        if (sevens.length > 1) note('Fork', `Playing the ${names(sevens)} scores 7 points. One reply cannot block every gap.`);
        // Any placement inside the boundaries spoils a midpoint, not just
        // taking the midpoint itself. A Joker steal changes neither boundary.
        const targets = [];
        for (const r of sevens) {
          const { left, right } = follow.get(r);
          for (let i = left + 1; i < right; i++) targets.push(i);
        }
        const direct = targets.filter(r => replies.has(r));
        const aim = sevens.length > 1 ? 'block one of those plays' : 'block that play';
        if (direct.length) {
          threats.unshift(`${opponent} can ${aim} by playing the ${names(direct)} without trading.`);
        } else {
          patterns.push('Initiative');
          chance(aim, [...targets, 0]);
        }
      }
      const bait = ranksAt(replies, 7).filter(r => created.length || before.get(r)?.points !== 7);
      if (wild && steals.includes(move.rank)) bait.push(move.rank);
      const trapReason = trap(next, replies, bait, opponent === 'The CPU' ? 'the CPU' : opponent === 'You' ? 'you' : opponent);
      if (trapReason) note('Trap', trapReason);
    }
    if (!patterns.includes('Setup') && budget && best?.points !== 7) {
      const targets = [];
      for (let r = 1; r <= SIZE; r++) {
        if (!next.board[r - 1] && placement(next.board, r).points === 7) targets.push(r);
      }
      if (targets.length) chance('score 7 points', [...targets, 0]);
    }
  }

  if (grade) tradeoffs(view, move, action, grade, note);
  if (!reasons.length && !grade?.cost) {
    if (move.redraw) reasons.push('Redrawing replaces four blocked cards but passes the turn.');
    else if (action.kind === 'steal') reasons.push('The steal scores nothing but adds a Joker to the hand.');
    else reasons.push(`Playing the ${label(move.rank)} scores ${action.points} points${next.turn === null ? ' and ends the game' : ''}.`);
  }
  const best = grade?.best;
  let challenge;
  if (best && grade.cost > 0) {
    const top = grade.alternatives[0];
    challenge = strategy(view, best, { ...grade, ...top, best, bestWin: top.win, cost: 0, quality: 100 }, players).difficulty;
    if (best.trade && !move.trade) patterns.push('Preparation');
  } else challenge = difficulty(view, action, patterns, grade);
  // A scoring reply is available now. Speculative draws come after it,
  // ordered by the points at stake times the chance of finding the card.
  const impact = c => c.probability * (c.goal === 'steal a Joker' ? 1 : 7);
  chances.sort((a,b) => impact(b) - impact(a));
  return { patterns, difficulty: challenge, reasons, threats, chances, exchange };
}
