import { extremeMove } from './evaluate.mjs';

self.onmessage = ({ data }) => self.postMessage(extremeMove(data));
