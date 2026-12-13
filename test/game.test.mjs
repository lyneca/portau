import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseMove } from '../public/cpu.mjs';
import { deal, shuffled, rankOf, moves, preview, play, visibleState, winner } from '../public/game.mjs';

const deck = Array.from({ length: 56 }, (_, i) => i + 1);
const move = (card, rank = rankOf(card)) => ({ card, rank });
const order = (...first) => first.concat(deck.filter(c => !first.includes(c)));
const opening = (...cards) => deal(order(...cards), 0);
const redraw = { redraw: true };

test('a random suited seed, two open hands of four, 47 hidden cards and four Jokers', () => {
  const shuffledDeck = shuffled(() => 0.42);
  assert.deepEqual(shuffledDeck.sort((a,b) => a-b), deck);
  const s = deal(order(53,54,55,56,39), 1);
  assert.equal(s.board[12], 39);
  assert.equal(s.board.filter(Boolean).length, 1);
  assert.deepEqual(s.scores, [0,0]);
  assert.deepEqual(s.hands, [[54,56,2,4],[53,55,1,3]]);
  assert.equal(visibleState(s).remaining, 47);
  assert.equal(visibleState(s).reserve, undefined);
  for (const card of s.reserve) assert.equal(play(s, move(card)), null);
  const before = structuredClone(s);
  const t = play(s, move(1));
  assert.deepEqual(s, before);
  assert.deepEqual(t.hands[1], [53,55,3,5]);
  assert.equal(t.turn, 0);
});

test('published scoring example: A, 5 and 8 occupied', () => {
  const s = opening(1,5,8,53);
  const board = play(play(s, move(5)), move(8));
  for (const [points, ranks] of [[2,[9,10,11,12,13]], [4,[2,4,6,7]], [7,[3]]]) {
    for (const rank of ranks) {
      assert.equal(preview(board, move(53, rank)).points, points);
      const natural = opening(1,5,8,rank);
      const t = play(play(natural, move(5)), move(8));
      assert.equal(play(t, move(rank)).scores[0], 2 + points);
    }
  }
  assert.equal(preview(opening(8,1), move(1)).points, 2);
});

test('suits do not affect scoring; wrong ranks and occupied spaces reject cards', () => {
  for (const c of [7,20,33,46]) {
    const s = opening(9,c,1,22,2,53);
    assert.equal(preview(s, move(c)).points, 2);
    for (const m of [move(c,8),move(22),move(53,9),move(53,0),move(53,14)]) {
      assert.equal(preview(s,m), null);
      assert.equal(play(s,m), null);
    }
  }
});

test('all four Jokers score like a normal card and are stolen for zero without drawing', () => {
  for (const joker of [53,54,55,56]) {
    const s = play(opening(1,joker,17), move(joker,4));
    assert.equal(s.board[3], joker);
    assert.deepEqual(s.scores, [2,0]);
    assert.equal(preview(s, move(17)).kind, 'steal');
    const t = play(s, move(17));
    assert.equal(t.board[3], 17);
    assert.ok(t.hands[1].includes(joker));
    assert.equal(t.hands[1].length, 4);
    assert.equal(t.turn, 0);
    assert.deepEqual(t.scores, s.scores);
    assert.deepEqual(t.reserve, s.reserve);
  }
});

test('an occupied Ace requires a point to trade, and spending the last point stops trades', () => {
  const s = play(opening(26,27,53,2,1,3,38,4,45), move(27));
  assert.equal(play(s, move(1)), null);
  assert.ok(!moves(s).some(m => m.trade));
  assert.equal(preview(s, {trade:1}), null);
  assert.equal(play(s, {trade:1}), null);
  const t = play({...s, scores:[2,1]}, {trade:1});
  assert.deepEqual(t.scores, [2,0]);
  assert.equal(t.trades[1], 3);
  assert.equal(play(t, {trade:38}), null);
  assert.ok(!moves(t).some(m => m.trade));
});

test('four trades in a turn, each costs one; new cards may play but not trade', () => {
  let s = opening(1,5,9,3,2,4,6,7,8,10,11,12,13,17);
  for (const c of [5,9,3,2]) s = play(s, move(c));
  const points = s.scores[0];
  const original = s.hands[0];
  for (const [i, card] of original.entries()) {
    const drawn = s.reserve[0];
    s = play(s, {trade:card});
    assert.equal(s.turn, 0);
    assert.deepEqual(s.trades, [3-i,4]);
    assert.equal(s.scores[0], points-i-1);
    assert.ok(s.hands[0].includes(drawn));
    for (const fresh of s.fresh) assert.equal(play(s, {trade:fresh}), null);
    if (i === 0) assert.ok(play(s, move(drawn)));
  }
  const t = play(s, moves(s).find(m => m.card));
  assert.deepEqual(t.fresh, []);
  const u = play(t, moves(t).find(m => m.card));
  assert.equal(play(u, {trade:u.hands[0][0]}), null);
  assert.ok(play(t, {trade:t.hands[1][0]}));
});

test('blocked hand skips, discards four, and cannot skip if a Joker can be played or stolen', () => {
  const s = opening(1,14,2,27,3,40,4,15,5,16);
  assert.equal(play(s, redraw), null);
  const blocked = play(play(s, move(15)), move(3));
  const t = play(blocked, redraw);
  assert.deepEqual(t.hands[0], blocked.reserve.slice(0,4));
  assert.deepEqual(t.discard, blocked.hands[0]);
  assert.equal(t.turn, 1);
  assert.deepEqual(t.scores, blocked.scores);
  const wild = opening(1,53,14,2,27,3,40,4,15);
  assert.equal(play(wild, redraw), null);
  const steal = play(wild, move(53,2));
  assert.equal(play(steal, redraw), null);
  assert.equal(preview(steal, move(15)).kind, 'steal');
});

test('discard recycling draws four distinct replacements across the end of the pile', () => {
  const s = opening(1,14,2,27,3,40,4,15,5,16);
  const blocked = play(play(s, move(15)), move(3));
  blocked.discard = blocked.reserve.splice(1);
  const t = play(blocked, redraw);
  assert.deepEqual(t.hands[0], blocked.reserve.concat(blocked.discard.slice(0,3)));
  assert.deepEqual(t.discard, blocked.hands[0]);
});

test('full board ends the game immediately; highest score wins or equal totals draw', () => {
  let s = opening();
  for (let r = 2; r <= 13; r++) s = play(s, move(r));
  assert.equal(s.turn, null);
  assert.deepEqual(s.scores, [12,12]);
  assert.equal(winner(s), -1);
  assert.equal(winner({...s, scores:[14,12]}), 0);
  assert.deepEqual(moves(s), []);
  assert.equal(play(s, redraw), null);
  assert.equal(play(s, {trade:14}), null);
});

test('CPU samples both ends and never sees the draw order', () => {
  const view = visibleState(opening());
  assert.deepEqual(chooseMove(view, 'easy', () => 0), move(2));
  assert.deepEqual(chooseMove(view, 'easy', () => 0.999), move(8));
  const other = visibleState(deal(deck.slice(0,9).concat(deck.slice(9).reverse()), 0));
  assert.deepEqual(view, other);
  assert.deepEqual(chooseMove(view, 'hard'), chooseMove(other, 'hard'));
  assert.deepEqual(chooseMove(view, 'very-hard'), chooseMove(other, 'very-hard'));
  assert.deepEqual(chooseMove(view, 'extreme'), chooseMove(other, 'extreme'));
});

test('Very Hard trades a blocked Ace before settling for two points', () => {
  const s = play(play(opening(1,9,5,14,2,27,3,40,4,10), move(9)), move(5));
  const view = visibleState(s);
  const before = structuredClone(view);
  assert.deepEqual(chooseMove(view, 'hard'), move(10));
  assert.deepEqual(chooseMove(view, 'very-hard'), { trade:14 });
  assert.deepEqual(view, before);
});

test('Extreme closes a winning gap rather than spending a point or stealing', () => {
  const view = { board: [1,2,53,4,null,6,7,8,9,10,11,12,13], turn: 1,
    hands: [[18,19,20,21],[3,5,14,15]], scores: [20,14], trades: [4,4], discard: [], fresh: [] };
  const choice = chooseMove(view, 'extreme');
  assert.deepEqual(choice, move(5));
  const result = play(view, choice);
  assert.equal(winner(result), 1);
  assert.equal(chooseMove(result, 'extreme'), null);
});

test('all policy pairs finish from either seat without losing cards', () => {
  const levels = ['easy','normal','hard','very-hard'];
  for (const a of levels) for (const b of levels) for (const starter of [0,1]) {
    let s = deal(order(8,53,17,3,54,15,5,34,16), starter);
    for (let i = 0; s.turn !== null; i++) {
      assert.ok(i < 100);
      const m = chooseMove(visibleState(s), [a,b][s.turn], () => 0.42);
      assert.ok(preview(s,m));
      s = play(s,m);
      const cards = [...s.hands.flat(), ...s.board.filter(Boolean), ...s.reserve, ...s.discard];
      assert.deepEqual(cards.sort((x,y) => x-y), deck);
    }
    assert.ok(!s.board.includes(null));
    for (const level of levels) assert.equal(chooseMove(visibleState(s), level), null);
  }
});
