import { deal, play, moves, placement, preview, visibleState, shuffled, winner, SIZE, DECK, rankOf, label } from './game.mjs';
import { chooseMove } from './cpu.mjs';
import { animateTable, enableDrag, snapshot } from './motion.mjs';
import { enableFeedback, feedback, feedbackEnabled, setFeedback } from './feedback.mjs';
import { setupReview } from './review.mjs';
import { describeMove, explain } from './insights.mjs';
import { strategy } from './strategy.mjs';
import { tradePlan } from './continuation.mjs';
import { matchStory } from './story.mjs';
import { annotate } from './glossary.mjs';

const $ = id => document.getElementById(id);
const key = 'portau.match.v3';
const modes = ['local', 'tabletop', 'easy', 'normal', 'hard', 'very-hard', 'extreme'];
let record, state, selected, last, timer, cpuWorker;
let replay, archivedReplay, replayTimer;
let original;
let suggestion;
$('tutor').onclick = () => {
  $('tutor').setAttribute('aria-checked', $('tutor').getAttribute('aria-checked') !== 'true');
};

function save() {
  if (original) return;
  try {
    if (state && state.turn !== null) localStorage.setItem(key, JSON.stringify(record));
    else localStorage.removeItem(key);
  } catch { $('warning').hidden = false; }
}

function restore() {
  let raw;
  try { raw = localStorage.getItem(key); }
  catch { $('warning').hidden = false; return false; }
  if (!raw) return false;
  let data;
  try { data = JSON.parse(raw); } catch { return false; }
  const { mode, starter, order, plays, handoff } = data ?? {};
  if (!modes.includes(mode) || ![0, 1].includes(starter) || !Array.isArray(order) ||
      order.length !== DECK || new Set(order).size !== DECK ||
      !order.every(r => Number.isInteger(r) && r >= 1 && r <= DECK) ||
      !Array.isArray(plays) || typeof handoff !== 'boolean' ||
      (handoff && (mode !== 'local' || !plays.length))) return false;
  state = deal(order, starter);
  last = null;
  for (const move of plays) {
    if (!apply(move) || state.turn === null) return false;
  }
  if (handoff && last.kind === 'trade') return false;
  record = { mode, starter, order, plays, handoff, tutor: data.tutor === true };
  if (Array.isArray(data.reasons)) record.reasons = data.reasons.slice(0, plays.length);
  $('tutor').setAttribute('aria-checked', record.tutor);
  return true;
}

function start(mode, starter = Math.floor(Math.random() * 2)) {
  stopReplay();
  record = { mode, starter, order: shuffled(), plays: [], handoff: false,
    tutor: mode !== 'local' && mode !== 'tabletop' && $('tutor').getAttribute('aria-checked') === 'true' };
  state = deal(record.order, starter);
  last = null;
  update('deal');
}

function menu() {
  stopReplay();
  original = null;
  cancelCpu();
  state = record = suggestion = null;
  save();
  $('game').hidden = true;
  $('menu').hidden = false;
}

const local = () => record.mode === 'local' || record.mode === 'tabletop';
const human = () => record.practice ?? 0;
const cpu = () => !local() && state.turn === 1 - human();
const shortName = seat => local() ? `Player ${seat + 1}` : seat === human() ? 'You' : 'CPU';
const name = seat => !local() && seat !== human() ? `CPU (${record.mode.replace('-', ' ')})` : shortName(seat);
const locked = () => state.turn === null || record.handoff || cpu();

function cancelCpu() {
  clearTimeout(timer);
  cpuWorker?.terminate();
  cpuWorker = null;
}

$('suggestion').onclick = () => {
  const view = visibleState(state);
  const move = suggestion;
  const card = move.card ?? move.trade;
  $('hint-card').hidden = !card;
  if (card) {
    $('hint-card').classList.toggle('red', Math.floor((card - 1) / SIZE) % 2 === 1);
    $('hint-card').innerHTML = face(card);
  }
  $('lesson-title').textContent = $('suggestion').firstElementChild.textContent;
  const notes = [explain(view, move, { best: move, cost: 0 }).reason];
  if (move.trade) {
    const { targets, hits, size, fallback } = tradePlan(view, move);
    if (hits) {
      const draws = new Intl.ListFormat('en', { type: 'disjunction' }).format(targets.map(t => label(t.rank)));
      notes.push(`Look for ${draws}. That’s ${hits} of ${size} possible draws. You can use the new card immediately.`);
    }
    if (fallback) notes.push(`If the new card is blocked, consider this next: ${describeMove(fallback)}.`);
  } else if (!move.redraw) {
    const plan = strategy(view, move, null, [shortName(0), shortName(1)]);
    if (plan.patterns.some(tag => tag !== 'Counterplay' && tag !== 'Equal exchange') ||
        (!rankOf(move.card) && !view.board[move.rank - 1] && view.board.filter(c => !c).length > 1)) {
      notes.push(...plan.reasons);
    }
    if (plan.exchange) {
      const { move: reply, points, gap } = plan.exchange;
      notes.push(`The CPU can answer with ${describeMove(reply)} for ${points} points. That would ${gap ? `leave you ${Math.abs(gap)} ${Math.abs(gap) === 1 ? 'point' : 'points'} ${gap > 0 ? 'ahead' : 'behind'}` : 'tie the game'}.`);
    } else if (plan.threats.length) notes.push(plan.threats[0]);
  }
  $('lesson-body').replaceChildren(...notes.map(text => {
    const p = document.createElement('p');
    p.textContent = text;
    return p;
  }));
  openDialog('lesson');
};

function tutorTurn() {
  if (!record.tutor || local() || locked() || suggestion) return;
  const view = visibleState(state);
  decide(view, 'extreme', move => {
    suggestion = move;
    const button = $('suggestion');
    button.firstElementChild.textContent = move.redraw ? 'Draw four' : move.trade ? describeMove(move)
      : `${preview(view, move).kind === 'steal' ? 'Steal with' : 'Play'} ${describeMove(move)}`;
    $('turn').hidden = true;
    button.hidden = false;
    const card = move.card ?? move.trade;
    if (card) $('bottom').querySelector(`[data-card="${card}"]`).classList.add('suggested');
  });
}

// CPU decisions and tutor suggestions run on opposite turns.
function decide(view, level, receive) {
  const explain = cpu();
  const fallback = () => {
    let reason;
    const move = chooseMove(view, level, Math.random, explain ? text => { reason = text; } : undefined);
    receive(move, reason);
  };
  if (level !== 'extreme' || !window.Worker) return fallback();
  try {
    cpuWorker = new Worker(new URL('./extreme-worker.mjs', import.meta.url), { type: 'module' });
  } catch {
    return fallback();
  }
  const worker = cpuWorker;
  const current = state;
  worker.onmessage = worker.onerror = event => {
    if (worker !== cpuWorker || current !== state) return;
    cancelCpu();
    if (event.type === 'error') fallback();
    else receive(event.data.move, event.data.reason);
  };
  worker.postMessage({ view, explain });
}

function schedule() {
  cancelCpu();
  if (!state || document.querySelector('dialog[open]')) return;
  if (!cpu()) return tutorTurn();
  const current = state;
  timer = setTimeout(() => {
    if (current === state) decide(visibleState(current), record.mode, (move, reason) => commit(move, undefined, reason));
  }, 450);
}

function apply(move) {
  const action = preview(state, move);
  if (!action) return false;
  last = { seat: state.turn, move, ...action };
  state = play(state, move);
  return true;
}

function commit(move, drop, reason) {
  const remaining = state.reserve.length;
  if (!apply(move)) return;
  if (reason) (record.reasons ??= [])[record.plays.length] = reason;
  record.plays.push(move);
  if (state.turn === null && !original) review.complete(record);
  record.handoff = record.mode === 'local' && state.turn !== null && last.kind !== 'trade';
  update(last.kind, drop, state.reserve.length > remaining);
}

async function update(action, drop, recycled = false) {
  const current = state;
  const before = action === 'deal' ? new Map() : action && snapshot();
  selected = null;
  save();
  render(visibleState(current));
  if (action) feedback(action, current.turn === null);
  await animateTable(before, action, drop, recycled);
  if (state !== current) return;
  if (current.turn === null) seekReplay(0, true);
  else schedule();
}

// A 100 × 140 face keeps the corner indices clear of the pip columns at any size.
const layouts = [
  [], [70], [30,110], [30,70,110], [30,110], [30,110],
  [30,70,110], [30,70,110], [30,70,110], [28,56,84,112], [28,56,84,112]
];
const centers = { 5: [70], 7: [50], 8: [50,90], 9: [70], 10: [42,98] };
const suits = ['♠', '♥', '♣', '♦'];
const suitPaths = [
  'M0-10C-3-6-10-2-10 3C-10 9-3 9-1 5L-4 10H4L1 5C3 9 10 9 10 3C10-2 3-6 0-10Z',
  'M0 10C-2 7-10 1-10-4C-10-10-3-11 0-6C3-11 10-10 10-4C10 1 2 7 0 10Z',
  'M-3-1A5 5 0 1 1 3-1A5 5 0 1 1 1 5L4 10H-4L-1 5A5 5 0 1 1-3-1Z',
  'M0-10L8 0 0 10-8 0Z'
];
const court = {
  J: `<path d="M29 91Q29 80 43 73L48 65 32 72 25 65 40 46 40 36 50 43Q75 44 74 91Z"/>
      <path fill="#daaa53" d="M52 48Q71 56 68 85L62 80Q67 63 52 48Z"/>
      <circle cx="43" cy="55" r="2.8" fill="#fff6e2"/>`,
  Q: `<path d="M25 54L41 68 50 44 59 68 75 54 67 86H33Z"/>
      <circle cx="25" cy="53" r="4"/><circle cx="75" cy="53" r="4"/>
      <path fill="#daaa53" d="M50 37L56 44 50 51 44 44ZM50 67L55 74 50 81 45 74Z"/>`,
  K: `<path d="M47 35H53V41H59V47H53V54H47V47H41V41H47Z"/>
      <path d="M32 86C8 56 34 47 50 56C66 47 92 56 68 86Z"/>
      <path fill="none" stroke="#daaa53" stroke-width="4" d="M50 57V83M33 61Q26 67 38 81M67 61Q74 67 62 81"/>`
};

function face(card) {
  const rank = rankOf(card);
  if (!rank) return `<svg class="face joker" viewBox="0 0 100 140" aria-hidden="true">
    <text x="50" y="21" text-anchor="middle" font-size="17">JOKER</text>
    <path d="M22 86Q24 61 12 56Q25 42 39 65Q36 41 56 36Q47 49 57 66Q74 43 87 56Q70 63 74 87Z"/>
    <path fill="#bf8e3b" d="M21 90Q48 82 75 90L75 98Q48 91 21 98Z"/>
    <g fill="#bf8e3b"><circle cx="11" cy="56" r="5"/><circle cx="58" cy="35" r="5"/><circle cx="88" cy="56" r="5"/></g>
    <text x="50" y="125" text-anchor="middle" font-size="15">WILD</text></svg>`;
  const path = suitPaths[Math.floor((card - 1) / SIZE)];
  const pip = (x, y, size) => `<path d="${path}" transform="translate(${x} ${y}) scale(${size})"/>`;
  const value = label(rank);
  const indexSize = rank === 10 ? 'font-size="21" textLength="19" lengthAdjust="spacingAndGlyphs"' : 'font-size="23"';
  const corner = `<text x="14" y="23" text-anchor="middle" ${indexSize}>${value}</text>${pip(14, 36, .56)}`;
  let center = '';
  if (court[value]) {
    center = `${court[value]}<path fill="#daaa53" d="M30 88H70V92H30Z"/>${pip(50,104,.7)}`;
  } else {
    const size = rank === 1 ? 2.1 : rank >= 9 ? .75 : .82;
    const spot = (x, y) => pip(x, y, y > 70 ? -size : size);
    for (const y of layouts[rank]) {
      center += rank <= 3 ? spot(50, y) : spot(33, y) + spot(67, y);
    }
    for (const y of centers[rank] ?? []) center += spot(50, y);
  }
  return `<svg class="face" viewBox="0 0 100 140" aria-hidden="true">${corner}<g transform="rotate(180 50 70)">${corner}</g>${center}</svg>`;
}

$('fan').innerHTML = [11, 25, 1, 26, 10].map((card, i) =>
  `<span class="card ${card > SIZE ? 'red' : ''}" style="--angle:${(i - 2) * 15}deg;z-index:${3 - Math.abs(i - 2)}">${face(card)}</span>`
).join('');

function cards(id, title, hand, legal, fresh) {
  $(id).innerHTML = `<h2>${title}</h2><div class="cards">${hand.map(card => {
    const suit = Math.floor((card - 1) / SIZE);
    const text = label(rankOf(card)) + (suits[suit] || '');
    const enabled = legal.some(m => m.card === card || m.trade === card);
    const drawn = fresh.includes(card);
    const disabled = enabled ? '' : legal.length && $(id).classList.contains('active') ? 'aria-disabled="true"' : 'disabled';
    return `<button class="card ${suit % 2 ? 'red' : ''}" data-card="${card}" aria-label="${text}${drawn ? ', just drawn' : ''}" ${disabled}>${face(card)}${drawn ? '<small>New</small>' : ''}</button>`;
  }).join('')}</div>`;
}

function describeLast(view, entry = last) {
  if (!entry) return original ? 'Practice against Very Hard' : `Opening card: ${label(view.board.findIndex(Boolean) + 1)}`;
  const { seat, kind, move, points } = entry;
  const who = shortName(seat);
  if (kind === 'redraw') return `${who} drew four and skipped`;
  if (kind === 'trade') return `${who} traded ${label(rankOf(move.trade))} (−1)`;
  if (kind === 'steal') return `${who} took the Joker with ${label(move.rank)}`;
  return `${who} played ${rankOf(move.card) ? '' : 'Joker as '}${label(move.rank)} (+${points})`;
}

// Replay the recorded inputs, never a fresh CPU decision or a live commit.
function stopReplay() {
  clearTimeout(replayTimer);
  replay = null;
}

function scheduleReplay() {
  clearTimeout(replayTimer);
  const active = archivedReplay ?? replay;
  if (!active?.playing || document.hidden || (!archivedReplay && document.querySelector('dialog[open]'))) return;
  const words = active.lines[active.position].split(' ').length;
  replayTimer = setTimeout(() => active.seek(active.position + 1, true), Math.max(1500, words * 300));
}

function createReplay(source, players, lines, track, caption, controls) {
  controls.replaceChildren($('replay-controls').content.cloneNode(true));
  const hands = controls.querySelector('.replay-hands');
  const step = controls.querySelector('.step');
  const previous = controls.querySelector('.previous');
  const next = controls.querySelector('.next');
  const playback = controls.querySelector('.playback');
  const { plays } = source;
  const initial = source.initial ?? deal(source.order, source.starter);
  const player = { position: 0, playing: false, seek, lines };
  let game = initial, mover;

  function seek(position, playing = false) {
    if (position < player.position) {
      player.position = 0;
      game = initial;
      mover = undefined;
    }
    while (player.position < position) {
      mover = game.turn;
      game = play(game, plays[player.position++]);
    }
    const end = position === plays.length;
    player.playing = playing && !end;
    drawBoard(game, false, null, track);
    const rank = plays[position - 1]?.rank;
    if (rank) track.children[rank - 1].classList.add('played');
    caption.textContent = lines[position];
    hands.innerHTML = game.hands.map((hand, seat) => {
      const cards = hand.map(card => {
        const suit = Math.floor((card - 1) / SIZE);
        return `<span class="card ${suit % 2 ? 'red' : ''}" role="img" aria-label="${label(rankOf(card))}${suits[suit] ?? ''}">${face(card)}</span>`;
      }).join('');
      return `<div class="${seat === mover ? 'mover' : ''}">${players[seat]}: ${game.scores[seat]}<div class="cards">${cards}</div></div>`;
    }).join('');
    step.textContent = `${position} / ${plays.length}`;
    previous.disabled = !position;
    next.disabled = end;
    playback.textContent = end ? 'Replay' : player.playing ? 'Pause' : position ? 'Resume' : 'Play';
    scheduleReplay();
  }

  previous.onclick = () => seek(player.position - 1);
  next.onclick = () => seek(player.position + 1);
  playback.onclick = () => {
    if (player.position === plays.length) seek(0, true);
    else {
      player.playing = !player.playing;
      playback.textContent = player.playing ? 'Pause' : 'Resume';
      scheduleReplay();
    }
  };
  return player;
}

function seekReplay(position, playing = false) {
  replay = createReplay(record, [shortName(0), shortName(1)], story, $('track'), $('last'), $('replay'));
  replay.seek(position, playing);
}
document.addEventListener('visibilitychange', scheduleReplay);

let story;
$('read-story').onclick = () => showStory(record, story);

function showStory(game, lines, players) {
  const body = $('story-body');
  const paragraphs = [lines[0]];
  let turn = '';
  game.plays.forEach((move, i) => {
    turn += lines[i + 1];
    if (move.trade) turn += ' ';
    else {
      paragraphs.push(turn);
      turn = '';
    }
  });
  body.replaceChildren(...paragraphs.map(text => {
    const p = document.createElement('p');
    p.textContent = text;
    return p;
  }));
  annotate(body);
  $('story-title').textContent = players ? 'Match replay' : 'Match story';
  openDialog('story');
  if (players) {
    const panel = document.createElement('section');
    panel.id = 'archive-replay';
    panel.innerHTML = `<div class="archive-board" aria-label="Playing board"></div>
      <div class="archive-controls"></div><p class="archive-caption"></p><h4>Match story</h4>`;
    body.prepend(panel);
    archivedReplay = createReplay(game, players, lines, panel.querySelector('.archive-board'),
      panel.querySelector('.archive-caption'), panel.querySelector('.archive-controls'));
    archivedReplay.seek(0, true);
  }
  body.scrollTop = 0;
}
$('story').onclose = () => {
  if (archivedReplay) {
    archivedReplay = null;
    $('archive-replay').remove();
  }
  scheduleReplay();
};

function render(view) {
  suggestion = null;
  $('suggestion').hidden = true;
  $('turn').hidden = false;
  $('menu').hidden = true;
  $('game').hidden = false;
  const over = view.turn === null;
  const tabletop = record.mode === 'tabletop' && !over;
  $('game').classList.toggle('tabletop', tabletop);
  $('game').classList.toggle('reversed', tabletop && view.turn === 1);
  const bottom = record.mode === 'local' ? (over ? last.seat : record.handoff ? 1 - view.turn : view.turn) : human();
  $('exit').textContent = original ? '‹ Review' : '‹ Menu';
  $('review-match').textContent = original ? 'Review' : 'Review match';
  $('rematch').textContent = original ? 'Retry' : 'Rematch';
  const legal = locked() ? [] : moves(view);
  const win = winner(view);
  $('game').classList.toggle('finished', over);
  if (over) {
    story = matchStory(record.initial ?? deal(record.order, record.starter), record.plays, [shortName(0), shortName(1)], record.reasons);
    view.scores.forEach((points, i) => {
      const score = $(i ? 'second-score' : 'first-score');
      score.classList.toggle('winner', win === i);
      score.innerHTML = `${name(i)}<strong>${points}</strong>`;
    });
  }
  $('turn').textContent = over ? win === -1 ? 'Draw' : local() ? `${name(win)} wins` : win === human() ? 'You win' : 'House wins'
    : record.handoff ? `Pass to ${name(view.turn)}` : cpu() ? 'CPU is thinking…' : local() ? `${name(view.turn)}’s turn` : original ? 'Practice' : 'Your turn';
  $('ready').hidden = !record.handoff;
  $('last').textContent = describeLast(view);
  $('result').hidden = !over;
  $('replay').hidden = !over;
  if (over) $('replay').replaceChildren();
  $('action').hidden = over;
  $('action').style.visibility = record.handoff ? 'hidden' : '';
  for (const id of ['top', 'bottom']) {
    const seat = id === 'bottom' ? bottom : 1 - bottom;
    $(id).hidden = over;
    const active = seat === view.turn;
    $(id).classList.toggle('active', active);
    if (over) continue;
    const trades = view.trades[seat];
    const title = `${tabletop ? '<button class="seat-menu plain">Menu</button>' : ''}
      <span>${name(seat)}</span><strong aria-live="polite" aria-label="${view.scores[seat]} points">${view.scores[seat]}</strong>
      <span class="trades" role="img" aria-label="${trades} trades left">${'◆'.repeat(trades)}${'◇'.repeat(4 - trades)}</span>
      ${tabletop ? `<b>${active ? 'Your turn' : 'Waiting'}</b>` : ''}`;
    cards(id, title, view.hands[seat], legal, view.fresh);
  }
  $('reserve').hidden = over;
  $('deck-count').textContent = view.remaining ? `${view.remaining} left` : 'Recycle';
  forecast(view);
}

function showSlotValues(board, drop, track = $('track')) {
  const projected = drop?.rank ? board.with(drop.rank - 1, drop.card) : board;
  track.classList.toggle('projecting', projected !== board);
  for (const slot of track.querySelectorAll('.empty')) {
    const rank = Number(slot.dataset.slot);
    // The drop earns its current value; only the other slots see the new card.
    const { points } = placement(rank === drop?.rank ? board : projected, rank);
    if (slot.dataset.points === String(points)) continue;
    slot.dataset.points = points;
    slot.setAttribute('aria-label', `${label(rank)}: open, ${points} points`);
    slot.lastElementChild.textContent = `+${points}`;
  }
}

function drawBoard(view, dragging = false, p = null, track = $('track')) {
  const board = view.board;
  const wild = selected && !rankOf(selected.card);
  track.innerHTML = board.map((card, i) => {
    const rank = i + 1;
    const mark = dragging ? (preview(view, { card: selected.card, rank }) ? 'droppable' : '')
      : rank === selected?.rank ? 'target' : rank === p?.left || rank === p?.right ? 'bound' : '';
    if (!card) {
      const target = wild && !dragging;
      const tag = target ? 'button' : 'span';
      const control = target ? `data-rank="${rank}" aria-pressed="${rank === selected.rank}"` : '';
      return `<${tag} data-slot="${rank}" ${control} class="empty ${mark}">${label(rank)}<i></i></${tag}>`;
    }
    const suit = Math.floor((card - 1) / SIZE);
    const symbol = suits[suit] ?? 'Joker';
    const style = suit === 4 ? 'joker' : suit % 2 ? 'red' : '';
    const motif = suit === 4 ? '<path d="M-9-5L-4 0 0-8 4 0 9-5 6 6H-6Z"/>' : `<path d="${suitPaths[suit]}"/>`;
    return `<span data-slot="${rank}" data-piece="${card}" class="${style} ${mark}" aria-label="${label(rank)}: ${symbol}">${label(rank)}<svg viewBox="-11 -11 22 22" aria-hidden="true">${motif}</svg></span>`;
  }).join('');
  showSlotValues(board, null, track);
}

function forecast(view, dragging = false) {
  const p = preview(view, selected);
  for (const card of document.querySelectorAll('[data-card]')) card.setAttribute('aria-pressed', Number(card.dataset.card) === selected?.card);
  const wild = selected && !rankOf(selected.card);
  drawBoard(view, dragging, p);
  const blocked = !locked() && preview(view, { redraw: true }) !== null;
  const trade = selected && preview(view, { trade: selected.card });
  $('trade').disabled = !trade;
  $('confirm').disabled = !p && !blocked;
  let hint = '';
  let button = 'Play';
  if (blocked) {
    hint = trade ? 'Trade or skip to draw four' : 'No playable cards';
    button = 'Skip & draw 4';
  } else if (wild && !p) hint = 'Tap an open slot for your Joker';
  else if (p?.kind === 'steal') {
    hint = 'Take the Joker for 0 points';
    button = 'Steal Joker';
  } else if (p) {
    hint = p.points === 7 ? 'Exact midpoint' : p.points === 4 ? 'Between two cards' : 'Outside the gap';
    button = `Play ${wild ? 'Joker as ' : ''}${label(selected.rank)} (+${p.points})`;
  } else if (trade) hint = 'Rank occupied. Trade for 1 point.';
  $('forecast').textContent = dragging ? (trade ? 'Drop on a slot or trade for 1 point' : 'Drop on a highlighted slot') : hint;
  $('confirm').textContent = button;
}

enableDrag({
  begin(card) {
    selected = { card, rank: rankOf(card) };
    forecast(visibleState(state), true);
  },
  resolve(card, target) {
    const move = target.id === 'trade' ? { trade: card } : { card, rank: Number(target.dataset.slot) };
    return preview(state, move) ? move : null;
  },
  hover(move) {
    showSlotValues(state.board, move);
  },
  finish(move, drop) {
    if (move && !locked()) commit(move, drop);
    else {
      selected = null;
      forecast(visibleState(state));
    }
  },
});

$('game').addEventListener('contextmenu', event => {
  const card = event.target.closest('.active button[data-card]');
  if (!card || event.button !== 2 || event.pointerType === 'touch' || locked()) return;
  event.preventDefault();
  if (!document.body.classList.contains('dragging')) commit({ trade: Number(card.dataset.card) });
});

$('game').addEventListener('click', event => {
  if (event.target.closest('.seat-menu')) {
    openDialog('leave', !!event.target.closest('#top'));
    return;
  }
  const button = event.target.closest('.card, [data-rank]');
  if (!button || locked() || button.disabled || document.body.classList.contains('dragging')) return;
  const card = Number(button.dataset.card);
  if (button.ariaDisabled === 'true') {
    selected = null;
    forecast(visibleState(state));
    $('forecast').textContent = state.fresh.includes(card) ? 'New card. Wait a turn to trade.'
      : !state.trades[state.turn] ? 'Rank occupied. No trades left.'
      : 'Rank occupied. Trading costs 1 point.';
    return;
  }
  selected = card ? { card, rank: rankOf(card) } : { card: selected.card, rank: Number(button.dataset.rank) };
  forecast(visibleState(state));
});
$('confirm').onclick = () => {
  if (!locked()) commit(preview(state, selected) ? selected : { redraw: true });
};
$('trade').onclick = () => { if (!locked() && selected) commit({ trade: selected.card }); };
$('ready').onclick = () => { record.handoff = false; update('swap'); };
// Practice is a separate, unsaved match. Keep the reviewed deal and cursor intact.
function practice(initial) {
  stopReplay();
  original ??= { record, state, last };
  record = { mode: 'very-hard', practice: initial.turn, initial, plays: [], handoff: false };
  state = initial;
  selected = last = null;
  update();
}

const review = setupReview({
  face, practice,
  readStory(game, players) {
    showStory(game, matchStory(deal(game.order, game.starter), game.plays, players, game.reasons), players);
  },
  board: (view, track) => drawBoard(view, false, null, track),
  close() {
    if (replay) scheduleReplay();
  }
});

function openReview() {
  cancelCpu();
  clearTimeout(replayTimer);
  if (original) {
    stopReplay();
    ({ record, state, last } = original);
    original = selected = null;
    render(visibleState(state));
    seekReplay(record.plays.length);
  }
  review.open();
}

$('review-match').onclick = openReview;
$('rematch').onclick = () => original ? practice(record.initial) : start(record.mode, 1 - record.starter);
$('home').onclick = menu;
for (const button of document.querySelectorAll('[data-mode]')) button.onclick = event => {
  if (button.dataset.mode === 'extreme' && (event.pointerType === 'touch' || matchMedia('(hover: none)').matches)) {
    openDialog('extreme-warning');
  } else start(button.dataset.mode);
};
$('start-extreme').onclick = () => start('extreme');
function openDialog(id, inverted = $('game').classList.contains('reversed') && !$('game').hidden) {
  cancelCpu();
  clearTimeout(replayTimer);
  $(id).classList.toggle('inverted', inverted);
  $(id).showModal();
}
for (const button of document.querySelectorAll('.help')) button.onclick = () => {
  openDialog('rules');
  $('rules').scrollTop = 0;
};
document.querySelector('.settings').onclick = () => openDialog('settings');
for (const event of ['pointerdown', 'keydown']) document.addEventListener(event, enableFeedback, { passive: true });
function showFeedback() {
  $('feedback').setAttribute('aria-pressed', feedbackEnabled());
  $('feedback').textContent = `Sound & vibration: ${feedbackEnabled() ? 'On' : 'Off'}`;
}
$('feedback').onclick = () => {
  setFeedback(!feedbackEnabled());
  showFeedback();
  if (feedbackEnabled()) feedback('place', false);
};
showFeedback();
$('exit').onclick = () => original ? openReview() : state.turn === null ? menu() : openDialog('leave');
$('quit').onclick = menu;
for (const dialog of document.querySelectorAll('#rules,#settings,#leave')) dialog.onclose = () => {
  schedule();
  scheduleReplay();
};
if (restore()) update();
else menu();

let promptEvent;
const standalone = matchMedia('(display-mode: standalone)').matches;
$('installation').hidden = standalone;
if (!window.isSecureContext) $('instructions').textContent = 'Use HTTPS or localhost to install for offline play.';
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  promptEvent = event;
  $('install').hidden = false;
  $('instructions').hidden = true;
});
$('install').onclick = async () => {
  const event = promptEvent;
  promptEvent = null;
  $('install').hidden = true;
  $('instructions').hidden = false;
  await event.prompt();
};
window.addEventListener('appinstalled', () => {
  promptEvent = null;
  $('installation').hidden = true;
});

async function prepareOffline() {
  const status = $('offline');
  const unavailable = () => { status.textContent = 'Offline play unavailable'; };
  if (!('serviceWorker' in navigator)) return unavailable();
  const workers = navigator.serviceWorker;
  try {
    const registration = await workers.register('./sw.js');
    const installing = registration.installing;
    if (installing && !registration.active) {
      const check = () => {
        if (installing.state === 'redundant' && !registration.active) unavailable();
      };
      installing.addEventListener('statechange', check);
      check();
    }
    const ready = await workers.ready;
    if (ready.scope !== registration.scope) return unavailable();
    const report = () => {
      if (workers.controller && workers.controller === registration.active) {
        status.textContent = 'Ready offline';
        status.classList.add('ready');
      }
    };
    workers.addEventListener('controllerchange', report);
    report();
  } catch { unavailable(); }
}
prepareOffline();
