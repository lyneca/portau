const key = 'portau.feedback.v1';
let enabled = false;
let audio, card, bell;
try { enabled = localStorage.getItem(key) === 'on'; }
catch { /* Storage is optional. */ }

export function feedbackEnabled() {
  return enabled;
}

export function setFeedback(value) {
  enabled = Boolean(value);
  try { localStorage.setItem(key, enabled ? 'on' : 'off'); }
  catch { /* Keep the choice for this session. */ }
  if (enabled) enableFeedback();
  else if (audio) {
    audio.close().catch(() => {});
    audio = null;
  }
}

export function enableFeedback() {
  if (!enabled || audio?.state === 'running') return;
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Context) return;
  try {
    audio ??= new Context();
    audio.resume().catch(() => {});
  } catch { /* Audio may be blocked even on a gesture. */ }
}

function sample(duration, wave) {
  const buffer = audio.createBuffer(1, 24000 * duration, 24000);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = wave(i / 24000);
  return buffer;
}

function paper() {
  // A brushed edge, then a short, low tap as the card lands on felt.
  let rustle = 0;
  return sample(.14, t => {
    rustle += .55 * (Math.random() * 2 - 1 - rustle);
    const hit = Math.max(0, t - .035);
    return .09 * rustle * Math.min(1, t * 60) * Math.exp(-28 * t)
      + .1 * Math.sin(2 * Math.PI * 190 * hit) * Math.exp(-65 * hit);
  });
}

function sound(buffer, when, rate) {
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  source.connect(audio.destination);
  source.start(when);
}

const counts = { deal: 8, redraw: 4, trade: 2, swap: 2, steal: 2, place: 1 };

export function feedback(action, over) {
  const count = counts[action];
  if (!enabled || (!count && !over) || globalThis.document?.hidden) return;
  try { globalThis.navigator?.vibrate?.(over ? [14, 65, 18] : 10); }
  catch { /* Haptics may be restricted independently of audio. */ }
  if (audio?.state !== 'running') return;

  const now = audio.currentTime;
  const spacing = action === 'trade' ? .14 : .055;
  for (let i = 0; i < count; i++) {
    sound(card ??= paper(), now + i * spacing, .92 + Math.random() * .16);
  }
  if (over) {
    bell ??= sample(.32, t => .055 * Math.sin(2 * Math.PI * 523 * t) * Math.exp(-19 * t));
    sound(bell, now + .12, 1);
    sound(bell, now + .23, 1.5);
  }
}
