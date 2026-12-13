import { extremeMove } from './evaluate.mjs';

self.onmessage = ({ data: { view, explain } }) => {
  let reason;
  const move = extremeMove(view, explain ? text => { reason = text; } : undefined);
  self.postMessage({ move, reason });
};
