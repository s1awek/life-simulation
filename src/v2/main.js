import { World } from './sim/world.js';
import { Renderer } from './ui/renderer.js';
import { WiringView } from './ui/wiring.js';

const TICKS_PER_SECOND = 60;
const $ = (id) => document.getElementById(id);

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || randomSeed();
let world = new World({ seed });
const canvas = $('meadow');
const renderer = new Renderer(canvas, world);
const wiring = new WiringView($('wiring'));

let speed = 1;
let paused = false;
let selected = null;
let caughtAt = null;
let carry = 0;
let last = performance.now();
let frames = 0;
let fpsClock = last;
let fps = 0;

function randomSeed() {
  return 1 + Math.floor(Math.random() * 99999);
}

// --- Main loop: a fixed number of ticks per real second, whatever the screen refresh rate.
// Speed only changes how many ticks run per frame; the ticks themselves are identical.
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!paused) {
    carry += dt * TICKS_PER_SECOND * speed;
    const n = Math.min(Math.floor(carry), speed * 4);
    carry -= Math.floor(carry);
    world.advance(n);
  }
  if (selected && !selected.alive && caughtAt === null) caughtAt = world.tick;
  renderer.selected = selected;
  renderer.draw();

  frames++;
  if (now - fpsClock >= 500) {
    fps = Math.round((frames * 1000) / (now - fpsClock));
    frames = 0;
    fpsClock = now;
    updateStats();
  }
  if (selected) updateInspect();
  requestAnimationFrame(frame);
}

function clock(ticks) {
  const s = Math.floor(ticks / TICKS_PER_SECOND);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function updateStats() {
  const { prey, predators, waiting } = world.counts();
  const st = world.stats;
  $('seed').textContent = `#${seed}`;
  $('s-prey').textContent = waiting ? `${prey} +${waiting}` : `${prey}`;
  $('s-prey').title = waiting ? `${waiting} caught prey waiting to re-enter` : '';
  $('s-pred').textContent = predators;
  $('s-hunts').textContent = st.chases;
  $('s-caught').textContent = st.caught;
  $('s-success').textContent = st.chases ? `${Math.round((100 * st.caught) / st.chases)}%` : '-';
  $('s-grass').textContent = `${Math.round(world.grass.coverage() * 100)}%`;
  $('s-time').textContent = clock(world.tick);
  $('s-fps').textContent = paused ? 'paused' : `${fps} fps`;
}

// --- Selected animal

function describe(c) {
  if (!c.alive) return 'Caught. It re-enters <em>elsewhere</em> in five seconds.';
  if (c.species === 'prey') {
    if (c.inBush && c.fear > 0.2) {
      return c.speed < c.cfg.cruise ? 'Hiding in a <em>bush</em>' : 'Fleeing through a <em>bush</em>';
    }
    if (c.fear > 0.35) return c.predVis > 0 ? 'Fleeing a <em>predator</em>' : 'Fleeing with the <em>herd</em>';
    if (c.speed < c.cfg.cruise * 0.5 && world.grass.at(c.x, c.y) > 0.12 && c.hunger > c.cfg.fullAt) return 'Grazing';
    if (c.hunger > 0.5) return 'Hungry, looking for <em>grass</em>';
    return 'Wandering';
  }
  if (c.eating > 0) return 'Eating';
  if (c.exhausted) return 'Exhausted, <em>catching breath</em>';
  if (c.chasing) return 'Chasing <em>prey</em>';
  if (c.drive > 0.3) return 'Hungry, <em>on patrol</em>';
  return 'Full, resting';
}

function meters(c) {
  const rows = [['hunger', c.hunger]];
  if (c.species === 'prey') rows.push(['fear', c.fear]);
  else rows.push(['hunt drive', c.drive]);
  rows.push(['stamina', c.stamina]);
  rows.push(['speed', c.speed / c.cfg.sprint, c.speed.toFixed(2)]);
  return rows;
}

function buildMeters(c) {
  const box = $('i-meters');
  box.textContent = '';
  for (const [name] of meters(c)) {
    const row = document.createElement('div');
    row.className = 'meter';
    row.innerHTML = `<span>${name}</span><span class="track"><span class="fill"></span></span><span class="val"></span>`;
    box.appendChild(row);
  }
}

function updateInspect() {
  const c = selected;
  const kind = c.species === 'prey' ? 'Prey' : 'Predator';
  $('i-title').innerHTML = `${kind} <span class="mono">#${c.id}</span>`;
  $('i-state').innerHTML = describe(c);
  const rows = meters(c);
  const els = $('i-meters').children;
  rows.forEach(([, v, label], i) => {
    const el = els[i];
    if (!el) return;
    el.querySelector('.fill').style.width = `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
    el.querySelector('.val').textContent = label ?? Math.round(v * 100);
  });
  if (c.alive) wiring.draw(c);
  if (!c.alive && caughtAt !== null && world.tick - caughtAt > 240) select(null);
}

function select(c) {
  selected = c;
  caughtAt = null;
  $('i-empty').hidden = !!c;
  $('i-body').hidden = !c;
  if (!c) {
    $('i-title').textContent = 'Brain';
    return;
  }
  buildMeters(c);
  updateInspect();
}

canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  const p = renderer.toWorld(e.clientX - rect.left, e.clientY - rect.top);
  // About 20 screen pixels around the click, however small the meadow is drawn
  select(renderer.pick(p.x, p.y, Math.max(22, 20 / renderer.cssScale)));
});

// --- Controls

function setPaused(v) {
  paused = v;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  $('pause').setAttribute('aria-pressed', String(paused));
  updateStats();
}

function setSpeed(v) {
  speed = v;
  for (const b of document.querySelectorAll('[data-speed]')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === v));
  }
}

function setVision(v) {
  renderer.showVision = v;
  $('vision').setAttribute('aria-pressed', String(v));
}

function newMeadow() {
  seed = randomSeed();
  world = new World({ seed });
  renderer.setWorld(world);
  select(null);
  const url = new URL(location.href);
  url.searchParams.set('seed', seed);
  history.replaceState(null, '', url);
  updateStats();
}

$('pause').addEventListener('click', () => setPaused(!paused));
$('vision').addEventListener('click', () => setVision(!renderer.showVision));
$('reset').addEventListener('click', newMeadow);
for (const b of document.querySelectorAll('[data-speed]')) {
  b.addEventListener('click', () => setSpeed(Number(b.dataset.speed)));
}

document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) {
    if (e.key === ' ' || e.key === 'Enter') return; // let the focused button act
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === ' ') {
    e.preventDefault();
    setPaused(!paused);
  } else if (['1', '2', '3', '4'].includes(e.key)) {
    setSpeed([1, 2, 4, 8][Number(e.key) - 1]);
  } else if (e.key === 'v' || e.key === 'V') {
    setVision(!renderer.showVision);
  } else if (e.key === 'n' || e.key === 'N') {
    newMeadow();
  } else if (e.key === 'Escape') {
    select(null);
  }
});

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => renderer.resize(), 80);
});

// Fonts change the wiring diagram's text metrics: redraw once they are in
document.fonts?.ready.then(() => selected && updateInspect());

updateStats();
requestAnimationFrame(frame);

// Handle for manual checks in the browser console
window.meadow = { get world() { return world; }, select, setSpeed, setPaused };
