import { label, moves, play, visibleState, preview, rankOf, SIZE } from './game.mjs';
import { strategy } from './strategy.mjs';
import { continuation, examplePlan, tradePlan } from './continuation.mjs';
import { annotate } from './glossary.mjs';
import { completed, updates, failed, run, historyRecord } from './history.mjs';
import { historyReport, local, matchList, matchReport, signed, turnOdds } from './report.mjs';
import { summarize } from './stats.mjs';
import { biggestMisses, describeMove, swingBreakdown, turningPoints } from './insights.mjs';

const $ = id => document.getElementById(id);
const options = ['Before', 'Played', 'Best'];

function advantage(match) {
  const { states, results, names } = match;
  const actual = states.map(s => s.scores[0] - s.scores[1]);
  const expected = results.map((r, i) => states[i].turn === 0 ? r.bestValue : -r.bestValue);
  if (expected.length === states.length - 1) expected.push(actual.at(-1));
  const max = Math.max(1, ...actual.map(Math.abs), ...expected.map(Math.abs));
  const x = i => 10 + 300 * i / (states.length - 1);
  const y = value => 90 - 76 * value / max;
  const series = (values, color) => `<polyline fill="none" stroke="${color}" stroke-width="2" points="${values.map((n,i) => `${x(i)},${y(n)}`).join(' ')}"/>
    ${values.map((n,i) => `<circle cx="${x(i)}" cy="${y(n)}" r="3" fill="${color}"/>`).join('')}`;
  const swings = expected.slice(1).map((n, i) => ({ i, delta: n - expected[i] })).sort((a,b) => Math.abs(b.delta) - Math.abs(a.delta));
  const final = actual.at(-1);
  const winner = names[final > 0 ? 0 : 1];
  const outcome = !final ? 'The match ended in a draw' : `${winner === 'CPU' ? 'The CPU' : winner} won by ${Math.abs(final)} ${Math.abs(final) === 1 ? 'point' : 'points'}`;
  return `<h4>${outcome}</h4><p>${names[0] === 'You' ? 'You lead above the dashed line. The CPU leads below it.' : 'Player 1 leads above the dashed line. Player 2 leads below it.'}</p>
    <div class="legend">Score lead <b>Expected final margin</b></div>
    <svg id="advantage" viewBox="0 0 320 180" role="img" aria-label="Lead by move, from plus ${max.toFixed(1)} to minus ${max.toFixed(1)} points">
      <path d="M10 90H310" stroke="currentColor" stroke-opacity=".55" stroke-dasharray="4 3"/>
      ${series(actual, 'var(--ivory)')}${series(expected, 'var(--brass)')}
      ${swings.slice(0,3).map(({i}) => `<circle cx="${x(i+1)}" cy="${y(expected[i+1])}" r="6" fill="none" stroke="var(--brass)"/>`).join('')}
    </svg><div class="axis"><span>Deal</span><span>±${max.toFixed(1)} points</span><span>Move ${states.length - 1}</span></div>
    <h4>Biggest swings</h4><p>Choose a move to see what changed. A lucky draw can shift the lead too.</p>
    ${swings.filter(s => Math.abs(s.delta) >= .05).slice(0,3).map(({i,delta}) => `<button data-index="${i}" class="link-row"><b>Move ${i+1}</b> ${describeMove(match.plays[i])} · ${names[delta > 0 ? 0 : 1]} gained ${Math.abs(delta).toFixed(1)} points of expected lead</button>`).join('')}
    <details><summary>Margins by move</summary>${actual.map((n,i) => `<button class="link-row" data-index="${Math.max(0,i-1)}">${i || 'Deal'}: ${signed(n)} actual, ${expected[i] === undefined ? '…' : signed(expected[i])} expected</button>`).join('')}</details>`;
}

function swingReport(match, turns, selected) {
  const turn = turns[selected];
  if (!turn.shares) return '<p>Analysing this turn…</p>';
  const previous = turns[selected-1];
  const steps = swingBreakdown(match, previous, turn);
  const delta = previous ? turn.labels[0] - previous.labels[0] : 0;
  const owner = match.names[0] === 'You' ? 'Your' : 'Player 1’s';
  const title = previous ? `${owner} win chance: ${previous.labels[0]}% → ${turn.labels[0]}%` : 'Opening turn';
  const grade = match.results[turn.i];
  const estimated = !grade.exact && !grade.forced && !steps.at(-1).proven;
  const main = steps.reduce((a,b) => b.delta * delta > a.delta * delta ? b : a, steps.at(-1));
  const last = steps.at(-1);
  const change = n => `${n > 0 ? '+' : '−'}${Math.abs(n * 100).toFixed(1)} percentage points`;
  const rest = previous ? turn.shares[0] - previous.shares[0] - main.delta : 0;
  const breakdown = steps.filter(step => Math.abs(step.delta) >= .005);
  const source = main.reveal ? 'After new information and re-evaluation' :
    match.plays[main.i].trade ? 'Trade decision' : 'Move decision';
  return `<section class="advice" data-seat="${delta < 0 ? 1 : 0}">
    <h5>${title}</h5>
    ${Math.abs(delta) >= 5 ? `<p>${source}: ${change(main.delta)}.${Math.abs(rest) >= .005 ? ` Other changes: ${change(rest)}.` : ''}</p>` : ''}
    <p>${main.text}</p>
    ${main !== last ? `<p>${last.text}</p>` : ''}
    ${estimated && turn.labels.includes(100) ? '<p>The chart rounds to 100%. The analysis has not proved that outcome.</p>' : ''}
    ${breakdown.length ? `<details><summary>Where the odds changed</summary>
      ${breakdown.map(step => `<p><b>${step.reveal ? `Before move ${step.i+1}` : `Move ${step.i+1}`} · ${change(step.delta)}</b><br>${step.text}</p>`).join('')}
      <p>Move changes compare the play with the strongest line found for that hand. A new estimate includes revealed cards and any change in the simulation. It isn’t a precise measure of luck.</p>
    </details>` : ''}
  </section>`;
}

function hindsightReport(match, turns, selected) {
  const { positions, scores, error, remaining } = match.hindsight;
  const { names, states, plays } = match;
  const outcome = seat => seat === -1 ? 'Draw' : seat === 0 ? (names[0] === 'You' ? 'You win' : 'Player 1 wins') :
    (names[1] === 'CPU' ? 'CPU wins' : 'Player 2 wins');
  const opening = positions[0];
  const { changes, lastWin, lost } = turningPoints(states, positions, 0);
  const changeText = ({i, before, after}) => {
    const actor = names[states[i].turn];
    const action = describeMove(plays[i]);
    const alternative = describeMove(positions[i].move);
    return `<button class="link-row" data-index="${i}"><b>Move ${i+1} · ${actor} · ${action}</b><br>
      ${outcome(before)} → ${outcome(after)}. ${alternative} would have kept the ${before === -1 ? 'draw' : 'win'}.</button>`;
  };
  const start = selected ? turns[selected-1].i + 1 : 0;
  const end = turns[selected].i + 1;
  const from = positions[start], to = positions[end];
  const here = changes.filter(c => c.i >= start && c.i < end);
  const player = names[0] === 'You' ? 'you' : 'Player 1';
  const openingText = !opening ? '' : opening.winner === 0 ? `From the deal, ${player} could force a win without an opponent mistake.` :
    opening.winner === -1 ? `From the deal, ${player} could guarantee a draw. Winning required an opponent mistake.` :
    `From the deal, ${player} could not avoid defeat against perfect play.`;
  return `<section class="hindsight"><h4>Perfect Hindsight</h4>
    <p>Both sides know the deck order. This doesn’t affect move grades.</p>
    <div class="proof-strip" role="group" aria-label="Perfect play after each turn">${turns.map(({i},k) => {
      const result = positions[i+1];
      const title = `Turn ${k+1}: ${result ? outcome(result.winner) : 'Solving'}`;
      return `<button data-turn="${i}" aria-label="${title}" title="${title}" aria-pressed="${k===selected}" data-result="${result?.winner}">${result ? ['D','1','2'][result.winner+1] : '·'}</button>`;
    }).join('')}</div>
    <div class="probability-legend"><span>1 · ${names[0]}</span><span>D · Draw</span><span>2 · ${names[1]}</span></div>
    ${to ? `<p><b>Turn ${selected+1}:</b> ${from ? `${outcome(from.winner)} → ` : ''}${outcome(to.winner)}</p>` : ''}
    ${here.map(changeText).join('')}
    ${error ? '<p>Analysis interrupted.</p><button data-retry-proof>Retry</button>' : !scores ? `<p role="status">${remaining ? `Solving backwards · ${remaining} decisions left` : 'Calculating the perfect-play score…'}</p>` : ''}
    ${opening ? `<p>${openingText}</p>` : ''}
    ${scores ? `<p>One perfect-play score: <b>${names[0]} ${scores[0]} – ${scores[1]} ${names[1]}</b>. Other scores can give the same outcome.</p>` : ''}
    ${lastWin !== undefined ? `<button class="link-row" data-index="${lastWin}">Last chance to force a win · Move ${lastWin+1} ›</button>` : opening ? `<p>No decision gave ${player} a forced win.</p>` : ''}
    ${lost !== undefined ? `<button class="link-row" data-index="${lost}">Loss became unavoidable against perfect play · Move ${lost+1} ›</button>` : ''}
    ${changes.length ? `<details><summary>Turning points (${changes.length})</summary>${changes.map(changeText).join('')}</details>` : ''}
  </section>`;
}

function winChart(match, index) {
  const turns = turnOdds(match);
  const selected = turns.findIndex(t => t.i >= index);
  let biggest = 0, magnitude = 0;
  for (let k = 1; k < turns.length && turns[k].labels; k++) {
    const change = turns[k].labels[0] - turns[k-1].labels[0];
    if (Math.abs(change) > Math.abs(magnitude)) { biggest = k; magnitude = change; }
  }
  const turn = turns[selected];
  const labels = [match.names[0], 'Draw', match.names[1]];
  const description = t => t.labels ? labels.map((name,j) => `${name} ${t.labels[j]}%`).join(', ') : 'Analysing';
  return `<h4>Chance of winning by turn</h4>
    <div class="probability-legend">${labels.map((name,j) => `<span>${name} <b>${turn.labels ? `${turn.labels[j]}%` : '…'}</b></span>`).join('')}</div>
    <div class="probability-plot">
      <div class="strength-scale" aria-hidden="true"><span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span></div>
      <div class="probability-bars" role="group" aria-label="Estimated odds by turn">
        ${turns.map((t,k) => `<button data-turn="${t.i}" aria-pressed="${k === selected}" aria-label="Turn ${k+1}: ${description(t)}" title="${description(t)}">
          ${t.shares ? t.shares.map(n => `<i style="height:${n * 100}%"></i>`).join('') : '<i class="pending"></i>'}
          <span>${k+1}</span></button>`).join('')}
      </div>
    </div>
    <div class="move-picker">
      <button data-turn="${turns[selected-1]?.i}" aria-label="Previous turn" ${selected ? '' : 'disabled'}>‹</button>
      <span>Turn ${selected+1} · ${match.names[turn.seat]} · ${describeMove(match.plays[turn.i])}</span>
      <button data-turn="${turns[selected+1]?.i}" aria-label="Next turn" ${selected === turns.length-1 ? 'disabled' : ''}>›</button>
    </div>
    ${swingReport(match, turns, selected)}
    <button class="inspect-turn" data-index="${turn.i}">Review move ${turn.i+1}</button>
    ${biggest && biggest !== selected ? `<button class="link-row" data-turn="${turns[biggest].i}">Biggest swing · Turn ${biggest+1} · ${magnitude > 0 ? '+' : ''}${magnitude} percentage points ›</button>` : ''}
    <details><summary>How to read the chart</summary>
      <p>Each column adds up to 100%. ${match.names[0] === 'You' ? 'Your chance of winning is' : 'Player 1’s chance of winning is'} at the bottom. A draw is in the middle. ${match.names[1] === 'CPU' ? 'The CPU’s' : 'Player 2’s'} chance is at the top.</p>
      <p>The review estimates the outcome before seeing the next draw. Striped columns are still being analysed. Rounded percentages can hide small chances.</p></details>
    ${hindsightReport(match, turns, selected)}`;
}

function gradeBar(button, i, name, grade) {
  const strength = grade ? qualityText(grade) : null;
  const description = grade ? `${grade.rating}, ${strength} quality` : 'Analysing';
  button.title = `Move ${i + 1} · ${name} — ${description}`;
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-busy', String(!grade));
  if (grade) button.style.setProperty('--quality', `${grade.quality}%`);
}

const percent = n => `${Math.round(Math.min(1, Math.max(0, n)) * 100)}%`;
const qualityText = grade => grade.quality < 100 && grade.quality >= 99.5 ? '>99%' : percent(grade.quality / 100);
const cardText = card => rankOf(card) ? describeMove({ card, rank: rankOf(card) }) : 'Joker';

function positionSummary(view, names, face, move) {
  const hands = view.hands.map((hand, seat) => {
    const legal = moves({ ...view, turn: seat });
    const playable = new Set(legal.filter(m => m.card).map(m => m.card));
    const steals = [...playable].filter(c => rankOf(c) && view.board[rankOf(c)-1]);
    const cards = hand.map(card => {
      const red = Math.floor((card - 1) / SIZE) % 2;
      const chosen = move && seat === view.turn && (move.redraw || move.card === card || move.trade === card);
      return `<span class="card ${red ? 'red' : ''} ${chosen ? 'chosen' : ''}" role="img" aria-label="${cardText(card)}">${face(card)}</span>`;
    }).join('');
    return `<div><b>${names[seat]} · ${view.scores[seat]}</b><div class="cards">${cards}</div>
      ${view.trades[seat]} ${view.trades[seat] === 1 ? 'trade' : 'trades'} · ${view.turn === null ? 'Finished' : `${playable.size} playable`}
      ${view.turn !== null && steals.length ? `<div>Steal: ${steals.map(cardText).join(', ')}</div>` : ''}</div>`;
  });
  return `<div class="review-cards">${hands.join('')}</div>
    <div class="stock-info">${view.remaining} cards left${view.fresh.length ? ` · Fresh: ${view.fresh.map(cardText).join(', ')} (can’t trade yet)` : ''}</div>`;
}

function forecast(grade, actor) {
  if (!grade) return '<p>Estimating chances from the cards on show…</p>';
  const { win, draw, forced, exact, bound, worst } = grade;
  const winText = !forced && !exact && win >= .995 ? '&gt;99%' : percent(win);
  return `<section class="odds">
    <div><b>${actor} · ${forced ? 'Forced win' : exact ? 'Exact odds' : 'Estimated odds'}</b><span>${grade.level === 'quick' ? 'First pass' : 'Deep review'}</span></div>
    <div class="outcomes"><i style="width:${win*100}%"></i><i style="width:${draw*100}%"></i></div>
    <div><span>Win ${winText}</span><span>Draw ${percent(draw)}</span><span>Loss ${percent(1-win-draw)}</span></div>
    ${forced ? `<p>${actor === 'CPU' ? 'The CPU' : actor} can win by at least ${bound} ${bound === 1 ? 'point' : 'points'} against every reply.</p>` :
      `<details><summary>How certain is this?</summary><p>${exact ? 'Worst final margin' : 'Worst margin explored'}: ${signed(worst)}. ${exact ? 'Every relevant reply and draw was checked.' : 'These estimates come from possible draws and replies. The real deck order was hidden.'}</p></details>`}
  </section>`;
}

function tradeChance({ probability, budget, count, targets, goal }, player) {
  const owner = player === 'CPU' ? 'the CPU’s' : player === 'You' ? 'your' : `${player}’s`;
  const cost = `${budget} ${budget === 1 ? 'trade' : 'trades'}`;
  return `<div class="trade-chance">
    <p>With ${cost}, ${owner} chance of drawing a card to ${goal} is <strong>${+(probability * 100).toFixed(1)}%</strong>.</p>
    <details><summary>Why? <span class="chance-goal">${goal}</span></summary><p>Cards that work: ${targets}. That’s ${count}.</p>
      <p>This assumes ${cost} unless a useful card appears first. Each draw removes a card from the pile.</p></details>
  </div>`;
}

const rankList = new Intl.ListFormat('en', { type: 'disjunction' });
function tradeAdvice(view, trade, alternative) {
  const { targets, steals, hits, size, retained, base, freeDraw, gaps, fallback } = tradePlan(view, trade, alternative);
  const odds = count => `${+(100 * count / size).toFixed(1)}%`;
  const list = rankList.format(targets.map(t => label(t.rank)));
  const left = view.trades[view.turn] - 1;
  const same = fallback && fallback.rank === base.rank && fallback.card === base.card;
  const slot = view.board[rankOf(trade.trade)-1];
  return `<section class="advice" data-seat="${view.turn}"><h5>${describeMove(trade)} · Preparation</h5>
    <p>${slot && rankOf(slot) ? `${cardText(trade.trade)} is blocked. ` : ''}For 1 point, see a card before choosing a play. ${left ? `${left} ${left === 1 ? 'trade remains' : 'trades remain'}.` : 'This uses the last trade.'}</p>
    ${hits ? `<p>${odds(hits)} chance to draw ${list} (${hits} of ${size}). ${gaps.length ? `These cards can contest the new 7-point slots after ${describeMove(base)}.` : 'These cards add a scoring option.'}</p>` : ''}
    ${freeDraw ? `<p>${describeMove(base)} gives the same first draw for free, but only after the play is fixed. ${retained ? 'Trading first keeps that play available.' : ''}</p>` : ''}
    ${fallback?.redraw ? '<p>If the replacement is blocked, the hand has no playable cards. A free redraw passes the turn.</p>' :
      fallback ? `<p>With a blocked draw, ${same ? 'the same play still looks good' : 'one possible fallback is'}: ${describeMove(fallback)}.</p>` : ''}
    ${targets.length || steals.length ? `<details><summary>What would change the plan?</summary>
      ${targets.map(t => `<p><b>${label(t.rank)} · ${odds(t.count)}</b> — ${t.contest ? `Play it first for ${t.points} points to deny the matching reply.` : t.follow ? `Keep it for 7 points if the slot stays open after ${describeMove(base)}.` : !t.rank ? 'Fill any open slot or save it for the next turn.' : `Play it now for ${t.points} points.`}</p>`).join('')}
      ${steals.map(t => `<p><b>${label(t.rank)} · ${odds(t.count)}</b> — A separate option: steal the Joker for 0 points.</p>`).join('')}
    </details>` : ''}</section>`;
}

function comparisonLines(view, grade, names) {
  const rows = grade.alternatives.map(o => {
    const move = o.id === grade.id ? grade.move : o.move;
    const line = examplePlan(view, move);
    const scores = view.scores.slice();
    const steps = line.map(step => {
      scores[step.seat] += step.points;
      return `${names[step.seat]}: ${describeMove(step.move)} (${step.points > 0 ? '+' : ''}${step.points})`;
    });
    return `<p>${steps.join(' → ')}. <b>${scores.join('–')}</b></p>`;
  });
  return `<details><summary>Compare strategies and replies</summary>
    <p>Examples using only visible cards. After a trade, assume the replacement adds no new play. Actual draws and replies can change the result.</p>
    ${rows.join('')}</details>`;
}

function assessment(grade, plan, names, view) {
  const seat = view.turn;
  const actor = names[seat], rival = names[1-seat];
  const tags = plan.patterns.filter(text => !['Forced win', 'Equal exchange', 'Preparation'].includes(text)).map(text => `<span>${text}</span>`).join('');
  const opportunity = actor === 'You' ? 'Your opportunity' : `${actor}’s opportunity`;
  const risk = rival === 'You' ? 'How you can respond' : `What ${rival === 'CPU' ? 'the CPU' : rival} can do`;
  const uncertain = grade?.confidence === 'Uncertain';
  const trade = grade?.best.trade ? grade.best : grade?.move.trade ? grade.move : grade?.alternatives.find(o => o.move.trade)?.move;
  const placement = grade?.move.trade ? grade.alternatives.find(o => o.move.card)?.move : grade?.move;
  const exchange = plan.exchange;
  const threats = plan.threats.map(text => `<p>${text}</p>`);
  const preparation = trade && tradeAdvice(view, trade, placement);
  if (exchange) {
    const { move, points, scores, equal, gap } = exchange;
    const margin = `${Math.abs(gap)} ${Math.abs(gap) === 1 ? 'point' : 'points'}`;
    const result = !gap ? 'The score is tied' : `${actor === 'CPU' ? 'The CPU' : actor} ${actor === 'You' ? 'are' : 'is'} ${margin} ${gap > 0 ? 'ahead' : 'behind'}`;
    threats.unshift(`<p>${rival === 'CPU' ? 'The CPU' : rival} can answer with ${describeMove(move)} for ${points} points. ${result} (${scores.join('–')}).${equal ? ' The gap hasn’t changed.' : ''}</p>`);
  }
  for (const chance of plan.chances) threats.push(tradeChance(chance, rival));
  return `<div class="grade">${grade ? `<b>${grade.rating}</b> ${qualityText(grade)} quality · Confidence: ${grade.confidence}` : 'First look'} · Difficulty: ${plan.difficulty}</div>
    ${tags ? `<div class="patterns">${tags}</div>` : ''}
    ${uncertain && !grade.cost && grade.alternatives.length > 1 ? '<p>This play ranked first, but the simulations don’t show a clear advantage.</p>' : ''}
    ${exchange ? `<section class="advice" data-seat="${1-seat}"><h5>${exchange.equal ? 'Equal exchange' : 'Counterplay'}</h5>${threats.shift()}</section>` : ''}
    ${grade?.cost ? `<section class="advice" data-seat="${seat}"><h5>${uncertain ? 'Consider' : 'Better choice'} · ${describeMove(grade.best)}</h5>
      <p>${grade.best.trade ? `After the fee, estimated match value changes from ${percent(grade.win + grade.draw/2)} to ${percent(grade.bestWin + grade.alternatives[0].draw/2)}.` : grade.reason}</p>
      ${uncertain ? '<p>The estimates are close or vary between simulations. This is not a clear mistake.</p>' : ''}</section>` : ''}
    ${trade && (grade.best.trade || grade.move.trade) ? preparation : ''}
    ${plan.reasons.length ? `<section class="advice" data-seat="${seat}"><h5>${plan.patterns.includes('Setup') ? opportunity : 'What this play does'}</h5>
      ${plan.reasons.map(text => `<p>${text}</p>`).join('')}</section>` : ''}
    ${!exchange && threats.length ? `<section class="advice" data-seat="${1-seat}"><h5>${risk}</h5>${threats.shift()}</section>` : ''}
    ${threats.length ? `<details><summary>Other threats</summary>${threats.join('')}</details>` : ''}
    ${trade && !grade.best.trade && !grade.move.trade ? `<details><summary>What about trading first?</summary>${preparation}</details>` : ''}
    ${grade ? comparisonLines(view, grade, names) : ''}
    ${forecast(grade, actor)}
    ${grade ? `<details><summary>Compare the options</summary>
      <table><thead><tr><th>Action</th><th>Win</th><th>Draw</th><th>Margin</th></tr></thead><tbody>
      ${grade.alternatives.map(o => `<tr><td>${describeMove(o.id === grade.id ? grade.move : o.move)}</td><td>${o.forced ? 'Proven' : !o.exact && o.win >= .995 ? '&gt;99%' : percent(o.win)}</td><td>${percent(o.draw)}</td><td>${signed(o.value)}</td></tr>`).join('')}
      </tbody></table><p>Cards that do the same thing share a row. Margin shows how far ${actor === 'You' ? 'you' : actor === 'CPU' ? 'the CPU' : actor} would finish ahead or behind on average.</p></details>
    <details><summary>How this was judged</summary>
      <p>Match value is the chance of winning plus half the chance of drawing. Estimated difference: ${grade.cost.toFixed(1)} percentage points. Quality starts at 100% and falls by that amount.</p>
      <p>Proven means the result is guaranteed or fully calculated. High requires a lead of at least 5 percentage points over sampled rivals and agreement in at least 7 of 8 independent batches. Otherwise the recommendation is uncertain.</p>
      <p>Best gives up nothing. Brilliant also gives up points immediately for a clear advantage later. Good loses under 5 percentage points, Inaccuracy 5–12, Mistake 12–25, Blunder 25 or more.</p>
      <p>The review tries possible draws, not the real deck order. Close estimates can change. Only a mathematical guarantee earns a forced win. Safer outcomes and then final margin break ties.</p>
    </details>` : ''}`;
}

function deckVariant(state, randomize) {
  if (!randomize) return state;
  const reserve = state.reserve.slice();
  for (let i = reserve.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [reserve[i], reserve[j]] = [reserve[j], reserve[i]];
  }
  return { ...state, reserve };
}

export function setupReview({ board, face, practice, close, readStory }) {
  const dialog = $('review');
  const page = $('review-page');
  let match, index, tab, scope, comparison, historyOnly;
  let filter = 'all', historyPage = 0;
  let line;
  let overview, reviewSeat;
  let proofWorker;
  function startProof() {
    const proof = match.hindsight = { positions: [], remaining: match.plays.length };
    const refresh = () => {
      if (dialog.open && tab === 'odds') render(false);
    };
    const interrupted = () => {
      proofWorker?.terminate();
      proofWorker = null;
      proof.error = true;
      refresh();
    };
    try {
      const worker = proofWorker = new Worker(new URL('./hindsight-worker.mjs', import.meta.url), { type: 'module' });
      worker.onerror = () => { if (worker === proofWorker) interrupted(); };
      worker.onmessage = ({data}) => {
        if (worker !== proofWorker) return;
        if (data.scores) {
          proof.scores = data.scores;
          worker.terminate();
          proofWorker = null;
        } else {
          proof.positions[data.index] = data;
          proof.remaining = data.index;
        }
        refresh();
      };
      worker.postMessage({ initial: match.states[0], plays: match.plays });
    } catch { interrupted(); }
  }

  function highlights() {
    const misses = biggestMisses(match, reviewSeat);
    const both = local(match.entry.mode);
    const ready = match.refined === match.plays.length;
    const checking = match.results.length < match.plays.length;
    page.innerHTML = `<section class="highlights">
      <h4>${both ? 'Biggest misses' : 'Your biggest misses'}</h4>
      ${both ? `<div class="switches">${match.names.map((name, i) => `<button data-player="${i}" aria-pressed="${reviewSeat === i}">${name}</button>`).join('')}</div>` : ''}
      <p>${checking ? 'Checking each move…' : !ready ? 'Early findings. The order may change as the review finishes.' :
        misses.length ? 'Most costly first. Choose a move to see the position.' : 'No clear major misses. Close calls are marked in the move review.'}</p>
      ${misses.map(({i,text}) => `<article><button class="plain" data-index="${i}">Move ${i+1} ›</button><p>${text}</p></article>`).join('')}
      <button data-all>Review all moves</button>
    </section>`;
  }

  function explore(view, move, variant = 0) {
    line = { move, variant, step: 0, steps: continuation(view, move, variant) };
  }

  function linePage(view, names) {
    const { step, steps, variant } = line;
    const { state, move, drawn } = steps[step];
    const seat = step ? steps[step-1].state.turn : view.turn;
    page.innerHTML = `<h4>Example continuation · ${step+1} / ${steps.length}</h4>
      <p>Possible draws, not the recorded deck. This is one example, not a prediction.</p>
      <div class="move-picker"><button data-step="-1" aria-label="Previous step" ${step ? '' : 'disabled'}>‹</button>
        <span>${names[seat]} · ${describeMove(move)}</span>
        <button data-step="1" aria-label="Next step" ${step+1 === steps.length ? 'disabled' : ''}>›</button></div>
      <div id="review-board"></div>${positionSummary(state, names, face)}
      <p>${drawn.length ? `Drew ${drawn.map(cardText).join(', ')}. ` : ''}${state.turn === null ? 'Board full.' : `Next: ${names[state.turn]}.`}</p>
      <div class="switches"><button data-line="back">Back to move</button>
        ${steps.some(s => s.drawn.length) ? '<button data-line="another">Other draws</button>' : ''}</div>
      <h4>Example ${variant+1}</h4>
      ${steps.map((s,i) => `<button class="link-row" data-step="${i-step}" aria-current="${step===i}">${i+1}. ${names[i ? steps[i-1].state.turn : view.turn]} · ${describeMove(s.move)} <b>${s.state.scores.join('–')}</b></button>`).join('')}`;
    board(state, $('review-board'));
    if (move.rank) $('review-board').children[move.rank - 1].classList.add('played');
  }

  function movePage() {
    const { states, plays, names, results } = match;
    const before = states[index];
    const actual = plays[index];
    const grade = results[index];
    const outcomeOnly = grade?.outcomeOnly;
    if (outcomeOnly && comparison === 2) comparison = 1;
    const move = comparison === 2 ? grade.best : actual;
    const view = visibleState(before);
    if (line) return linePage(view, names);
    const projected = comparison ? play(view, move) : view;
    const actor = before.turn;
    const action = preview(view, move);
    const advice = outcomeOnly ? `<p>${grade.reason}</p>${forecast(grade, names[actor])}`
      : assessment(grade, strategy(view, actual, grade ?? null, names), names, view);
    page.innerHTML = `<div class="strength-key">Move quality${names.map((name, seat) => `<b data-seat="${seat}">${name}</b>`).join('')}</div>
      <div class="strength-chart">
        <div class="strength-scale" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
        <div id="move-bars" role="group" aria-label="Move quality, first to last">${plays.map((_,i) =>
          `<button data-index="${i}" data-seat="${states[i].turn}" aria-current="${i === index}"></button>`).join('')}</div>
      </div>
      <div class="move-picker"><button data-index="${index-1}" aria-label="Previous decision" ${index ? '' : 'disabled'}>‹</button>
      <span>Move ${index+1} / ${plays.length} · ${names[actor]}${grade && !outcomeOnly ? ` — ${grade.rating}` : ''}</span>
      <button data-index="${index+1}" aria-label="Next decision" ${index === plays.length-1 ? 'disabled' : ''}>›</button></div>
      <div id="review-board"></div>
      <div class="switches">${options.map((text,i) => i === 2 && outcomeOnly ? '' : `<button data-compare="${i}" aria-pressed="${comparison===i}" ${!grade && i===2 ? 'disabled' : ''}>${i === 2 && grade?.confidence === 'Uncertain' ? 'Top estimate' : text}</button>`).join('')}</div>
      <p class="projection">${comparison ? `${describeMove(move)} · ${action.points > 0 ? '+' : ''}${action.points} ${Math.abs(action.points) === 1 ? 'point' : 'points'} → ${projected.scores[actor]} total` : 'Before the move'}</p>
      <div class="position-title">Hands before the move</div>${positionSummary(view, names, face, comparison && move)}
      <h4>${names[actor] === 'CPU' ? 'The CPU' : names[actor]} ${actual.trade ? `traded ${cardText(actual.trade)}` : actual.redraw ? 'drew a new hand' : `played ${describeMove(actual)}`}</h4>
      ${advice}
      <div class="switches"><button data-line="open">Explore continuation · ${describeMove(move)}</button></div>
      ${!outcomeOnly && grade?.cost > 0 ? `<button class="link-row" data-line="best">Explore alternative · ${describeMove(grade.best)}</button>` : ''}
      <button data-highlights>Biggest misses</button>
      <h4>Play from here</h4><p>Try this turn against Very Hard. Practice won’t change your results or history.</p>
      <div class="switches"><button data-practice="same">Original deck</button><button data-practice="new">Reshuffled deck</button></div>`;
    const bars = $('move-bars').children;
    plays.forEach((_, i) => gradeBar(bars[i], i, names[states[i].turn], results[i]));
    board(projected, $('review-board'));
    if (comparison && move.rank) $('review-board').children[move.rank - 1].classList.add('played');
  }

  function status() {
    const pending = !historyOnly && match && match.refined !== match.plays.length;
    const footer = $('review-status');
    if (failed) {
      footer.innerHTML = 'Analysis interrupted. <button id="retry-analysis">Retry</button>';
    } else if (!pending) {
      footer.replaceChildren();
    } else if (match.results.length < match.plays.length) {
      footer.textContent = `First pass ${match.results.length} / ${match.plays.length}`;
    } else {
      if (!footer.querySelector('progress')) {
        footer.innerHTML = '<span></span><progress aria-label="Deep analysis"></progress>';
      }
      const bar = footer.lastElementChild;
      bar.max = match.plays.length;
      bar.value = match.refined ?? 0;
      footer.firstElementChild.textContent = `Deep review ${bar.value} / ${bar.max}`;
    }
  }

  function render(reset = true) {
    const scroll = reset ? 0 : page.scrollTop;
    const expanded = !reset && new Set([...page.querySelectorAll('details[open] summary')].map(s => s.textContent));
    const barFocused = document.activeElement.parentElement?.id === 'move-bars';
    for (const button of dialog.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed', button.dataset.tab === tab);
    if (tab === 'moves') {
      if (overview) highlights();
      else movePage();
    }
    else if (tab === 'chart') page.innerHTML = advantage(match);
    else if (tab === 'odds') {
      if (!match.hindsight) startProof();
      page.innerHTML = winChart(match, index);
    }
    else if (tab === 'history') page.innerHTML = scope ?
      `<button class="link-row" data-list>‹ Match list</button>${historyReport(scope)}` : matchList(filter, historyPage);
    else {
      match.stats ??= summarize(match.states, match.plays);
      page.innerHTML = matchReport(match, tab === 'luck');
    }
    if (expanded?.size) {
      for (const summary of page.querySelectorAll('details summary')) {
        if (expanded.has(summary.textContent)) summary.parentElement.open = true;
      }
    }
    if (tab !== 'history' || scope) annotate(page);
    status();
    page.scrollTop = scroll;
    if (barFocused && tab === 'moves') $('move-bars').children[index].focus({ preventScroll: true });
  }

  function open(onlyHistory = false) {
    historyOnly = onlyHistory;
    $('review-title').textContent = onlyHistory ? 'Match history' : 'Match review';
    $('review-tabs').hidden = onlyHistory;
    if (onlyHistory) tab = 'history';
    else if (overview === undefined) { overview = true; reviewSeat = 0; }
    dialog.showModal();
    render();
  }

  function select(i) {
    overview = false;
    line = null;
    index = i;
    comparison = 1;
    tab = 'moves';
    render();
  }

  updates.addEventListener('change', ({ detail }) => {
    if (!dialog.open) return;
    if (tab === 'moves') {
      if (!line && detail?.match === match) {
        if (overview) return render(false);
        const { i } = detail;
        if (i === index) return render(false);
        gradeBar($('move-bars').children[i], i, match.names[match.states[i].turn], match.results[i]);
      }
      status();
    } else if (tab === 'luck' || (tab === 'history' && !scope && detail)) status();
    else render(false);
  });
  dialog.onclose = close;
  function resetList() {
    scope = null;
    filter = 'all';
    historyPage = 0;
  }
  $('show-history').onclick = () => { resetList(); open(true); };
  $('review-close').onclick = () => dialog.close();
  page.onkeydown = event => {
    if (event.target.parentElement?.id !== 'move-bars') return;
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = Number(event.target.dataset.index) + step;
    if (next >= 0 && next < match.plays.length) select(next);
  };
  dialog.addEventListener('click', event => {
    const graph = event.target.closest('#advantage');
    if (graph) {
      const x = new DOMPoint(event.clientX, event.clientY).matrixTransform(graph.getScreenCTM().inverse()).x;
      select(Math.min(match.plays.length - 1, Math.max(0, Math.round((x - 10) / 300 * match.plays.length) - 1)));
      return;
    }
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.tab === 'history') resetList();
    if (data.list !== undefined) { scope = null; render(); }
    if (data.filter) { filter = data.filter; historyPage = 0; render(); }
    if (data.page !== undefined) { historyPage = Number(data.page); render(); }
    if (data.game !== undefined) {
      historyRecord(Number(data.game)).then(game => {
        if (!dialog.open || tab !== 'history') return;
        if (!game) throw new Error('Missing game');
        readStory(game, local(game.mode) ? ['Player 1','Player 2'] : ['You','CPU']);
      }).catch(() => {
        button.textContent = 'Could not open this story. Tap to retry.';
      });
    }
    if (data.tab) { line = null; tab = data.tab; overview = false; render(); }
    if (data.retryProof !== undefined) { startProof(); render(false); }
    if (data.turn !== undefined) {
      index = Number(data.turn);
      comparison = 1;
      render(false);
      const chart = button.closest('.proof-strip') ? '.proof-strip' : '.probability-bars';
      page.querySelector(`${chart} [aria-pressed=true]`).focus({ preventScroll: true });
    }
    if (data.player !== undefined) { reviewSeat = Number(data.player); render(); }
    if (data.all !== undefined) select(index);
    if (data.highlights !== undefined) { overview = true; render(); }
    if (data.line) {
      if (data.line === 'back') line = null;
      else {
        const best = data.line === 'best' || comparison === 2;
        const move = best ? match.results[index].best : match.plays[index];
        const another = data.line === 'another';
        explore(visibleState(match.states[index]), another ? line.move : move, another ? line.variant + 1 : 0);
      }
      render();
    }
    if (data.step !== undefined) { line.step += Number(data.step); render(); }
    if (data.index !== undefined) select(Number(data.index));
    if (data.compare !== undefined) { comparison = Number(data.compare); render(false); }
    if (data.scope) { scope = data.scope; render(); }
    if (button.id === 'retry-analysis') { run(); status(); }
    if (data.practice) {
      dialog.close();
      practice(deckVariant(match.states[index], data.practice === 'new'));
    }
  });
  return {
    complete(record) {
      proofWorker?.terminate();
      proofWorker = null;
      match = completed(record);
      overview = undefined;
      line = null;
      match.names = local(record.mode) ? ['Player 1', 'Player 2'] : ['You', 'CPU'];
      resetList();
      tab = 'moves';
      comparison = 1;
      index = 0;
    },
    open
  };
}
