import { rankOf, play, moves, placement, SIZE } from './game.mjs';

// A hand is four nibbles in deal order. Trades append fresh cards at the
// end. Suits don't matter, and after a natural is placed every remaining
// copy of that rank is permanently dead (including recycled copies).
const pack = cards => cards.reduce((h,c) => h * 16 + rankOf(c), 0);
const mask = (1 << SIZE) - 1;
const bit = rank => 1 << (rank - 1);
const DEAD = 14;
const PASS = 32, TRADE = 16;
const pay = new Uint8Array((mask + 1) * 16);
function prices(open) {
  const offset = open * 16;
  if (!pay[offset]) {
    const board = Array.from({length:SIZE}, (_,i) => open & (1 << i) ? null : 1);
    for (let r=1; r<=SIZE; r++) if (open & bit(r)) pay[offset+r] = placement(board,r).points;
    pay[offset] = 1;
  }
  return offset;
}

// Redraws discard only permanently dead cards, so the order within each
// group of fresh / tradeable cards cannot affect future draws.
const sorted = new Uint16Array(65536);
for (let hand=1; hand<sorted.length; hand++) {
  let a = hand & 15, b = (hand>>4)&15, c = (hand>>8)&15, d = hand>>12;
  if (a>b) [a,b]=[b,a];
  if (c>d) [c,d]=[d,c];
  if (a>c) [a,c]=[c,a];
  if (b>d) [b,d]=[d,b];
  if (b>c) [b,c]=[c,b];
  sorted[hand] = a | b<<4 | c<<8 | d<<12;
}

function canonical(hand, live) {
  let result = 0;
  for (let k=0; k<16; k+=4) {
    const r = (hand >>> k) & 15;
    result |= (r && !(live & bit(r)) ? DEAD : r) << k;
  }
  return result;
}

// Remove one card, preserving order, and append its replacement.
function replace(hand, shift, card) {
  const low = (1 << shift) - 1;
  return (hand & ~(low | (15 << shift))) | ((hand & low) << 4) | card;
}

// One solver per match. Each question is a null-window search: can the
// mover guarantee at least `need` more points than the opponent from here?
// On a change of turn the opponent must beat (not tie) the residual target.
export function hindsightSolver(initial) {
  const deck = initial.reserve.map(rankOf);
  const stock = deck.length;
  // Direct-mapped transpositions. Compare every key word; collisions evict
  // work, never change an answer. Store bounds, not just the last threshold.
  const size = 1 << 20;
  const hands = new Uint32Array(size), boards = new Uint32Array(size), flags = new Uint32Array(size);
  const lower = new Int8Array(size), upper = new Int8Array(size);
  let recycled = 0;
  let first;

  function search(open, wild, us, them, pos, trades, other, cash, theirs, fresh, need, root = false) {
    const live = open | wild;
    const own = canonical(us,live);
    const h = (fresh ? own : sorted[own]) | (sorted[canonical(them,live)] << 16);
    const b = open | (wild << SIZE);
    const f = (((((pos * 5 + trades) * 5 + other) * 5 + cash) * 5 + theirs) * 5 + fresh);
    const hash = Math.imul(h, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(f, 0xc2b2ae35);
    const slot = (hash ^ (hash >>> 16)) & (size - 1);
    let lo = -120, hi = 120;
    if (pos <= stock && boards[slot] === b && hands[slot] === (h >>> 0) && flags[slot] === f) {
      lo = lower[slot]; hi = upper[slot];
      if (!root && (need <= lo || need > hi)) return need <= lo;
    }
    const epoch = recycled;
    if (!root) {
      let ceiling = 0;
      for (let bits=open; bits; bits &= bits-1) ceiling += (bits & -bits) & 4097 ? 2 : 7;
      if (need > ceiling || need <= -ceiling) return need <= -ceiling;
    }
    const offset = prices(open);
    let seen = 0, targets = 0, joker = -1;
    for (let k=0; k<16; k+=4) {
      const rank = (us >>> k) & 15;
      if (!rank) joker = k;
      else targets |= bit(rank) & live;
    }
    let choice = 0;
    // Move codes 1..13 are naturals, 33..45 are wild placements.
    const playable = targets | (joker >= 0 ? open : 0);
    for (let points=7; points>=0 && !choice; points = points===7 ? 4 : points===4 ? 2 : points===2 ? 0 : -1) {
      for (let ranks=playable; ranks && !choice; ranks &= ranks-1) {
        const flag = ranks & -ranks;
        const rank = 32 - Math.clz32(flag);
        if (pay[offset+rank] !== points) continue;
        for (let asJoker=0; asJoker<=1; asJoker++) {
          if (asJoker ? joker < 0 || !points : !(targets & flag)) continue;
          const code = rank + asJoker * 32;
          if (root && !first) first = code;
          if (open === flag) {
            if (points >= need) choice = code;
            break;
          }
          let k = joker;
          if (!asJoker) {
            k = 0;
            while (((us >>> k) & 15) !== rank) k += 4;
          }
          if (points && pos >= stock) recycled++;
          const hand = points ? replace(us,k,deck[pos]) : us & ~(15 << k);
          const nextWild = asJoker ? wild | flag : wild & ~flag;
          if (!search(open & ~flag, nextWild, them, hand, pos + (points ? 1 : 0), other, trades,
              theirs, Math.min(trades, cash + points), 0, points - need + 1)) {
            choice = code;
            break;
          }
        }
      }
    }
    if (!choice && !playable) {
      if (root && !first) first = PASS;
      if (pos+4 > stock) recycled++;
      const hand = (deck[pos]<<12) | (deck[pos+1]<<8) | (deck[pos+2]<<4) | deck[pos+3];
      const length = deck.length;
      for (let k=12; k>=0; k-=4) deck.push((us >>> k) & 15);
      if (!search(open,wild,them,hand,pos+4,other,trades,theirs,cash,0,1-need)) choice = PASS;
      deck.length = length;
    }
    if (!choice && cash && trades) {
      for (let k=fresh*4; k<16; k+=4) {
        const rank = (us >>> k) & 15;
        const group = rank && !(live & bit(rank)) ? DEAD : rank;
        if (seen & (1 << group)) continue;
        seen |= 1 << group;
        if (pos >= stock) recycled++;
        deck.push(rank);
        const works = search(open,wild,replace(us,k,deck[pos]),them,pos+1,trades-1,other,cash-1,theirs,fresh+1,need+1);
        deck.pop();
        if (works) { choice = TRADE + rank; break; }
      }
    }
    // The discard sequence is branch-specific. Only reuse proofs that
    // never consulted it. The queue itself always follows the recorded rules.
    if (epoch === recycled && pos <= stock) {
      boards[slot] = b; hands[slot] = h; flags[slot] = f;
      lower[slot] = choice ? Math.max(lo,need) : lo;
      upper[slot] = choice ? hi : Math.min(hi,need-1);
    }
    return choice;
  }

  function decide(state) {
    const seat = state.turn, rival = 1-seat;
    const {board, scores, hands, trades} = state;
    const pos = stock - state.reserve.length;
    // Start a fresh stock for positions already past the first recycle.
    if (pos < 0 || state.reserve.some((card,i) => card !== initial.reserve[pos+i])) return hindsightSolver(state).decide(state);
    deck.length = stock;
    for (const card of state.discard) deck.push(rankOf(card));
    let open = 0, wild = 0;
    board.forEach((c,i) => { if (!c) open |= 1<<i; else if (!rankOf(c)) wild |= 1<<i; });
    const gap = scores[rival] - scores[seat];
    first = 0;
    const attempt = target => search(open,wild,pack(hands[seat]),pack(hands[rival]),pos,trades[seat],trades[rival],
      Math.min(trades[seat],scores[seat]),Math.min(trades[rival],scores[rival]),state.fresh.length,target,true);
    const win = attempt(gap+1);
    const draw = !win && attempt(gap);
    const code = win || draw || first;
    const move = moves(state).find(m => (m.trade ? TRADE + rankOf(m.trade) : m.redraw ? PASS : m.rank + (rankOf(m.card) ? 0 : 32)) === code);
    return { winner: win ? seat : draw ? -1 : rival, move };
  }
  return { decide };
}

// Pick one principal line. If defeat is unavoidable, any legal move is
// outcome-optimal; decide chooses a high-scoring one. Scores need not be unique.
export function perfectScore(solver, state) {
  while (state.turn !== null) state = play(state, solver.decide(state).move);
  return state.scores;
}
