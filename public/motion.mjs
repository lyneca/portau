const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const table = document.querySelector('.table');
const deck = document.querySelector('#reserve .back');
const discard = document.getElementById('trade');
const easing = 'cubic-bezier(.2,.7,.25,1)';

function location(node) {
  return { node, rect: node.getBoundingClientRect(), inverted: !!node.closest('.tabletop #top') };
}

// Physical card IDs stay the same across deals, draws, steals and changes of seat.
export function snapshot() {
  const cards = new Map();
  for (const node of table.querySelectorAll('[data-card], [data-piece]')) {
    const item = location(node);
    if (item.rect.width) cards.set(Number(node.dataset.card || node.dataset.piece), item);
  }
  return cards;
}

function ghost(source, width, inverted = false) {
  const copy = source.cloneNode(true);
  copy.removeAttribute('data-card');
  copy.removeAttribute('aria-pressed');
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  copy.classList.add('flying');
  if (inverted) copy.firstElementChild.style.rotate = '180deg';
  copy.style.setProperty('--w', `${width}px`);
  copy.style.left = '0';
  copy.style.top = '0';
  document.body.append(copy);
  return copy;
}

function position(rect, width) {
  return `translate(${rect.left}px,${rect.top}px) scale(${rect.width / width},${rect.height / (width * 1.39)})`;
}

function fly(source, from, to, delay, effect = 'move', inverted = false) {
  const width = Math.max(from.width, to.width);
  const copy = ghost(source, width, inverted);
  const start = position(from, width);
  const end = position(to, width);
  const timing = { duration: 300, delay, easing, fill: 'both' };
  const mid = {
    left: (from.left + to.left) / 2, top: (from.top + to.top) / 2 - 12,
    width: (from.width + to.width) / 2, height: (from.height + to.height) / 2
  };
  const frames = [
    { transform: start },
    { transform: `${position(mid, width)} rotate(3deg)` },
    { transform: end }
  ];
  if (effect === 'draw') {
    const back = ghost(deck, width);
    back.animate([
      { transform: start, opacity: 1 },
      { opacity: 1, offset: .45 },
      { opacity: 0, offset: .68 },
      { transform: end, opacity: 0 }
    ], timing).finished.then(() => back.remove());
  } else if (effect === 'discard') {
    frames[2].opacity = 0;
  }
  return copy.animate(frames, timing).finished.then(() => copy.remove());
}

export async function animateTable(before, action, drop, recycled) {
  if (reduced.matches || !before) return;
  const after = snapshot();
  const pile = deck.getBoundingClientRect();
  const slot = discard.getBoundingClientRect();
  const animations = [];
  let draw = 0, tossed = 0;
  if (recycled) animations.push(fly(deck, slot, pile, 0));
  for (const [id, dest] of after) {
    const origin = before.get(id);
    if (!origin) {
      const delay = (action === 'deal' ? 0 : recycled ? 300 : 140) + 55 * draw++;
      if (dest.node.dataset.piece) {
        animations.push(fly(deck, pile, dest.rect, delay));
      } else {
        animations.push(fly(dest.node, pile, dest.rect, delay, 'draw', dest.inverted));
      }
    } else if (origin.node.dataset.piece && dest.node.dataset.piece) {
      continue;
    } else {
      const from = drop?.card === id ? drop.rect : origin.rect;
      if (Math.abs(from.x - dest.rect.x) < 1 && Math.abs(from.y - dest.rect.y) < 1) continue;
      const face = dest.node.dataset.piece ? origin.node : dest.node;
      animations.push(fly(face, from, dest.rect, 0, 'move', origin.inverted || dest.inverted));
    }
    dest.node.style.visibility = 'hidden';
    animations.at(-1).then(() => dest.node.style.removeProperty('visibility'));
  }
  if (action === 'trade' || action === 'redraw') {
    for (const [id, origin] of before) {
      if (after.has(id)) continue;
      const from = drop?.card === id ? drop.rect : origin.rect;
      animations.push(fly(origin.node, from, slot, 45 * tossed++, 'discard', origin.inverted));
    }
  }
  table.inert = true;
  await Promise.all(animations);
  table.inert = false;
}

// Capture on the button so a short press keeps its native click and keyboard behavior.
export function enableDrag({ begin, resolve, hover, finish }) {
  let drag;
  table.addEventListener('pointerdown', event => {
    const button = event.target.closest('.card:enabled:not([aria-disabled=true])');
    if (!button || !event.isPrimary || event.button !== 0 || drag) return;
    button.setPointerCapture(event.pointerId);
    drag = { button, inverted: !!button.closest('#top'), id: event.pointerId, card: Number(button.dataset.card), x: event.clientX, y: event.clientY };
  });

  function target(event) {
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-slot], #trade');
    if (hit === drag.hit) return drag.move;
    drag.hit = hit;
    drag.move = hit && resolve(drag.card, hit);
    const over = drag.move ? hit : null;
    if (over !== drag.over) {
      drag.over?.classList.remove('over');
      drag.over = over;
      drag.over?.classList.add('over');
      hover(drag.move);
    }
    return drag.move;
  }

  table.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    if (!drag.copy) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
      drag.width = drag.button.offsetWidth;
      drag.copy = ghost(drag.button, drag.width, drag.inverted);
      document.body.classList.add('dragging');
      begin(drag.card);
    }
    const x = event.clientX - drag.width / 2;
    const y = event.clientY - drag.width * (drag.inverted ? .27 : 1.12);
    drag.copy.style.transform = `translate(${x}px,${y}px) rotate(-3deg)`;
    target(event);
  });

  function end(event) {
    if (event.pointerId !== drag?.id) return;
    const current = drag;
    const move = current.copy && event.type === 'pointerup' && target(event);
    drag = null;
    if (!current.copy) return;
    current.over?.classList.remove('over');
    document.body.classList.remove('dragging');
    const rect = current.copy.getBoundingClientRect();
    current.copy.remove();
    // A released pointer can synthesize a click on the original button.
    const suppress = e => e.stopPropagation();
    current.button.addEventListener('click', suppress, { once: true });
    setTimeout(() => current.button.removeEventListener('click', suppress), 0);
    finish(move, { card: current.card, rect });
    if (!move && !reduced.matches) {
      const button = current.button;
      const dest = button.getBoundingClientRect();
      const sign = current.inverted ? -1 : 1;
      button.animate([
        { transform: `translate(${sign * (rect.x - dest.x)}px,${sign * (rect.y - dest.y)}px)` },
        { transform: 'none' }
      ], { duration: 170, easing });
    }
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) table.addEventListener(event, end);
}
