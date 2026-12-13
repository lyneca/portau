import test from 'node:test';
import assert from 'node:assert/strict';
import { DECK, SIZE, rankOf } from '../public/game.mjs';
import { strategy } from '../public/strategy.mjs';
import { examplePlan, tradePlan } from '../public/continuation.mjs';
import { evaluate } from '../public/evaluate.mjs';
import { explain } from '../public/insights.mjs';

const play = (card, rank = rankOf(card)) => ({ card, rank });
const ace = play(53, 1);
const deck = Array.from({ length: DECK }, (_, i) => i + 1);
function position(hand, rival, occupied = [1, 9]) {
  const board = Array(SIZE).fill(null);
  for (const rank of occupied) board[rank - 1] = rank;
  return { board, hands: [rival, hand], turn: 1, scores: [19, 17], trades: [0, 0],
    fresh: [], remaining: DECK - 8 - occupied.length, discard: [] };
}
function ending(trades = 0) {
  const view = position([53, 2, 17, 18], [16, 19, 20, 21], [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  view.trades[0] = trades;
  return view;
}
const proven = { forced: true, win: 1, draw: 0, worst: 5, quality: 100, bestWin: 1, alternatives: [] };

test('Joker as Ace gives the blocked rival no chance to take the 2 before redrawing', () => {
  const view = ending();
  const before = structuredClone(view);
  const plan = strategy(view, ace, null);
  assert.deepEqual(view, before);
  for (const pattern of ['Setup', 'Tempo', 'Exhaust']) assert.ok(plan.patterns.includes(pattern));
  assert.match(plan.reasons.join(' '), /2 next for 7 points.*26–19.*must redraw/);
  assert.deepEqual(plan.chances, []);
  assert.match(plan.reasons.join(' '), /can’t steal/);
  assert.equal(plan.difficulty, 'Strategic');
  assert.ok(!plan.patterns.includes('Forced win'));
  assert.ok(!strategy(view, ace, { ...proven, forced: false }).patterns.includes('Forced win'));
  assert.ok(strategy(view, ace, proven).patterns.includes('Forced win'));
});

test('trade odds distinguish the 2 or a wild card from stealing the Ace or playing King', () => {
  const view = ending(1);
  const plan = strategy(view, ace, null);
  const block = plan.chances.find(c => c.goal.startsWith('block'));
  assert.equal(block.count, '6 of 38 unseen cards');
  assert.equal(block.targets, '2 or Joker');
  assert.equal(block.budget, 1);
  assert.equal((100 * block.probability).toFixed(1), '15.8');
  const steal = plan.chances.find(c => c.goal.startsWith('steal'));
  assert.equal(steal.targets, 'A');
  assert.equal((100 * steal.probability).toFixed(1), '10.5');
  assert.ok(!plan.patterns.includes('Exhaust'));
  assert.doesNotMatch(plan.reasons.join(' '), /must redraw/);
  view.trades[0] = 4;
  view.scores[0] = 2;
  const limited = strategy(view, ace, null).chances.find(c => c.goal.startsWith('block'));
  assert.equal(limited.budget, 2);
  assert.equal((100 * limited.probability).toFixed(1), '29.4');
  view.scores[0] = 0;
  assert.deepEqual(strategy(view, ace, null).chances, []);
});

test('a seven on the 7 distinguishes the card from points and reports the CPU’s blocking chance', () => {
  const view = position([7,8,9,10], [11,12,13,14], [1,2,3,4,6]);
  view.trades[0] = 4;
  const plan = strategy(view, play(8), null, ['CPU','You']);
  assert.match(plan.reasons.join(' '), /You can play the 7 for 7 points/);
  assert.equal(plan.chances[0].count, '7 of 43 unseen cards');
  assert.equal((100 * plan.chances[0].probability).toFixed(1), '52.3');
});

test('a refill can consume the last unknown, and later trades can recycle earlier misses', () => {
  const view = ending(2);
  const publicCards = [...view.board, ...view.hands.flat()];
  view.discard = deck.filter(c => !publicCards.includes(c) && ![15, 22].includes(c));
  view.remaining = 2;
  // The refill leaves one unseen card. On a miss the next trade draws from
  // 36 discards plus the first traded card: 1 - (1/2)(32/37).
  const block = () => strategy(view, ace, null).chances.find(c => c.goal.startsWith('block'));
  assert.equal(block().count, '1 of 2 unseen cards and 5 of 37 recycled cards');
  assert.equal((100 * block().probability).toFixed(1), '56.8');
  view.discard.push(22);
  view.remaining = 1;
  view.trades[0] = 1;
  assert.equal(block().count, '5 of 37 recycled cards');
  assert.equal((100 * block().probability).toFixed(1), '13.5');
});

test('any rank inside the new gap can disrupt a midpoint; duplicate suits are not a fork', () => {
  const view = position([7, 4, 17, 14], [10, 11, 12, 13]);
  view.trades[0] = 1;
  const setup = strategy(view, play(7), null);
  assert.equal(setup.chances[0].count, '22 of 46 unseen cards');
  assert.equal((100 * setup.chances[0].probability).toFixed(1), '47.8');
  assert.ok(!setup.patterns.includes('Fork'));
  view.hands[0][0] = 3;
  assert.match(strategy(view, play(7), null).threats.join(' '), /block that play by playing the 3 without trading/);
  const fork = strategy(position([5, 3, 7, 18], [2, 4, 6, 8]), play(5), null);
  assert.ok(fork.patterns.includes('Fork'));
  assert.match(fork.reasons.join(' '), /3 or 7.*cannot block every gap/);
});

test('a steal is a real reply, and only a worse visible reply counts as bait', () => {
  const view = ending();
  view.hands[0][0] = 1;
  const steal = strategy(view, ace, null);
  assert.match(steal.threats.join(' '), /steal a Joker at A/);
  for (const pattern of ['Tempo', 'Exhaust', 'Trap']) assert.ok(!steal.patterns.includes(pattern));
  view.hands[0][1] = 15;
  const trap = strategy(view, ace, null);
  assert.ok(trap.patterns.includes('Trap'));
  assert.match(trap.reasons.join(' '), /Stealing the Joker at A leaves the 2 worth 7 points/);
  assert.equal(trap.exchange.move.rank, 2);
  assert.equal(trap.exchange.points, 7);
});

test('playing a natural can deny a midpoint and keep the Joker; a last-slot play has no reply', () => {
  const plan = strategy(position([4, 53, 14, 22], [5, 6, 7, 8]), play(4), null);
  assert.ok(plan.patterns.includes('Denial'));
  assert.ok(plan.patterns.includes('Joker Saving'));
  assert.match(plan.reasons.join(' '), /no longer score 7 points on the 5/);
  assert.equal(plan.difficulty, 'Tactical');
  const last = position([53, 14, 15, 16], [18, 17, 19, 20], [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13]);
  const finish = strategy(last, play(53, 5), proven);
  assert.deepEqual(finish.threats, []);
  assert.deepEqual(finish.chances, []);
  assert.equal(finish.difficulty, 'Forced');
});

test('7♦ keeps a six-point deficit after 8♥; trading J♠ first can contest either new midpoint', () => {
  const view = { board: [null,null,null,53,18,null,null,null,22,10,37,12,null],
    hands: [[39,3,46,11], [21,28,23,15]], scores: [7,13], trades: [3,4],
    remaining: 41, discard: [31], fresh: [], turn: 0 };
  const before = structuredClone(view);
  const move = play(46), trade = { trade:11 };
  const grade = evaluate(view, move, 'quick');
  assert.equal(grade.confidence, 'Uncertain');
  assert.equal(explain(view, move, grade).mistake, null);
  const recommended = grade.alternatives.find(o => o.move.trade === 11);
  const plan = strategy(view, move, { ...grade, best: trade, cost: 8, alternatives: [recommended, grade] });
  assert.equal(plan.difficulty, 'Strategic');
  for (const name of ['Equal exchange','Counterplay','Preparation','Free draw']) assert.ok(plan.patterns.includes(name));
  assert.deepEqual(plan.exchange.scores, [14,20]);
  assert.equal(plan.exchange.gap, -6);
  assert.equal(plan.exchange.move.card, 21);
  const info = tradePlan(view, trade, move);
  assert.equal(info.hits, 10);
  assert.equal(info.size, 41);
  assert.equal(info.targets.find(t => t.follow).rank, 6);
  assert.equal(info.targets.find(t => t.contest).rank, 8);
  assert.equal(info.steals[0].count, 4);
  assert.ok(info.retained && info.fallback);
  assert.equal(info.freeDraw, true);
  assert.deepEqual(examplePlan(view, move).map(s => s.points), [7,7]);
  assert.deepEqual(examplePlan(view, trade, 5).map(s => s.seat), [0,0,1]);
  assert.deepEqual(view, before);
});

test('trading the only playable card allows a redraw on a miss, not a free placement draw', () => {
  const view = position([5, 14, 22, 27], [8, 10, 11, 12]);
  view.trades[1] = 1;
  const plan = tradePlan(view, { trade: 5 }, play(5));
  assert.equal(plan.freeDraw, false);
  assert.deepEqual(plan.fallback, { redraw: true });
  assert.ok(plan.targets.some(t => t.rank === 5));
});

test('difficulty counts meaningful decisions, not suits, and distinguishes trading from a pass', () => {
  const rival = [8, 10, 11, 12];
  const repeated = position([5, 18, 31, 44], rival);
  assert.equal(strategy(repeated, play(18), null).difficulty, 'Forced');
  const obvious = position([5, 2, 6, 8], [4, 10, 11, 12]);
  assert.equal(strategy(obvious, play(5), null).difficulty, 'Obvious');
  const blocked = position([14, 22, 27, 35], rival);
  assert.equal(strategy(blocked, { redraw: true }, null).difficulty, 'Forced');
  blocked.trades[1] = 2;
  const trade = strategy(blocked, { trade: 14 }, null);
  assert.match(trade.reasons.join(' '), /play the new card right away/);
  assert.deepEqual(trade.threats, []);
  assert.notEqual(strategy(blocked, { redraw: true }, null).difficulty, 'Forced');
});

test('sacrifice, calculated risk and comeback require a real tradeoff, not just a low score', () => {
  const view = position([4, 5, 6, 7], [8, 10, 11, 12]);
  const move = play(4);
  const grade = { best: move, quality: 100, win: .6, bestWin: .6, draw: .1, worst: -5, forced: false,
    alternatives: [{ move: play(5), win: .4, draw: .2, worst: -2, forced: false }] };
  const risky = strategy(view, move, grade);
  for (const pattern of ['Sacrifice', 'Calculated risk', 'Comeback']) assert.ok(risky.patterns.includes(pattern));
  assert.match(risky.reasons.join(' '), /40% to 60%/);
  const winning = strategy(view, move, { ...proven, alternatives: grade.alternatives });
  assert.equal(winning.difficulty, 'Exceptional');
  assert.ok(!winning.patterns.includes('Calculated risk'));
  const otherWin = { ...proven, move: play(5) };
  const tied = strategy(view, move, { ...proven, alternatives: [...grade.alternatives, otherWin] });
  assert.ok(!tied.patterns.includes('Sacrifice'));
});
