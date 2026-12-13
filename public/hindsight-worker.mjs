import { play, winner } from './game.mjs';
import { hindsightSolver, perfectScore } from './hindsight.mjs';

self.onmessage = ({ data: { initial, plays } }) => {
  const states = [initial];
  for (const move of plays) states.push(play(states.at(-1), move));
  const solver = hindsightSolver(states[0]);
  let outcome = winner(states.at(-1));
  self.postMessage({ index: plays.length, winner: outcome });
  for (let index = plays.length - 1; index >= 0; index--) {
    // The recorded move itself proves a win if it preserves one.
    if (states[index].turn === outcome) {
      self.postMessage({ index, winner: outcome, move: plays[index] });
    } else {
      const decision = solver.decide(states[index]);
      outcome = decision.winner;
      self.postMessage({ index, ...decision });
    }
  }
  self.postMessage({ scores: perfectScore(solver, states[0]) });
};
