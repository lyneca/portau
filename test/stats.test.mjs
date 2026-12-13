import test from 'node:test';
import assert from 'node:assert/strict';
import { deal, play, rankOf, DECK } from '../public/game.mjs';
import { summarize } from '../public/stats.mjs';

const deck = Array.from({ length: DECK }, (_, i) => i + 1);
const order = (...first) => first.concat(deck.filter(card => !first.includes(card)));
const move = (card, rank = rankOf(card)) => ({ card, rank });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≠ ${expected}`);

function review(initial, ...moves) {
  const states = [initial];
  for (const m of moves) states.push(play(states.at(-1), m));
  return summarize(states, moves);
}

test('opening counts distinct targets and compares both seats to all non-seed cards', () => {
  const [a, b] = review(deal(order(1,5,2,18,3,14,4,53,6), 1));
  assert.equal(a.opening, 8);
  assert.equal(b.opening, 4); // duplicate 5, dead Ace, Joker covering another slot
  assert.equal(b.jokersReceived, 1);
  // Each open rank scores two if any copy appears. Every Joker also fits.
  const miss = 51 * 50 * 49 * 48 / (55 * 54 * 53 * 52);
  close(a.openingAverage, 2 * (12 * (1 - miss) + 4 * 4 / 55));
  assert.equal(a.openingAverage, b.openingAverage);
});

test('a stolen Joker is not a random draw, and a steal is not a scoring play', () => {
  const s = deal(order(1,53,5,2,3,4,8,7,9), 0);
  const [a, b] = review(s, move(53,5), move(5), move(2), move(3), move(4));
  assert.deepEqual([a.twos, a.fours, a.sevens, a.jokersPlayed, a.score], [1, 1, 1, 1, 13]);
  assert.deepEqual([b.steals, b.jokersReceived, b.draws, b.fours, b.score], [1, 0, 1, 1, 4]);
});

test('draw luck values the post-play board and keeps successive trades separate from fees', () => {
  const s = deal(order(1,5,2,3,4,14,7,27,8,53,40,17,16), 0);
  const [a] = review(s, move(5), move(2), { trade: 14 }, { trade: 27 });
  // Holding 3 already covers the midpoint. Ten cards are worth four (2, 4,
  // Joker), thirty are worth two, and seven cannot improve this hand.
  close(a.drawLuck, 4 - (10 * 4 + 30 * 2) / 47);
  // The drawn 4 frees our Joker for a two; a second 3 adds nothing.
  close(a.tradeLuck, (2 - 36 * 2 / 45) + (0 - 33 * 2 / 44));
  assert.deepEqual([a.score, a.draws, a.jokersReceived, a.trades, a.tradeDraws], [0, 1, 1, 2, 2]);
});

test('a blocked redraw fixes the last reserve card before sampling old discards', () => {
  const s = deal(order(1,14,2,27,3,40,4,15,5,16,17,53,54,6,19), 0);
  const blocked = play(play(s, move(15)), move(3));
  blocked.discard = blocked.reserve.splice(1);
  const [a] = review(blocked, { redraw: true });
  assert.deepEqual([a.skips, a.draws, a.jokersReceived], [1, 4, 2]);
  // One guaranteed Joker. Among the 44 old discards: three Jokers, two 4s,
  // three 5s and four of every other open rank. Drawn 6s score only once.
  const hit = n => 1 - (44 - n) * (43 - n) * (42 - n) / (44 * 43 * 42);
  close(a.drawLuck, 6 - 2 * (1 + 3 * 3 / 44 + hit(2) + hit(3) + 8 * hit(4)));
});

test('the final placement scores but leaves the next Joker in the pile', () => {
  const s = deal(order(...deck.slice(0, 20), 53), 0);
  const [a, b] = review(s, ...deck.slice(1, 13).map(card => move(card)));
  assert.deepEqual([a.draws, b.draws], [6, 5]);
  assert.deepEqual([b.twos, b.score, b.jokersReceived], [6, 12, 0]);
});
