import { label, moves, placement, play, preview, rankOf, visibleState, winner } from './game.mjs';
import { strategy } from './strategy.mjs';

const rankName = rank => ({1: 'Ace', 11: 'Jack', 12: 'Queen', 13: 'King'})[rank] ?? label(rank);
const cardName = card => rankName(rankOf(card));
const ranks = list => list.map(rankName).join(' or ');

function sevens(state, turn) {
  const targets = new Set();
  for (const move of moves({ ...state, turn })) {
    if (move.card && !state.board[move.rank-1] && placement(state.board, move.rank).points === 7) targets.add(move.rank);
  }
  return [...targets];
}

// Describe setups from the hand before the replacement draw. Only the
// recorded continuation can tell us whether the player cashed one in.
export function matchStory(initial, plays, players, reasons) {
  const actor = seat => players[seat] === 'CPU' ? 'The CPU' : players[seat];
  const subject = seat => players[seat] === 'CPU' ? 'the CPU' : players[seat] === 'You' ? 'you' : players[seat];
  const opening = initial.board.filter(Boolean);
  const story = [opening.length === 1 ? `The ${cardName(opening[0])} was on the board. ${actor(initial.turn)} went first.` :
    `Practice started at ${initial.scores.join('–')}. ${actor(initial.turn)} went first.`];
  const setups = [null, null];
  let state = initial;
  for (const [index, move] of plays.entries()) {
    const seat = state.turn, rival = 1 - seat;
    const who = actor(seat), other = subject(rival);
    const next = play(state, move);
    const {kind, points} = preview(state, move);
    const card = move.card && (rankOf(move.card) ? `the ${rankName(move.rank)}` : `a Joker as the ${rankName(move.rank)}`);
    let line;
    if (kind === 'trade') {
      const drawn = next.hands[seat].at(-1);
      line = `${who} spent a point to trade ${rankOf(move.trade) ? 'the' : 'a'} ${cardName(move.trade)} and drew ${rankOf(drawn) ? 'the' : 'a'} ${cardName(drawn)}.`;
    } else if (kind === 'redraw') {
      line = `${who} had no playable cards and skipped a turn to draw four.`;
    } else if (kind === 'steal') {
      line = `${who} used ${card} to steal a Joker instead of scoring.`;
    } else {
      const paidOff = points === 7 && setups[seat]?.targets.includes(move.rank);
      line = paidOff ? `${who} followed through on the ${setups[seat].name}, scoring 7 points with ${card}.` :
        `${who} played ${card} for ${points} points.`;
      if (next.turn !== null) {
        const view = visibleState(state);
        const {patterns} = strategy(view, move, null);
        const has = name => patterns.includes(name);
        const after = play(view, move);
        const gap = next.scores[seat] - next.scores[rival];
        if (has('Setup')) {
          const targets = sevens(after, seat);
          const name = has('Fork') ? 'fork' : 'setup';
          setups[seat] = {targets, name};
          line += ` The ${name} threatened 7 points on the ${ranks(targets)}.`;
          if (has('Initiative') && !has('Exhaust') && !has('Tempo')) line += ` With no direct reply, ${other} lost the initiative.`;
        } else setups[seat] = null;
        if (has('Exhaust')) line += ` The exhaust left ${other} unable to play or trade.`;
        else if (has('Tempo')) line += ` That gained tempo: ${other} needed a successful trade to avoid skipping a turn.`;
        else if (has('Denial')) {
          const remaining = sevens(after, rival);
          const denied = sevens(view, rival).filter(r => !remaining.includes(r));
          line += ` That denial took away ${other === 'you' ? 'your' : other + '’s'} chance to score 7 points on the ${ranks(denied)}.`;
        } else if (has('Trap')) line += ` It was a trap: a tempting reply would leave ${subject(seat)} a stronger follow-up.`;
        else if (!gap) line += ` That tied the game at ${next.scores[seat]} apiece.`;
        else if (gap > 0 && state.scores[seat] <= state.scores[rival]) line = line.replace('.', ` to take a ${next.scores[seat]}–${next.scores[rival]} lead.`);
        else if (has('Joker Saving')) line += ` By matching the rank, ${subject(seat)} saved a Joker for later.`;
      }
    }
    if (kind === 'redraw' || kind === 'steal') setups[seat] = null;
    if (next.turn === null) {
      const win = winner(next);
      if (win === seat) line = `${line.slice(0,-1)} and won ${next.scores[seat]}–${next.scores[rival]}.`;
      else line += win === -1 ? ` The match ended in a ${next.scores.join('–')} draw.` :
        ` ${actor(win)} held on to win ${next.scores[win]}–${next.scores[1-win]}.`;
    }
    const reason = reasons?.[index];
    if (players[seat] === 'CPU' && typeof reason === 'string') line += ` ${reason}`;
    story.push(line);
    state = next;
  }
  return story;
}
