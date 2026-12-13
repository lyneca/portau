import test from 'node:test';
import assert from 'node:assert/strict';
import { continuation } from '../public/continuation.mjs';
import { DECK, SIZE, deal, play, preview, rankOf, visibleState, winner } from '../public/game.mjs';

const deck = Array.from({ length: DECK }, (_, i) => i + 1);
const ace = { card: 53, rank: 1 };
function ending(gaps, hands) {
  const board = deck.slice(0, SIZE).map(c => gaps.includes(c) ? null : c);
  const reserve = deck.filter(c => !board.includes(c) && !hands.flat().includes(c));
  return { board, hands, reserve, scores: [17, 19], trades: [0, 0], turn: 0, fresh: [], discard: [] };
}
function setup() {
  return ending([1, 2, 13], [[53, 2, 16, 17], [18, 19, 20, 21]]);
}

// Reconstruct one physically possible deal, without requiring the simulator's
// synthetic order. A draw can reach the discards only after the old pile runs out.
function checkLine(view, line) {
  for (const { move, drawn, state } of line) {
    const { kind } = preview(view, move);
    assert.equal(drawn.length, kind === 'redraw' ? 4 : kind === 'steal' || state.turn === null ? 0 : 1);
    const reserve = deck.filter(c => !view.board.includes(c) && !view.hands.flat().includes(c) && !view.discard.includes(c));
    const discard = view.discard.slice();
    drawn.forEach((card, i) => {
      const stock = i < reserve.length;
      const pile = stock ? reserve : discard;
      const index = stock ? i : i - reserve.length;
      const from = pile.indexOf(card);
      assert.ok(from >= index);
      [pile[index], pile[from]] = [pile[from], pile[index]];
    });
    assert.deepEqual(state, visibleState(play({ ...view, discard, reserve }, move)));
    view = state;
  }
  assert.equal(view.turn, null);
  assert.ok(!view.board.includes(null));
}

test('Joker on Ace forces a blocked rival to pass before the seven-point Two', () => {
  const view = visibleState(setup());
  for (const variant of [0, 1, 2]) {
    const line = continuation(view, ace, variant);
    assert.deepEqual(line.slice(0, 3).map(f => f.move), [ace, { redraw: true }, { card: 2, rank: 2 }]);
    assert.deepEqual(line[2].state.scores, [26, 19]);
    assert.equal(winner(line.at(-1).state), 0);
    checkLine(view, line);
  }
});

test('a single rival trade can miss or disrupt the setup, even with just one live counter in stock', () => {
  const state = setup();
  state.trades[1] = 1;
  state.discard = state.reserve.filter(c => ![15, 22, 23].includes(c));
  state.reserve = [15, 22, 23];
  const view = visibleState(state);
  const miss = continuation(view, ace);
  const hit = continuation(view, ace, 1);
  for (const line of [miss, hit]) {
    assert.ok(line[1].move.trade);
    assert.equal(line[1].state.turn, 1);
    assert.deepEqual(line[1].state.fresh, line[1].drawn);
    assert.deepEqual(line[1].state.scores, [19, 18]);
    checkLine(view, line);
  }
  assert.deepEqual(miss[2].move, { redraw: true });
  assert.equal(winner(miss.at(-1).state), 0);
  assert.deepEqual(hit[1].drawn, [15]);
  assert.deepEqual(hit[2].move, { card: 15, rank: 2 });
  assert.equal(winner(hit.at(-1).state), 1);
});

test('a Joker can also interrupt the combination; the trade decision precedes the draw', () => {
  const state = setup();
  state.trades[1] = 1;
  state.discard = state.reserve.filter(c => ![54, 22, 23].includes(c));
  state.reserve = [54, 22, 23];
  const view = visibleState(state);
  const hit = continuation(view, ace, 1);
  assert.deepEqual(hit[1].drawn, [54]);
  assert.deepEqual(hit[2].move, { card: 54, rank: 2 });
  checkLine(view, hit);
});

test('a steal transfers the Joker without a draw, and the thief can use it to finish', () => {
  const state = setup();
  state.hands[1][0] = 14;
  state.reserve = state.reserve.filter(c => c !== 14).concat(18);
  const view = visibleState(play(state, ace));
  const line = continuation(view, { card: 14, rank: 1 });
  assert.deepEqual(line[0].drawn, []);
  assert.ok(line[0].state.hands[1].includes(53));
  assert.deepEqual(line[1].move, { card: 2, rank: 2 });
  assert.deepEqual(line[2].move, { card: 53, rank: 13 });
  assert.deepEqual(line[2].drawn, []);
  checkLine(view, line);
});

test('a redraw crosses the discard boundary in order, including for the second seat', () => {
  const state = ending([7], [[14, 15, 16, 17], [18, 19, 21, 22]]);
  state.turn = 1;
  state.discard = state.reserve.splice(1);
  const view = visibleState(state);
  const line = continuation(view, { redraw: true });
  assert.equal(line[0].drawn[0], state.reserve[0]);
  assert.ok(line[0].drawn.slice(1).every(c => view.discard.includes(c)));
  assert.deepEqual(line[0].state.discard, state.hands[1]);
  checkLine(view, line);
});

test('a trade can draw a winning card from recycled cards, but a fresh card cannot be traded', () => {
  const state = ending([7], [[14, 15, 16, 17], [20, 18, 19, 21]]);
  state.trades[0] = 2;
  state.fresh = [14, 15, 16];
  state.discard = state.reserve.splice(0);
  const view = visibleState(state);
  assert.deepEqual(continuation(view, { trade: 14 }), []);
  const line = continuation(view, { trade: 17 }, 1);
  const [draw] = line[0].drawn;
  assert.ok([0, 7].includes(rankOf(draw)));
  assert.deepEqual(line[1].move, { card: draw, rank: 7 });
  assert.deepEqual(continuation(line[1].state, { redraw: true }), []);
  checkLine(view, line);
});

test('the same open position and variant reproduce the line without consulting the original deal', () => {
  const view = visibleState(deal(deck, 0));
  const original = structuredClone(view);
  const other = visibleState(deal(deck.slice(0, 9).concat(deck.slice(9).reverse()), 0));
  const move = { card: 2, rank: 2 };
  const line = continuation(view, move);
  assert.deepEqual(line, continuation(other, move));
  assert.deepEqual(view, original);
  assert.deepEqual(line[0].move, move);
  checkLine(view, line);
});
