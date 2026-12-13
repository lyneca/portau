import test from 'node:test';
import assert from 'node:assert/strict';
import { rankOf, SIZE } from '../public/game.mjs';
import { biggestMisses, describeMove, explain, tactics } from '../public/insights.mjs';

const move = (card, rank = rankOf(card)) => ({ card, rank });
function position(hand, rival, occupied = [1, 9]) {
  const board = Array(SIZE).fill(null);
  for (const card of occupied) board[rankOf(card) - 1] = card;
  return { board, hands: [rival, hand], turn: 1, scores: [4, 2], trades: [4, 4],
    fresh: [], remaining: 48 - occupied.length, discard: [] };
}
const best = move => ({ best: move, cost: 0, rating: 'Best' });
const missed = move => ({ best: move, cost: 3, rating: 'Mistake' });

test('opening highlights rank only the selected player’s misses, without padding', () => {
  const view = position([4,5,6,7], [2,3,10,12]);
  const match = { names: ['Player 1','Player 2'], results: [], plays: [], states: [] };
  function add(seat, cost, mistake) {
    match.states.push(seat ? view : { ...view, hands: view.hands.slice().reverse(), turn: 0 });
    match.plays.push(move(4));
    match.results.push({ cost, mistake, best: move(5), win: 1-cost/100, draw: 0,
      alternatives: [{ win: 1, draw: 0, forced: true }] });
  }
  add(0, 90, 'Missed midpoint');
  add(1, 3, null);
  assert.deepEqual(biggestMisses(match, 1), []);
  add(1, 8, 'Missed midpoint');
  const one = biggestMisses(match, 1);
  assert.equal(one.length, 1);
  assert.match(one[0].text, /Player 2 played 4♠ for 4 points.*play 5♠ for 7 points.*guaranteed a win/);
  for (const cost of [17,10,23]) add(1, cost, 'Missed midpoint');
  assert.deepEqual(biggestMisses(match, 1).map(m => m.i), [5,3,4]);
  assert.deepEqual(biggestMisses(match, 0).map(m => m.i), [0]);
});

test('a displayed 0% win chance keeps the play but omits advice and biggest misses', () => {
  const view = position([4,5,6,7], [2,3,10,12]);
  const actual = move(4);
  for (const win of [0, .0049, .005]) {
    const grade = { ...missed(move(5)), win, draw: .2, alternatives: [{win: .6, draw: .1}] };
    const result = explain(view, actual, grade);
    const match = { names: ['CPU','You'], results: [{ ...grade, ...result }], states: [view], plays: [actual] };
    if (win < .005) {
      assert.equal(result.outcomeOnly, true);
      assert.match(result.reason, /4♠.*4 points/);
      assert.doesNotMatch(result.reason, /5♠/);
      assert.deepEqual(biggestMisses(match, 1), []);
    } else {
      assert.match(biggestMisses(match, 1)[0].text, /5♠/);
    }
  }
});

test('short move names distinguish suits, wild choices, trades and the blocked redraw', () => {
  assert.equal(describeMove(move(13)), 'K♠');
  assert.equal(describeMove(move(14)), 'A♥');
  assert.equal(describeMove(move(37)), 'J♣');
  assert.equal(describeMove(move(55, 12)), 'Joker as Q');
  assert.equal(describeMove({ trade: 49 }), 'Trade 10♦');
  assert.equal(describeMove({ trade: 53 }), 'Trade Joker');
  assert.match(describeMove({ redraw: true }), /redraw/i);
});

test('opening a midpoint matters only if a visible opposing card can use it', () => {
  const view = position([7, 6, 3, 10], [4, 11, 12, 13]);
  const before = structuredClone(view);
  const opened = explain(view, move(7), missed(move(6)));
  assert.deepEqual(view, before);
  assert.match(opened.reason, /7♠.*7-point midpoint at 4.*6♠/);
  assert.match(opened.mistake, /midpoint/i);
  assert.equal(tactics(view, move(7)).avoidable, true);
  assert.equal(tactics({ ...view, hands: [view.hands[0], [7,20,33,46]] }, move(7)).avoidable, false);
  view.hands[0][0] = 53;
  assert.equal(explain(view, move(7), missed(move(6))).mistake, opened.mistake);
  view.hands[0][0] = 2;
  const safe = explain(view, move(7), best(move(7)));
  assert.doesNotMatch(safe.notes.join(' '), /opponent.*7 points/i);
});

test('defense distinguishes a pre-existing seven from a newly opened one', () => {
  const view = position([10, 4, 3, 7], [5, 11, 12, 13]);
  const missedDefense = explain(view, move(10), missed(move(4)));
  assert.match(missedDefense.reason, /leaves.*midpoint at 5.*4♠/);
  const defense = explain(view, move(4), best(move(4)));
  assert.match(defense.notes.join(' '), /denied.*7-point.*5/i);
  assert.equal(defense.mistake, null);
  const setup = explain(view, move(7), best(move(7)));
  assert.match(setup.notes.join(' '), /gap stays open.*4 next turn scores 7 points/i);
});

test('a visible match can steal a Joker, except on the last placement', () => {
  const hand = [53, 5, 16, 17], rival = [18, 15, 23, 24];
  const risk = explain(position(hand, rival), move(53, 5), missed(move(5)));
  assert.match(risk.reason, /5♥.*steal.*5♠/);
  assert.match(risk.mistake, /joker/i);
  const last = position(hand, rival, [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13]);
  const finish = explain(last, move(53, 5), best(move(5)));
  assert.match(finish.reason, /last slot/);
  assert.equal(tactics(position(hand, rival, [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13]), move(53, 5)), null);
  assert.deepEqual(finish.notes, []);
  assert.equal(finish.mistake, null);
});

test('a zero-point steal is a live option even when no scoring card remains', () => {
  const view = position([6, 19, 14, 15], [3, 4, 11, 12], [1, 2, 9]);
  assert.match(explain(view, move(6), best(move(6))).notes.join(' '), /no playable/i);
  view.board[1] = 53;
  assert.doesNotMatch(explain(view, move(6), best(move(6))).notes.join(' '), /no playable/i);
  assert.match(explain(view, move(15), best(move(15))).reason, /takes the Joker for 0/);
});

test('trade coaching weighs the fee against a scoring move or a free redraw', () => {
  const view = position([14, 5, 3, 4], [2, 6, 7, 8]);
  const trade = { trade: 14 };
  const costly = explain(view, trade, missed(move(5)));
  assert.match(costly.reason, /A♥.*blocked.*1 point.*5♠.*midpoint/);
  assert.match(costly.notes.join(' '), /falls short/);
  assert.match(costly.mistake, /trade/i);
  const close = explain(view, trade, { best: move(5), cost: 0.1, rating: 'Good' });
  assert.equal(close.mistake, null);
  const blocked = position([14, 15, 22, 27], [3, 4, 5, 6], [1, 2, 9]);
  const skipped = explain(blocked, { redraw: true }, missed(trade));
  assert.match(skipped.reason, /free.*passes.*A♥.*without passing/);
});
