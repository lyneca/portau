const definitions = new Map();
function define(terms, explanation) {
  for (const term of terms.split('|')) definitions.set(term, explanation);
}

define('equal exchange', 'Both sides can score the same number of points on consecutive plays. The gap between their scores stays the same.');
define('counterplay', 'An immediate reply that can undo some or all of the advantage gained by a move.');
define('preparation', 'Improving a hand before committing to a play. A trade costs a point but keeps the turn.');
define('initiative', 'Choosing which scoring chances open next, so the other player has to respond to your plan.');
define('free draw', 'Filling an open slot normally gives you a replacement at no cost. You see it after committing to your play, not before.');
define('possible improvement', 'Another strategy looks stronger, but the estimates are too close or inconsistent to call this a mistake.');
define('confidence', 'How reliably the review can distinguish the strongest strategy. This is not the probability of winning.');
define('setup|setups', 'A play that creates a scoring chance for a later turn. Your opponent may still be able to spoil it.');
define('forced win|forced wins', 'You can guarantee victory against every reply and every possible draw if you keep playing correctly. A high estimated chance alone is not proof.');
define('fork|forks', 'You create two or more threats that your opponent cannot stop with a single reply.');
define('denial|denied a seven', 'You take away a scoring chance your opponent already had, for example by splitting a gap before they can score 7.');
define('sacrifice|sacrifices', 'You pass up points now to improve your chances of winning later.');
define('trap|traps', 'A tempting reply for your opponent gives you a stronger follow-up. They can avoid the trap by choosing differently.');
define('tempo', 'An advantage in timing. If your opponent must skip, you can use the same board again before they change it.');
define('joker saving', 'You keep a Joker in hand so you can use it on a more valuable rank later.');
define('exhaust', 'You leave your opponent unable to play and without the trades or points needed to buy a replacement.');
define('calculated risk', 'You choose a better chance of winning even though a bad outcome could cost you more points.');
define('comeback', 'From behind, you choose a path that gives you a chance to turn the game around, even if it could mean a bigger loss.');

define('rank|ranks', 'The value of a card, from Ace to King, regardless of suit. Each rank has one space on the board.');
define('gap|gaps', 'The empty spaces between two occupied ranks. A play inside scores 4 points, or 7 at the exact center.');
define('midpoint|midpoints', 'An empty rank equally far from the nearest occupied rank on each side. For example, playing 5 between 3 and 7 scores 7 points.');
define('opened a seven', 'Your play created a new way for your opponent to score 7 with a card already in their hand.');
define('trade|trades|trading|traded', 'Spend 1 point to replace one card and keep your turn. Each player has four trades for the whole match.');
define('redraw|redraws|redrawing|redrew', 'When you cannot play or steal, you can replace all four cards for free, but you give up this turn.');
define('steal|steals|stealing|stolen|joker steal|joker steals', 'Replace a Joker on the board with a card of that rank. You take the Joker instead of drawing, score 0 and end your turn.');
define('joker|jokers|wild card|wild cards', 'A card that can fill any empty rank for its usual points. A matching card can take the Joker off the board later.');
define('exposed joker|exposed a joker', 'You played a Joker where your opponent already has a matching card to take it.');
define('blocked', 'A blocked card cannot fill a space or take a Joker. If every card is blocked, you can skip and redraw, or trade if you can afford it.');
define('fresh|freshly drawn', 'A card received in a trade this turn. You can play it right away but cannot trade it again until a later turn.');
define('playable|playable cards', 'Cards you can use right now, either to fill an empty space or to take a Joker.');
define('hand flexibility', 'How many different ranks you can play with the cards you hold. Two suits of the same rank do not give you two different targets.');

define('quality|move quality|decision quality', 'How close the move was to the strongest choice available at the time. Higher is better. It does not measure how hard the choice was or how lucky the next draw was.');
define('match value', 'Chance of winning plus half the chance of a tie. For example, 60% wins and 20% ties give a match value of 70%.');
define('percentage point|percentage points', 'The difference between two percentages. A drop from 80% to 70% is a loss of 10 percentage points.');
define('exact odds', 'The chances are calculated from all relevant draws and replies, rather than estimated from a selection of trial games.');
define('estimated odds', 'The chances come from trying possible ways the game could end. A very high estimate does not guarantee a win.');
define('proven', 'The result follows from a guarantee or an exhaustive calculation, rather than a sample of possible draws.');
define('first pass', 'A quick estimate while the review is still running. The odds and grade can change as more possibilities are checked.');
define('deep review', 'The more thorough analysis of this decision. Even after this step, percentages are estimates unless the outcome is proven or the odds are exact.');
define('worst margin explored|worst margin seen', 'The lowest score difference found in the endings the review tried. An ending it did not check could be worse.');
define('worst final margin', 'The lowest final score difference among the possible outcomes considered for this choice. A negative number means a loss.');
define('margin|margins|winning margin|final margin|expected final margin', 'One player’s score minus the other’s. A positive number means a lead. An expected margin averages possible finishes, not just the recorded result.');
define('swing|swings', 'A change in which player is favored, or by how much. Both the move and the new cards revealed can cause a swing.');
define('continuation|continuations', 'A possible sequence of moves and draws from this position. It illustrates what could happen, not necessarily what happened in the match.');
define('disruption|disruptions|disrupting draws|disrupting draw|disruptive draws', 'A card or reply that can break up a planned follow-up, for example by letting the opponent fill your target space first.');
define('unseen cards|unseen card', 'Cards whose location in the draw pile is unknown. The review uses the information available then, not the actual order of later draws.');
define('sample|samples|sampled|sampling', 'The analysis tries a selection of possible outcomes rather than checking every one. More samples can give a steadier estimate.');
define('simulation|simulations|simulated|simulate|simulates', 'A trial game from this position using possible draws and replies. Repeating it helps estimate how often a move wins.');
define('endgame|endgames', 'The last part of a game, when only a few spaces are open. Sometimes every possible finish can be checked.');
define('opening potential|potential', 'The points the cards in a hand could score if the board stayed as it is. Each open rank counts once. This is not a prediction of the final score.');
define('typical opening', 'Average starting hand potential across all possible hands with the same first card on the board.');
define('opening edge', 'How much better or worse the starting hand was than an average hand on the same starting board, measured in potential points.');
define('draw luck|trade luck', 'How much more or less scoring potential the new cards gave you than an average draw from that pile. Trade luck leaves out the 1-point fee.');

define('grade|grades', 'A rating of the choice you made compared with the strongest alternative, before the next card was known.');
define('brilliant', 'A top play that passes up at least 2 immediate points and beats every alternative by at least 10 percentage points of match value.');
define('best', 'One of the strongest choices the review found. More than one move can be equally good.');
define('good', 'Close to the strongest choice. It gives up less than 5 percentage points of match value.');
define('inaccuracy|inaccuracies', 'A small slip that gives up at least 5 but less than 12 percentage points of match value.');
define('mistake', 'A choice that gives up at least 12 but less than 25 percentage points of match value.');
define('blunder|blunders', 'A major slip that gives up at least 25 percentage points of match value, such as letting a likely win slip away.');
define('difficulty|move difficulty', 'How hard it was to spot the strongest play, whether or not you found it. This is separate from the grade.');
define('forced', 'There is only one meaningful choice. Different suits that do the same thing count as one choice.');
define('obvious', 'The strongest move stands out from what it scores right away.');
define('tactical', 'Finding the strongest move calls for anticipating the opponent’s reply.');
define('strategic', 'Finding the strongest move calls for looking several turns ahead.');
define('exceptional', 'An unusually difficult decision where the winning idea is easy to overlook.');
define('easy', 'The CPU picks randomly from its legal actions.');
define('normal', 'The CPU favors the most points it can score right now.');
define('hard', 'The CPU looks at its move, your reply and its next play, allowing for possible draws.');
define('very hard', 'The CPU looks up to five plays ahead, tries possible draws and weighs the cost of trading.');
define('extreme', 'The CPU compares chances of winning across possible draws and replies. It cannot see the hidden deck order.');

// Longer phrases such as “Forced win” and “Very Hard” take precedence.
const terms = new RegExp(`\\b(?:${[...definitions.keys()].sort((a, b) => b.length - a.length).join('|')})\\b`, 'gi');
const labels = /^(best|good|forced|tactical|strategic|obvious|exceptional|easy|normal|hard|extreme)$/;
const skip = 'button, a, summary, label, input, textarea, select, [contenteditable], [role="button"], [role="link"], [role="img"], [aria-hidden="true"], svg, script, style, [data-slot], .glossary-tip';

// Only decorate bare ranks in card phrases. Scores, move numbers, trade
// counts, percentages and the board itself must never look like cards.
const tokens = /(?:10|[2-9AJQK])[♠♥♣♦]|(?<=\b(?:the|as|at|or|and|between|matching|playing|draw|Playing|work:) )(?:10|[2-9AJQK])\b(?![.%]?\d| (?:points?|trades?|cards?|moves?|total|of)\b)|(?:[+−-]?\d+(?:\.\d+)?)(?: points?\b|(?=-point\b))|\b(?:CPU|Player [12])\b/g;

function illustrate(node) {
  const text = node.data;
  let start = 0, fragment;
  for (const { 0: word, index } of text.matchAll(tokens)) {
    if (index && /[\d.]/.test(text[index-1])) continue;
    fragment ??= document.createDocumentFragment();
    const span = document.createElement('span');
    if (word === 'Player 1') span.className = 'first-seat';
    else if (word === 'CPU' || word === 'Player 2') span.className = 'second-seat';
    else if (word.includes('point') || text.startsWith('-point', index + word.length)) span.className = 'point-value';
    else span.className = /[♥♦]/.test(word) ? 'mini-card red' : 'mini-card';
    span.textContent = word;
    fragment.append(text.slice(start, index), span);
    start = index + word.length;
  }
  if (fragment) {
    fragment.append(text.slice(start));
    node.replaceWith(fragment);
  }
}

function mark(node, seen) {
  const text = node.data;
  let fragment, start = 0;
  for (const { 0: name, index } of text.matchAll(terms)) {
    const key = name.toLowerCase();
    // Avoid ordinary prose like “personal best” and “strategic insights”.
    if (labels.test(key) && (name === key || /^ (?:insights|patterns|margin|reply|response|to)\b/i.test(text.slice(index + name.length)))) continue;
    const definition = definitions.get(key);
    if (seen.has(definition)) continue;
    seen.add(definition);
    fragment ??= document.createDocumentFragment();
    const term = document.createElement('span');
    term.className = 'glossary-term';
    term.setAttribute('role', 'button');
    term.tabIndex = 0;
    term.textContent = name;
    fragment.append(text.slice(start, index), term);
    start = index + name.length;
  }
  if (fragment) {
    fragment.append(text.slice(start));
    node.replaceWith(fragment);
  }
}

function position(term, tip) {
  const view = window.visualViewport;
  const left = (view?.offsetLeft ?? 0) + 8;
  const top = (view?.offsetTop ?? 0) + 8;
  const width = (view?.width ?? window.innerWidth) - 16;
  const height = (view?.height ?? window.innerHeight) - 16;
  tip.style.maxWidth = `${width}px`;
  tip.style.maxHeight = `${height}px`;
  const box = term.getBoundingClientRect();
  const size = tip.getBoundingClientRect();
  const x = box.left + (box.width - size.width) / 2;
  const below = box.bottom + 6;
  const y = below + size.height <= top + height ? below : box.top - size.height - 6;
  tip.style.left = `${Math.max(left, Math.min(x, left + width - size.width))}px`;
  tip.style.top = `${Math.max(top, Math.min(y, top + height - size.height))}px`;
}

let active;
function show(root, term) {
  if (active?.term === term) return;
  active?.dismiss();
  const dialog = term.closest('dialog');
  const tip = document.createElement('div');
  tip.id = 'review-definition';
  tip.className = 'glossary-tip';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = definitions.get(term.textContent.toLowerCase());
  // Keep the fallback inside the modal, but escape scrolling/clipping on modern browsers.
  tip.popover = 'manual';
  (dialog ?? document.body).append(tip);
  tip.showPopover?.();
  term.setAttribute('aria-describedby', tip.id);
  const reposition = () => position(term, tip);
  reposition();

  const controller = new AbortController();
  const signal = controller.signal;
  let timer;
  function dismiss() {
    clearTimeout(timer);
    controller.abort();
    term.removeAttribute('aria-describedby');
    tip.remove();
    active = null;
  }
  active = { term, dismiss };
  // Allow the pointer to cross the small gap and hover over the definition.
  for (const element of [term, tip]) {
    element.addEventListener('pointerenter', () => clearTimeout(timer), { signal });
    element.addEventListener('pointerleave', event => {
      if (event.pointerType === 'mouse' && document.activeElement !== term) timer = setTimeout(dismiss, 150);
    }, { signal });
  }
  term.addEventListener('blur', dismiss, { signal });
  document.addEventListener('pointerdown', event => {
    if (!term.contains(event.target) && !tip.contains(event.target)) dismiss();
  }, { signal, capture: true });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    dismiss();
  }, { signal, capture: true });
  dialog?.addEventListener('close', dismiss, { signal });
  root.addEventListener('scroll', () => {
    // Tabbing to an offscreen term can itself scroll the review.
    const page = root.getBoundingClientRect();
    const box = term.getBoundingClientRect();
    if (box.bottom <= page.top || box.top >= page.bottom) dismiss();
    else reposition();
  }, { signal });
  window.addEventListener('resize', reposition, { signal });
  window.visualViewport?.addEventListener('resize', reposition, { signal });
  window.visualViewport?.addEventListener('scroll', reposition, { signal });
}

const bound = new WeakSet();
export function annotate(root) {
  if (active && !active.term.isConnected) active.dismiss();
  if (root.closest(skip)) return;
  if (!bound.has(root)) {
    bound.add(root);
    function open(event) {
      if (!event.target.matches('.glossary-term')) return;
      if (event.type === 'pointerover' && event.pointerType !== 'mouse') return;
      if (event.type === 'keydown') {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
      }
      show(root, event.target);
    }
    for (const type of ['pointerover', 'focusin', 'click', 'keydown']) root.addEventListener(type, open);
  }
  // A heading starts a new section. Nested panels and disclosures have
  // their own first mention, even when their parent already uses the term.
  const sections = new Map();
  let heading = root;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, node => {
    if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
    if (node.matches('h4')) heading = node;
    return node.matches('svg, [data-slot], .card, [aria-hidden="true"], .glossary-term, .mini-card') ?
      NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
  });
  let node = walker.nextNode();
  while (node) {
    const current = node;
    const parent = current.parentElement;
    const section = parent.closest('details, article, .advice, .odds') ?? heading;
    node = walker.nextNode();
    if (!parent.closest(skip)) {
      if (!sections.has(section)) sections.set(section, new Set());
      mark(current, sections.get(section));
    }
  }
  const prose = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  node = prose.nextNode();
  while (node) {
    const current = node;
    node = prose.nextNode();
    if (!current.parentElement.closest('svg, [data-slot], .card, [aria-hidden="true"], .glossary-term, .mini-card, .point-value, .first-seat, .second-seat')) illustrate(current);
  }
}
