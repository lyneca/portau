import test from 'node:test';
import assert from 'node:assert/strict';
import { moves, play, winner, deal, shuffled } from '../public/game.mjs';
import { hindsightSolver, perfectScore } from '../public/hindsight.mjs';
import { turningPoints } from '../public/insights.mjs';

function exhaustive(state) {
  if (state.turn === null) return winner(state);
  let best = 1-state.turn;
  for (const action of moves(state)) {
    const result = exhaustive(play(state, action));
    if (result === state.turn) return result;
    if (result === -1) best = -1;
  }
  return best;
}

function ending() {
  return {board: [1,null,3,4,5,6,7,8,9,10,11,12,13], hands: [[14,16,17,18],[15,19,20,21]],
    turn: 0, scores: [9,10], fresh: [], trades: [1,0], discard: [], reserve: [2,22,23,24,25,26,27,28]};
}

test('a winning trade depends on deck order; passing draws four and hands over the win', () => {
  const state = ending();
  const solver = hindsightSolver(state);
  const {move, winner} = solver.decide(state);
  assert.equal(winner, 0);
  assert.ok(move.trade);
  assert.deepEqual(perfectScore(solver,state), [15,10]);
  assert.equal(solver.decide(play(state,{redraw:true})).winner, 1);
  [state.reserve[0], state.reserve[1]] = [state.reserve[1], state.reserve[0]];
  assert.equal(hindsightSolver(state).decide(state).winner, 1);
});

test('exact results and recommended lines agree with legal play for steals, fresh cards, draws and recycling', () => {
  const s = ending();
  s.board[0] = 53;
  s.board[12] = null;
  s.discard = [13, ...s.reserve.splice(1)];
  s.fresh = [18];
  s.trades = [2,1];
  const solver = hindsightSolver(s);
  for (const state of [s, ...moves(s).map(m => play(s,m))]) {
    for (const score of [1, 7, 10, 13, 17]) {
      state.scores = [score,10];
      const decision = solver.decide(state);
      assert.equal(decision.winner, exhaustive(state));
      assert.equal(exhaustive(play(state,decision.move)), decision.winner);
    }
  }
  const draw = ending();
  draw.scores = [4,10];
  assert.equal(hindsightSolver(draw).decide(draw).winner, -1);
});

test('a complete optimal line achieves the opening result', () => {
  let seed = 420;
  const s = deal(shuffled(() => ((seed = Math.imul(seed,1664525)+1013904223 >>> 0)/2**32)), 0);
  const solver = hindsightSolver(s);
  const [a,b] = perfectScore(solver,s);
  assert.equal(solver.decide(s).winner, a === b ? -1 : a > b ? 0 : 1);
});

test('a restored win supersedes an earlier loss, including trades in the same turn', () => {
  const states = [0,0,1,0,1,null].map(turn => ({turn}));
  const positions = [0,0,1,0,-1,0].map(winner => ({winner}));
  const {lastWin,lost,changes} = turningPoints(states,positions,0);
  assert.equal(lastWin,3);
  assert.equal(lost,undefined);
  assert.deepEqual(changes.map(c=>c.i),[1,2,3,4]);
  positions[4].winner = positions[5].winner = 1;
  assert.equal(turningPoints(states,positions,0).lost,3);
});
