import { evaluate } from './evaluate.mjs';
import { explain, tactics } from './insights.mjs';

// This worker only receives a single public position and the decision to grade.
self.onmessage = ({ data: { view, move, level } }) => {
  const result = evaluate(view, move, level);
  self.postMessage({ ...result, ...explain(view, move, result), tactics: tactics(view, move) });
};
