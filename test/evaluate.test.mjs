import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../public/evaluate.mjs';
import { deal, moves, play, visibleState } from '../public/game.mjs';

const deck = Array.from({ length: 56 }, (_, i) => i + 1);
function endgame(hands, gaps, scores = [6, 9]) {
  const board = deck.slice(0, 13).map(c => gaps.includes(c) ? null : c);
  const reserve = deck.filter(c => !board.includes(c) && !hands.flat().includes(c));
  return { board, hands, reserve, scores, turn: 1, trades: [0, 0], fresh: [], discard: [] };
}

test('winning plays are equally good even when a trade costs a point', () => {
  const state = endgame([[14, 15, 16, 17], [7, 53, 18, 19]], [7]);
  state.trades[1] = 1;
  for (const card of [7, 53]) {
    const move = { card, rank: 7 };
    const result = evaluate(visibleState(state), move);
    assert.equal(result.bestValue, 10);
    assert.equal(result.actualValue, 10);
    assert.equal(result.rating, 'Best');
    assert.equal(result.quality, 100);
    assert.deepEqual(result.best, move);
  }
  const result = evaluate(visibleState(state), { trade: 18 });
  assert.equal(result.actualValue, 9);
  assert.equal(result.cost, 0);
  assert.equal(result.rating, 'Best');
  assert.equal(result.forced, true);
});

test('a steal passes the turn, scores nothing and draws nothing before a winning reply', () => {
  const state = endgame([[20, 14, 15, 16], [7, 17, 18, 19]], [7]);
  state.board[3] = 53;
  state.reserve = state.reserve.filter(c => c !== 53).concat(4);
  const result = evaluate(visibleState(state), { card: 17, rank: 4 });
  assert.deepEqual(result.best, { card: 7, rank: 7 });
  assert.equal(result.actualValue, -4);
  assert.equal(result.cost, 100);
  assert.equal(result.rating, 'Blunder');
});

test('only the stock is drawable until recycling, and a fresh draw cannot be traded', () => {
  const state = endgame([[20, 14, 15, 16], [17, 18, 19, 21]], [7]);
  state.trades[1] = 1;
  state.fresh = [17, 18, 19];
  state.discard = state.reserve.filter(c => c !== 7);
  state.reserve = [7];
  const result = evaluate(visibleState(state), { redraw: true });
  assert.deepEqual(result.best, { trade: 21 });
  assert.equal(result.bestValue, 9);
  assert.equal(result.actualValue, -4);
  assert.equal(result.cost, 100);
});

test('trading despite a playable Ace can secure a midpoint before the opponent', () => {
  const state = endgame([[27, 20, 15, 16], [14, 17, 18, 19]], [1, 7]);
  state.trades[1] = 1;
  state.fresh = [14, 17, 18];
  state.discard = state.reserve.filter(c => c !== 7);
  state.reserve = [7];
  const result = evaluate(visibleState(state), { card: 14, rank: 1 });
  assert.deepEqual(result.best, { trade: 19 });
  const trade = play(state, result.best);
  const final = play(play(trade, { card: 7, rank: 7 }), { card: 27, rank: 1 });
  assert.equal(result.bestValue, final.scores[1] - final.scores[0]);
  assert.equal(result.cost, 100);
});

test('sacrificing a seven to avoid having the last playable card blocked is brilliant', () => {
  // The opponent can cover 2 and 3 but not 5. Take the contested 2 for
  // four now, then the uncontested 5 for seven after their forced 3.
  const state = endgame([[15, 3, 19, 20], [2, 5, 14, 17]], [2, 3, 5]);
  state.discard = state.reserve.filter(c => c > 26 || c === 16 || c === 18);
  state.reserve = state.reserve.filter(c => !state.discard.includes(c));
  const result = evaluate(visibleState(state), { card: 2, rank: 2 });
  assert.equal(result.rating, 'Brilliant');
  assert.equal(result.actualValue, 7);
  assert.equal(result.cost, 0);
});

test('a blocked rival must pass after Joker as Ace, unless they can trade', () => {
  const s = endgame([[19,16,34,18], [17,20,53,15]], [1,2,13], [19,17]);
  s.board[9] = 54;
  s.reserve = s.reserve.filter(c => c !== 54).concat(10);
  s.trades[1] = 1;
  const move = { card:53, rank:1 };
  const win = evaluate(visibleState(s), move);
  assert.equal(win.forced, true);
  assert.equal(win.bound, 5);
  assert.equal(win.quality, 100);
  assert.equal(win.win, 1);
  s.trades[0] = 1;
  const risk = evaluate(visibleState(s), move);
  assert.equal(risk.forced, false);
  assert.ok(risk.win < 1 && risk.win > 0);
});

test('a guaranteed draw beats losing and counts as half a win', () => {
  const s = endgame([[20,14,15,16], [7,17,18,19]], [7], [16,9]);
  s.board[3] = 53;
  s.reserve = s.reserve.filter(c => c !== 53).concat(4);
  const result = evaluate(visibleState(s), { card:17, rank:4 });
  assert.deepEqual(result.best, { card:7, rank:7 });
  assert.equal(result.quality, 50);
  assert.equal(result.worst, -14);
  const draw = evaluate(visibleState(s), result.best);
  assert.equal(draw.draw, 1);
  assert.equal(draw.forced, false);
  assert.equal(draw.exact, true);
});

test('equivalent suits receive identical grades without mutating the public state', () => {
  const first = [1, 7, 2, 20, 3, 8, 4, 10, 5];
  const s = deal(first.concat(deck.filter(c => !first.includes(c))), 0);
  const view = visibleState(s);
  const before = structuredClone(view);
  const a = evaluate(view, { card: 7, rank: 7 });
  const b = evaluate(view, { card: 20, rank: 7 });
  assert.equal(a.actualValue, b.actualValue);
  assert.equal(a.cost, b.cost);
  assert.equal(a.rating, b.rating);
  assert.ok(moves(view).some(m => m.card === a.best.card && m.rank === a.best.rank));
  assert.deepEqual(view, before);
});

test('a forced redraw followed by an opposing finish is valued from the mover’s seat', () => {
  const s = endgame([[7, 14, 15, 16], [17, 18, 19, 21]], [7]);
  s.discard = s.reserve.splice(1);
  const result = evaluate(visibleState(s), { redraw: true });
  assert.deepEqual(result.best, { redraw: true });
  assert.equal(result.actualValue, -4);
  assert.equal(result.cost, 0);
  assert.equal(result.rating, 'Best');
});
