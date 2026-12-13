import { label, moves, play, preview, rankOf, SIZE, visibleState } from './game.mjs';

const suits = ['♠', '♥', '♣', '♦'];
function cardName(card) {
  const rank = rankOf(card);
  return rank ? label(rank) + suits[Math.floor((card - 1) / SIZE)] : 'Joker';
}

export function describeMove(move) {
  if (move.redraw) return 'Redraw four';
  if (move.trade) return `Trade ${cardName(move.trade)}`;
  return rankOf(move.card) ? cardName(move.card) : `Joker as ${label(move.rank)}`;
}

function strongestReply(state, replies = moves(state)) {
  let best;
  for (const move of replies) {
    if (!move.card) continue;
    const { points } = preview(state, move);
    if (!best || points > best.points) best = { move, points };
  }
  return best;
}

// Compare actual options, using only cards already visible at decision time.
export function replyContrast(view, chosen, alternative) {
  if (!chosen.card || !alternative.card) return '';
  const next = play(view, chosen), other = play(view, alternative);
  if (next.turn === null) {
    const lead = next.scores[view.turn] - next.scores[1-view.turn];
    if (lead >= 0) return lead ? 'Filling the last slot secured the win before you could reply.' :
      'Filling the last slot locked in a draw.';
  }
  if (next.turn === null || other.turn === null) return '';
  const alt = describeMove(alternative);
  const a = strongestReply(next), b = strongestReply(other);
  if (b && !a) return `${alt} would have left you a play with ${describeMove(b.move)}. This left you ${next.trades[next.turn] && next.scores[next.turn] ? 'needing a trade or a redraw' : 'no choice but to redraw'}.`;
  if (a && b && b.points > a.points) {
    return `${alt} would have let you score ${b.points} points with ${describeMove(b.move)}. ${a.points ? `Without trading, your best reply was worth ${a.points}.` : 'Your only play without trading was a Joker steal.'}`;
  }
  if (!rankOf(alternative.card) && rankOf(chosen.card) && next.hands[view.turn].includes(alternative.card)) {
    return `Unlike ${alt}, this kept a Joker available for any open rank.`;
  }
  return '';
}

// A chart column ends before the replacement is revealed. Compare each
// intervening decision with the best evaluated line on that same hand.
const firstWin = (result, seat) => seat === 0 ? result.win : 1 - result.win - result.draw;
const subject = name => name === 'CPU' ? 'The CPU' : name;

function revealText(before, after, move, names) {
  const seat = before.turn;
  const drawn = after.hands[seat].filter(c => !before.hands[seat].includes(c) && !before.board.includes(c));
  if (!drawn.length) return 'The estimate changed on re-evaluation without a new card.';
  const hand = options(after, seat);
  const playable = drawn.filter(c => !rankOf(c) || hand.has(rankOf(c)));
  const cards = drawn.map(cardName).join(', ');
  const source = move.trade ? 'in the trade' : move.redraw ? 'in the redraw' : 'after the previous play';
  const start = `${subject(names[seat])} drew ${cards} ${source}.`;
  if (!playable.length) return `${start} ${drawn.length === 1 ? 'That card is blocked.' : 'All four cards are blocked.'}`;
  const points = card => rankOf(card) ? hand.get(rankOf(card)) : Math.max(...hand.values());
  const best = playable.reduce((a,b) => points(b) > points(a) ? b : a);
  return `${start} ${cardName(best)} can ${points(best) ? `score ${points(best)} points` : 'steal a Joker'} on this board.`;
}

function decisionImpact(state, move, names) {
  const seat = state.turn;
  const start = `${subject(names[seat])} ${actionText(state, move, true)}.`;
  if (move.trade) return { text: `${start} The trade cost 1 point and kept the turn.` };
  const next = play(visibleState(state), move);
  if (next.turn === null) return { text: `${start} That filled the last slot. Final score: ${next.scores.join('–')}.`, proven: true };
  const replies = moves(next);
  const rival = subject(names[next.turn]);
  if (replies[0].redraw) {
    const need = rival === 'You' ? 'need' : 'needs';
    return { text: `${start} ${rival} ${replies.length === 1 ? 'must skip and redraw' : `${need} a trade to avoid skipping`}.` };
  }
  const { move: reply, points: score } = strongestReply(next, replies);
  if (!score) return { text: `${start} ${rival} can steal a Joker with ${describeMove(reply)} but can’t score immediately.` };
  const answer = play(next, reply);
  const lead = answer.scores[next.turn] - answer.scores[seat];
  const ceiling = answer.board.reduce((sum,c,i) => sum + (c ? 0 : i === 0 || i === SIZE-1 ? 2 : 7), 0);
  let proof = '';
  if (lead > ceiling) proof = ceiling ? ` That gives a lead of ${lead} with at most ${ceiling} points left to score. The win is guaranteed.` : ' That wins the game.';
  else if (!ceiling && !lead) proof = ' That ends the game in a draw.';
  else if (lead < -ceiling) proof = ' Even that reply leaves the score out of reach.';
  const was = preview({ ...state, turn: next.turn }, reply).points;
  const opened = was < score ? ` That raised the value of the ${label(reply.rank)} from ${was} to ${score} points.` : '';
  return {
    text: `${start}${opened} ${rival} can answer with ${describeMove(reply)} for ${score} points (${answer.scores.join('–')}).${proof}`,
    proven: lead > ceiling
  };
}

export function swingBreakdown(match, previous, turn) {
  const { results, states, plays, names } = match;
  const steps = [];
  let value = previous?.shares[0];
  for (let i = previous ? previous.i + 1 : 0; i <= turn.i; i++) {
    const grade = results[i];
    const seat = states[i].turn;
    const before = firstWin(grade.alternatives[0], seat);
    const after = firstWin(grade, seat);
    if (value !== undefined && Math.abs(before - value) >= .005) {
      steps.push({ i, delta: before - value, reveal: true,
        text: revealText(states[i-1], states[i], plays[i-1], names) });
    }
    if (Math.abs(after - before) >= .005 || i === turn.i) {
      steps.push({ i, delta: after - before, ...decisionImpact(states[i], plays[i], names) });
    }
    value = after;
  }
  return steps;
}

// Results are indexed by position: 0 is the deal, i+1 follows decision i.
export function turningPoints(states, positions, seat) {
  const changes = [];
  let lastWin, lost;
  for (let i = 0; i < states.length - 1; i++) {
    if (!positions[i]) continue;
    const before = positions[i].winner, after = positions[i+1].winner;
    if (before === seat && states[i].turn === seat) lastWin = i;
    if (before === after) continue;
    if (after === 1-seat) lost = i;
    else lost = undefined;
    changes.push({ i, before, after });
  }
  return { changes, lastWin, lost };
}

function actionText(view, move, past) {
  if (move.redraw) return past ? 'skipped the turn for four new cards' : 'skip the turn for four new cards';
  if (move.trade) return `${past ? 'traded' : 'trade'} ${cardName(move.trade)}`;
  const { kind, points } = preview(view, move);
  if (kind === 'steal') return `${past ? 'took' : 'take'} the Joker with ${cardName(move.card)}`;
  return `${past ? 'played' : 'play'} ${describeMove(move)} for ${points} points`;
}

// Rank the decision as it looked at the time, not the luck of the next draw.
export function biggestMisses(match, seat) {
  const misses = [];
  match.results.forEach((grade, i) => {
    if (match.states[i].turn === seat && grade.mistake) misses.push({ i, grade });
  });
  misses.sort((a,b) => b.grade.cost - a.grade.cost);
  return misses.slice(0, 3).map(({ i, grade }) => {
    const view = match.states[i];
    const played = actionText(view, match.plays[i], true);
    const better = actionText(view, grade.best, false);
    const best = grade.alternatives[0];
    let why;
    if (best.forced) why = 'That would have guaranteed a win with correct play.';
    else if (grade.mistake === 'Exposed Joker') {
      const rival = match.names[1-seat];
      why = `That stops ${rival === 'CPU' ? 'the CPU' : rival} from taking the Joker right away.`;
    }
    else if (grade.mistake === 'Missed defense' || grade.mistake === 'Opened midpoint') {
      why = 'That takes away a seven-point reply.';
    } else if (grade.best.trade) why = 'For 1 point, the replacement could be played on the same turn.';
    else if (match.plays[i].trade) why = 'That saves 1 point and avoids relying on the next card.';
    else if (grade.mistake === 'Spent Joker') why = 'That keeps the Joker for a later turn.';
    else {
      const wins = best.win - grade.win;
      const avoidLoss = wins + best.draw - grade.draw;
      const target = wins >= avoidLoss ? 'winning' : 'avoiding a loss';
      const chance = wins >= avoidLoss ? grade.win : grade.win + grade.draw;
      why = `The estimated chance of ${target} rises from ${Math.round(chance*100)}% to ${Math.round((chance + Math.max(wins,avoidLoss))*100)}%.`;
    }
    return { i, text: `${match.names[seat]} ${played}. Instead, ${better}. ${why}` };
  });
}

// Count ranks, not suits or different ways to play a Joker. A zero is a
// playable steal, distinct from a missing (blocked) rank.
function options(state, seat) {
  const points = new Map();
  if (state.turn === null) return points;
  const view = state.turn === seat ? state : { ...state, turn: seat };
  for (const move of moves(view)) {
    if (move.card && !points.has(move.rank)) points.set(move.rank, preview(view, move).points);
  }
  return points;
}

function midpoints(hand, other) {
  const ranks = [];
  for (const [rank, points] of hand) {
    if (points === 7 && other.get(rank) !== 7) ranks.push(rank);
  }
  return ranks;
}

// play() on the public projection leaves all unknown draws out of the hand.
function outcome(view, move) {
  const action = preview(view, move);
  if (action.kind === 'trade' || action.kind === 'redraw') return action;
  const seat = view.turn;
  const next = play(view, move);
  const wild = !rankOf(move.card);
  return {
    ...action, name: describeMove(move), wild,
    finished: next.turn === null,
    thief: wild && next.turn !== null && view.hands[1 - seat].find(c => rankOf(c) === move.rank),
    own: options(next, seat), rival: options(next, 1 - seat)
  };
}

// Count turns, not ranks: a reply can only take one midpoint. An avoidable
// opening has a known alternative that allows no immediate seven at all.
export function tactics(view, move) {
  if (!move.card) return null;
  const after = outcome(view, move);
  if (after.finished || after.kind !== 'place') return null;
  const before = options(view, 1 - view.turn);
  const opened = midpoints(after.rival, before).length > 0;
  const avoidable = opened && moves(view).some(other => {
    if (!other.card || other.rank === move.rank) return false;
    const reply = outcome(view, other).rival;
    return !Array.from(reply.values()).includes(7);
  });
  return {
    opened, avoidable, denied: midpoints(before, after.rival).length > 0,
    exposed: !!after.thief, dependent: !after.own.size
  };
}

function summary(view, move, result, hand) {
  const { name, kind, points, left, right, finished } = result;
  if (kind === 'redraw') return 'Redrawing replaces all four blocked cards for free but passes the turn';
  if (kind === 'trade') {
    const card = cardName(move.trade);
    const rank = rankOf(move.trade);
    const duplicate = view.hands[view.turn].some(c => c !== move.trade && rankOf(c) === rank);
    let value;
    if (rank && !hand.has(rank)) value = 'replaces a blocked card';
    else if (duplicate) value = 'exchanges a spare copy';
    else if (!rank) value = 'gives up a wild card';
    else if (!hand.get(rank)) value = 'gives up a Joker steal';
    else value = `gives up a ${hand.get(rank)}-point card`;
    return `Trading ${card} ${value} and costs 1 point without passing`;
  }
  if (kind === 'steal') return `${name} takes the Joker for 0 points instead of drawing`;
  if (finished) return `${name} scores ${points} and fills the last slot, ending the game`;
  if (points === 7) return `${name} hits the midpoint between ${label(left)} and ${label(right)} for 7 points`;
  if (points === 4) return `${name} scores 4 points inside the gap between ${label(left)} and ${label(right)}`;
  return `${name} scores 2 points outside the occupied ranks`;
}

function compare(view, actual, best, a, b, hand, rival) {
  const x = a.name, y = b.name;
  if (actual.trade || best.trade || actual.redraw || best.redraw) {
    const issue = actual.trade ? (best.trade ? 'Trade selection' : 'Costly trade') : 'Missed trade';
    return [issue, `${summary(view, actual, a, hand)}. ${summary(view, best, b, hand)}.`];
  }
  if (a.thief && !b.thief) {
    return ['Exposed Joker', `${x} lets ${cardName(a.thief)} steal the Joker. ${y} avoids that risk.`];
  }
  const [threat] = midpoints(a.rival, b.rival);
  if (threat && !midpoints(b.rival, a.rival).length) {
    const existing = rival.get(threat) === 7;
    return [existing ? 'Missed defense' : 'Opened midpoint',
      `${x} ${existing ? 'leaves' : 'opens'} a 7-point midpoint at ${label(threat)} for the opponent. ${y} denies it.`];
  }
  if (b.kind === 'steal' && a.kind !== 'steal') {
    return ['Missed Joker steal', `${x} takes ${a.points} now. ${y} scores nothing but adds a Joker that can fill any open rank.`];
  }
  if (b.points > a.points) {
    const gain = b.points === 7 ? 'takes the midpoint for 7 points' : `scores ${b.points} points`;
    return [b.points === 7 ? 'Missed midpoint' : 'Missed points', `${x} scores ${a.points} points. ${y} ${gain} instead.`];
  }
  if (a.wild && !b.wild && !a.finished) {
    return ['Spent Joker', `${x} uses a wild card. ${y} keeps the Joker for any remaining gap.`];
  }
  const reply = Math.max(0, ...a.rival.values()), limit = Math.max(0, ...b.rival.values());
  if (reply > limit) {
    return ['Missed defense', `${x} allows a ${reply}-point reply. ${y} limits the opposing hand to ${limit} points before trades.`];
  }
  const [setup] = midpoints(b.own, a.own);
  if (setup) {
    return ['Missed setup', `Unlike ${x}, ${y} keeps a 7-point play at ${label(setup)} in hand if the gap survives the reply.`];
  }
  if (b.own.size > a.own.size) {
    const ranks = a.own.size === 1 ? '1 playable rank' : `${a.own.size} playable ranks`;
    return ['Hand flexibility', `${x} leaves ${ranks} before drawing. ${y} keeps ${b.own.size} available.`];
  }
  const now = a.points === b.points ? `${x} and ${y} both score ${a.points} points` : `${x} scores ${a.points} points and ${y} scores ${b.points} points`;
  return ['Follow-up play', `${now}. After likely replies and draws, ${y} gives a better chance of a favorable result.`];
}

export function explain(view, actual, evaluation) {
  const { best, cost, rating } = evaluation;
  const a = outcome(view, actual);
  const hand = options(view, view.turn);
  // Match the whole-percent forecast for the mover, not the opponent or
  // the final result. A displayed zero can still be a rounded estimate.
  if (Math.round(evaluation.win * 100) === 0) {
    return { outcomeOnly: true, reason: `${summary(view, actual, a, hand)}.`, notes: [], mistake: null };
  }
  const rival = actual.card ? options(view, 1 - view.turn) : null;
  const [issue, reason] = cost > 0
    ? compare(view, actual, best, a, outcome(view, best), hand, rival)
    : [null, `${summary(view, actual, a, hand)}.`];
  const notes = [];
  const mistake = rating === 'Inaccuracy' || rating === 'Mistake' || rating === 'Blunder' ? issue : null;
  if (a.finished) return { reason, notes, mistake };

  if (rating === 'Brilliant') {
    const immediate = Math.max(0, ...hand.values());
    if (immediate > a.points) notes.push(`Passed up a ${immediate}-point play now for a stronger projected finish.`);
  }
  if (actual.trade) {
    if (issue === 'Costly trade') notes.push('The expected benefit of the draw falls short of the 1-point fee.');
    else if (!hand.size) notes.push('A playable replacement could save the turn instead of skipping it.');
    else if (!issue) notes.push('The trade keeps the turn, so the replacement can be played immediately.');
  } else if (a.kind === 'place') {
    if (a.thief && issue !== 'Exposed Joker') notes.push(`${cardName(a.thief)} can steal this Joker for 0 points.`);
    else if (a.wild && !a.thief) notes.push('The opponent has no matching card to steal this Joker now.');
    if (issue !== 'Opened midpoint' && issue !== 'Missed defense') {
      const opened = midpoints(a.rival, rival);
      if (opened.length) notes.push(`The opponent can now play the ${opened.map(label).join(' or ')} for 7 points.`);
    }
    const denied = midpoints(rival, a.rival);
    if (denied.length) notes.push(`Denied the opponent a 7-point play at ${denied.map(label).join(' and ')}.`);
    const [setup] = midpoints(a.own, hand);
    if (setup) notes.push(`If the gap stays open, playing the ${label(setup)} next turn scores 7 points.`);
    if (!a.own.size && issue !== 'Hand flexibility') notes.push('No playable card remains in hand before the draw.');
    else if (!a.wild && view.hands[view.turn].some(c => !rankOf(c))) notes.push('Playing a suited card keeps a Joker available.');
  }
  return { reason, notes, mistake };
}
