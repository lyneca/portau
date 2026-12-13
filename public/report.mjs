import { history, stored } from './history.mjs';

export const signed = n => `${n >= .05 ? '+' : ''}${Math.abs(n) < .05 ? '0' : n.toFixed(1)}`;
export const local = mode => mode === 'tabletop' || mode === 'local';
const percent = (n, total) => total ? `${Math.round(100 * n / total)}%` : '—';
const modes = { easy: 'Easy', normal: 'Normal', hard: 'Hard', 'very-hard': 'Very Hard', extreme: 'Extreme' };

// A trade keeps the turn. Use the final decision's odds before any refill
// becomes known, always from the first seat's perspective.
export function turnOdds({ plays, states, results }) {
  const turns = [];
  plays.forEach((move, i) => {
    if (move.trade) return;
    const seat = states[i].turn;
    const grade = results[i];
    const turn = { i, seat };
    if (grade) {
      const win = Math.max(0, Math.min(1, grade.win));
      const draw = Math.max(0, Math.min(1 - win, grade.draw));
      const loss = 1 - win - draw;
      turn.shares = seat === 0 ? [win, draw, loss] : [loss, draw, win];
      // Assign spare percentage points to the largest fractions so the
      // three displayed labels always add up to exactly 100.
      const raw = turn.shares.map(n => n * 100);
      const labels = turn.labels = raw.map(Math.floor);
      const order = [0,1,2].sort((a,b) => (raw[b]-labels[b]) - (raw[a]-labels[a]));
      const spare = 100 - labels[0] - labels[1] - labels[2];
      for (let j = 0; j < spare; j++) labels[order[j]]++;
    }
    turns.push(turn);
  });
  return turns;
}

function table(headers, rows) {
  return `<table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([title, ...cells]) => `<tr><th scope="row">${title}</th>${cells.map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

export function matchReport(match, luck) {
  const { names, stats, results, states } = match;
  if (luck) {
    const rows = [
      ['Opening potential', s => s.opening.toFixed(1)],
      ['Typical opening', s => s.openingAverage.toFixed(1)],
      ['Opening edge', s => signed(s.opening - s.openingAverage)],
      ['Cards drawn', s => s.draws], ['Draw luck', s => signed(s.drawLuck)],
      ['Trade draws', s => s.tradeDraws], ['Trade luck', s => signed(s.tradeLuck)],
      ['Jokers dealt or drawn', s => s.jokersReceived]
    ];
    const edge = stats.map(s => s.opening - s.openingAverage);
    const later = stats.map(s => s.drawLuck + s.tradeLuck);
    function lead(values, text, tie) {
      const difference = values[0] - values[1];
      if (Math.abs(difference) < .05) return tie;
      const name = names[difference > 0 ? 0 : 1];
      return `${name === 'CPU' ? 'The CPU' : name} ${text}`;
    }
    return `<h4>${lead(edge, 'started with the stronger hand', 'Both hands started evenly')}</h4>
      <p>${lead(later, 'had better luck with later draws.', 'Later draws were about equally lucky.')} Lucky draws don’t improve a move’s grade.</p>
      ${table(['Potential', ...names], rows.map(([title, value]) => [title, ...stats.map(value)]))}
      <details><summary>How do you measure luck?</summary>
      <p>Potential is what a hand could score if the board stayed the same. Each open rank counts once. Jokers take the most valuable remaining slots.</p>
      <p>Opening edge compares the starting hand with a typical hand on the same board. Draw luck compares each new card with an average draw from the same pile.</p>
      <p>We add draw luck and trade luck to compare players. Skipped turns count as draws. Stolen Jokers and trade fees don’t count.</p></details>`;
  }
  const rows = [['Final score','score'],['Seven-point plays','sevens'],['Four-point plays','fours'],['Two-point plays','twos'],['Trades','trades'],['Jokers played','jokersPlayed'],['Jokers stolen','steals'],['Turns skipped','skips']];
  const quality = names.map((_, seat) => {
    const decisions = results.filter((r, i) => states[i].turn === seat);
    return decisions.length ? `${Math.round(decisions.reduce((sum, r) => sum + r.quality, 0) / decisions.length)}%` : '—';
  });
  const patterns = [
    ['Opened a seven', 'opened'], ['Could avoid it', 'avoidable'], ['Denied a seven', 'denied'],
    ['Exposed a Joker', 'exposed'], ['Relied on the draw', 'dependent']
  ].map(([title, key]) => [title, ...names.map((_, seat) =>
    results.filter((r,i) => states[i].turn === seat && r.tactics?.[key]).length)]);
  const notes = results.flatMap((r, i) => {
    const seat = states[i].turn;
    const text = r.mistake ? r.reason : r.notes[0];
    return text ? [`<button class="link-row" data-index="${i}"><b>Move ${i + 1} · ${names[seat]}</b> ${text}</button>`] : [];
  });
  const gap = stats[0].score - stats[1].score;
  const winner = names[gap > 0 ? 0 : 1];
  const result = gap ? `${winner === 'CPU' ? 'The CPU' : winner} won ${stats[gap > 0 ? 0 : 1].score}–${stats[gap > 0 ? 1 : 0].score}` : `A draw at ${stats[0].score} points each`;
  const seven = stats[0].sevens - stats[1].sevens;
  const leader = names[seven > 0 ? 0 : 1];
  return `<h4>${result}</h4><p>${seven ? `${leader === 'CPU' ? 'The CPU' : leader} made ${Math.abs(seven)} more seven-point ${Math.abs(seven) === 1 ? 'play' : 'plays'}.` : 'Both sides made the same number of seven-point plays.'}</p>
    ${table(['', ...names], [...rows.map(([title, key]) => [title, ...stats.map(s => s[key])]), ['Move quality', ...quality]])}
    <h4>Chances created and missed</h4>${table(['Turns', ...names], patterns)}
    <details><summary>What counts as avoidable?</summary><p>Another play would have left no way to score 7 points with the cards already in the other hand. Relying on a draw means no playable card remained in hand after the move.</p></details>
    ${notes.length ? `<details><summary>Review key decisions</summary>${notes.join('')}</details>` : '<p>No patterns flagged so far.</p>'}`;
}

function totals(entries, seat) {
  let points = 0, margin = 0, wins = 0, draws = 0, winMargin = 0;
  let best = 0, bestMargin = -Infinity, moves = 0, quality = 0;
  const mistakes = new Map();
  for (const { scores, analysis, outcomeGrading } of entries) {
    const difference = scores[seat] - scores[1 - seat];
    wins += difference > 0;
    winMargin += Math.max(0, difference);
    draws += difference === 0;
    points += scores[seat];
    margin += difference;
    best = Math.max(best, scores[seat]);
    bestMargin = Math.max(bestMargin, difference);
    const player = analysis?.[seat];
    if (!player || !outcomeGrading) continue;
    moves += player.moves;
    quality += player.quality;
    for (const [kind, n] of Object.entries(player.mistakes)) mistakes.set(kind, (mistakes.get(kind) ?? 0) + n);
  }
  const n = entries.length;
  return {
    wins, draws, best, bestMargin, mistakes, rate: percent(wins, n),
    points: n ? points / n : 0, margin: n ? signed(margin / n) : '—',
    winningMargin: wins ? (winMargin / wins).toFixed(1) : '—',
    quality: moves ? `${Math.round(quality / moves)}%` : '—'
  };
}

const pageSize = 10;
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function matchList(filter, page) {
  const filters = { all: 'All', cpu: 'Vs CPU', local: 'Two players' };
  const matches = [];
  let count = 0, hasReplay = false;
  for (let i = history.length - 1; i >= 0; i--) {
    const entry = history[i];
    const two = local(entry.mode);
    if (filter !== 'all' && two !== (filter === 'local')) continue;
    if (count++ < page * pageSize || matches.length === pageSize) continue;
    const [a,b] = entry.scores;
    const result = a === b ? 'Draw' : two ? `Player ${a > b ? 1 : 2} won` : a > b ? 'You won' : 'CPU won';
    const mode = two ? entry.mode === 'local' ? 'Pass the phone' : 'Tabletop' : modes[entry.mode] ?? 'CPU';
    const date = Number.isFinite(entry.finished) ? timestamp.format(entry.finished) : `Match ${i+1}`;
    const playable = entry.pending || entry.record || entry.gameId;
    if (playable) hasReplay = true;
    const row = `<span><b>${result}</b><small>${date}</small></span>
      <span><strong>${a}–${b}</strong><small>${mode}</small></span>`;
    const style = `class="history-row" data-winner="${a === b ? 'draw' : a > b ? 'first' : 'second'}"`;
    matches.push(playable ? `<button ${style} data-game="${i}">${row}<span aria-hidden="true">›</span></button>` :
      `<div ${style}>${row}</div>`);
  }
  return `<div class="switches">${Object.entries(filters).map(([key,label]) =>
    `<button data-filter="${key}" aria-pressed="${filter === key}">${label}</button>`).join('')}</div>
    ${stored ? '' : '<p>Storage unavailable. New results may not persist.</p>'}
    <h4>${count} ${count === 1 ? 'match' : 'matches'} on this device</h4>
    ${count ? `<p class="history-key">Scores: ${filter === 'cpu' ? 'you – CPU' : filter === 'local' ? 'Player 1 – Player 2' : 'you – CPU or Player 1 – Player 2'}</p>` : '<p>Completed games will appear here.</p>'}
    ${count ? `<p class="history-key">${hasReplay ? 'Select a match marked › to watch the replay.' : 'Only scores were saved for these matches.'}</p>` : ''}
    ${matches.join('')}
    ${count > pageSize ? `<div class="switches history-pages"><button data-page="${page-1}" ${page ? '' : 'disabled'}>‹ Newer</button>
      <span>${page+1} / ${Math.ceil(count/pageSize)}</span><button data-page="${page+1}" ${(page+1)*pageSize >= count ? 'disabled' : ''}>Older ›</button></div>` : ''}
    <button class="link-row" data-scope="${filter === 'local' ? 'first' : 'cpu'}">View statistics ›</button>`;
}

export function historyReport(scope) {
  const seat = scope === 'second' ? 1 : 0;
  const entries = history.filter(entry => local(entry.mode) === (scope !== 'cpu'));
  const heading = `<h4>On this device</h4>${stored ? '' : '<p>Storage unavailable. New results may not persist.</p>'}
    <div class="switches">${[['cpu','Vs CPU'],['first','Player 1'],['second','Player 2']].map(([key, name]) => `<button data-scope="${key}" aria-pressed="${scope === key}">${name}</button>`).join('')}</div>
    <p>${scope === 'cpu' ? 'Your CPU matches' : 'Two-player games by seat, not by identity'}. Practice games don’t count.</p>`;
  if (!entries.length) return heading + '<p>No completed matches in this group yet.</p>';
  const all = totals(entries, seat);
  const records = Object.entries(scope === 'cpu' ? modes : { local: 'Pass the phone', tabletop: 'Tabletop' }).map(([mode, name]) => {
    const games = entries.filter(e => e.mode === mode);
    const { wins, draws, rate } = totals(games, seat);
    return [name, games.length, wins, draws, rate];
  });
  const windows = [10, 25, 50].map(size => {
    const recent = entries.slice(-size);
    const r = totals(recent, seat);
    const prior = entries.slice(-2 * size, -size);
    const delta = prior.length === size ? signed(r.points - totals(prior, seat).points) : '—';
    return [`Last ${size}`, recent.length, r.points.toFixed(1), r.quality, delta];
  });
  const categories = [...all.mistakes].sort((a,b) => b[1] - a[1]).slice(0,5);
  const subject = scope === 'cpu' ? 'You' : `Player ${seat+1}`;
  return heading + `<h4>${subject} won ${all.wins} of ${entries.length} ${entries.length === 1 ? 'match' : 'matches'}</h4>
    <p>Average score: ${all.points.toFixed(1)} points. Move quality: ${all.quality}.</p>
    ${table(['Mode','Games','Wins','Ties','Win %'], records)}
    <details><summary>Scores and personal bests</summary><p>Personal best: ${all.best} points. Best margin: ${signed(all.bestMargin)}. Average margin: ${all.margin}. Average winning margin: ${all.winningMargin}.</p></details>
    <h4>Progress</h4>${table(['Window','Games','Score','Quality','Δ'], windows)}
    <details><summary>How is progress measured?</summary><p>Δ shows how much the average score changed from the previous set of games. Quality and mistakes use completed win-based reviews only.</p></details>
    <h4>Common mistakes</h4>${categories.length ? table(['Pattern','Count'], categories.map(([key,n]) => [key.replaceAll('&','&amp;').replaceAll('<','&lt;'), n])) : '<p>None recorded yet.</p>'}`;
}
