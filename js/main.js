// Pages, the paper fold, and where the character is on the screen.
const $ = s => document.querySelector(s);
const names = [...document.querySelectorAll('nav a')].map(a => a.hash.slice(1));
const sheets = names.map(n => $('#p-' + n));
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const guy = $('#guy'), say = $('#say'), poke = $('#poke'), fold = $('#fold');
const SIZE = 300, FOOT = 0.9463;                        // FOOT: where the soles sit in the canvas
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = t => t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;

let hero = null;                                       // set once three.js has loaded
let page = Math.max(0, names.indexOf(location.hash.slice(1)));
let turn = null, wanted = page;

// ---------- pages ----------
function show(i) {
  page = i;
  sheets.forEach((s, k) => { s.classList.toggle('on', k === i); s.classList.remove('top'); s.style.clipPath = ''; s.inert = k !== i; });
  fold.style.visibility = 'hidden';
  hint();
}
function mark(i) {
  document.querySelectorAll('nav a').forEach((a, k) => k === i ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#prev').disabled = i === 0; $('#next').disabled = i === names.length - 1;
}
function go(i) {
  i = clamp(i, 0, names.length - 1);
  wanted = i; mark(i);
  if (location.hash.slice(1) !== names[i]) history.replaceState(null, '', '#' + names[i]);
  if (turn || i === page) return;
  if (calm.matches || !hero) return show(i);
  startTurn(i);
}

// "Scroll down" shows only when a page is longer than the screen; at the end it leads back up.
const more = $('#more'), inner = () => sheets[page].querySelector('.in');
function hint() {
  const e = inner(), room = e.scrollHeight - e.clientHeight, end = e.scrollTop > room - 30;
  more.hidden = room < 60;
  more.firstElementChild.textContent = end ? 'Back to top' : 'Scroll down';
  more.lastElementChild.textContent = end ? '↑' : '↓';
}
more.onclick = () => {
  const e = inner(), up = e.scrollTop > e.scrollHeight - e.clientHeight - 30;
  e.scrollTo({ top: up ? 0 : e.scrollTop + e.clientHeight * 0.7, behavior: calm.matches ? 'auto' : 'smooth' });
};
sheets.forEach(p => { const e = p.querySelector('.in'); e.addEventListener('scroll', hint, { passive: true }); e.addEventListener('toggle', hint, true); });
addEventListener('resize', hint); addEventListener('load', hint);

// ---------- the fold ----------
// The sheet folds along a slightly slanted line. Everything right of the line is
// reflected across it, which is what the back of a turning page looks like.
function startTurn(to) {
  const fwd = to > page;
  turn = { to, fwd, t: 0, stage: 'hop', from: place(), dur: clamp(innerWidth / 900, 1.05, 1.7) };
  const under = sheets[fwd ? to : page], top = sheets[fwd ? page : to];
  turn.top = top;
  if (fwd) under.querySelector('.in').scrollTop = 0;
  state.act = null; hush(); more.hidden = true;
  if (!fwd) { top.querySelector('.in').scrollTop = 0; drawFold(0); }
  under.classList.add('on'); top.classList.add('on', 'top');
}
function drawFold(x) {                                 // x: fold position at the bottom edge
  const W = innerWidth, H = innerHeight, slant = Math.sin(Math.PI * clamp(x / W, 0, 1)) * H * 0.2;
  const b = [x, H], a = [x + slant, 0];
  turn.top.style.clipPath = `polygon(0 0, ${a[0]}px 0, ${b[0]}px ${H}px, 0 ${H}px)`;
  const len = Math.hypot(slant, H), n = [-H / len, -slant / len];     // unit normal, pointing left
  const mirror = p => { const d = (p[0] - b[0]) * n[0] + (p[1] - b[1]) * n[1]; return [p[0] - 2 * d * n[0], p[1] - 2 * d * n[1]]; };
  const pts = l => l.map(p => p.map(v => v.toFixed(1)).join()).join(' ');
  const grad = (id, d) => { const g = $(id), m = [(a[0] + b[0]) / 2, H / 2]; g.setAttribute('x1', m[0]); g.setAttribute('y1', m[1]); g.setAttribute('x2', m[0] + n[0] * d); g.setAttribute('y2', m[1] + n[1] * d); };
  $('#back').setAttribute('points', a[0] >= W && b[0] >= W ? '' : pts([b, a, mirror([W, 0]), mirror([W, H])]));
  grad('#g-back', Math.max(60, W - x));
  const s = Math.min(90, W - x);
  $('#cast').setAttribute('points', pts([b, a, [a[0] + s, 0], [b[0] + s, H]]));
  grad('#g-cast', -Math.max(1, s));
  fold.style.visibility = 'visible';
}

// ---------- walking along the bottom ----------
const state = { move: 'walk', dir: 1, act: null, hover: false, bounce: null };
let s = null, pauseUntil = 0, nextStop = 7, resting = false, actStart = 0, clock = 0, scale = 1;
const ground = () => innerHeight - 8;                  // the feet stand in the grass
const place = () => ({ x: s ?? innerWidth * 0.3, y: ground() });
function put(q) {
  guy.style.transform = `translate(${q.x - SIZE / 2}px, ${q.y - SIZE * FOOT}px) scale(${scale})`;
}

// ---------- football ----------
// He keeps the ball up with his head. Near a goal he heads it in, cheers, and a new ball drops.
const ballEl = $('#ball'), BEAT = 0.78;                // seconds between two headers
const ball = { mode: 'drop', x: 0, y: 0, vx: 0, vy: 0, t: 0, phase: 0, roll: 0 };
let frames = [], goals = 0, wantShot = false;
const unit = () => 59 * scale;                         // pixels per unit of the 3D model
const onHead = b => ({ x: s + state.dir * 3 * scale, y: ground() - (3.02 + 1.0 * b) * unit() });
const small = () => innerWidth <= 760;
const mouth = () => small() ? 56 : 84;                 // distance of the goal mouth from the screen edge
const goalX = dir => dir > 0 ? innerWidth - mouth() + 22 : mouth() - 22;
const near = () => (state.dir > 0 ? innerWidth - s : s) < mouth() + (small() ? 62 : 150);
function setBall(mode, more) { Object.assign(ball, { mode, t: 0 }, more); ballEl.classList.toggle('scored', mode === 'net'); }
function lose() { if (ball.mode === 'head' || ball.mode === 'drop' || ball.mode === 'scoop') setBall('floor', { vx: state.dir * 46, vy: -40 }); }
function stepBall(dt) {
  const H = ground(), r = small() ? 11 : 13, before = ball.x;
  ball.t += dt; state.bounce = null;
  if (turn) { ball.mode = 'away'; }
  else if (ball.mode === 'away') setBall('drop', { y: H - 6.2 * unit(), vy: 0 });
  else if (ball.mode === 'drop') {                     // a new ball falls onto the head
    const q = onHead(0); ball.x = q.x; ball.vy += 900 * scale * dt; ball.y += ball.vy * dt;
    if (ball.y >= q.y) setBall('head', { phase: 0 });
  } else if (ball.mode === 'head') {
    ball.phase += dt / BEAT;
    if (ball.phase >= 1) {
      ball.phase %= 1;
      if (state.act === 'header') { const q = onHead(0); setBall('shot', { x: q.x, y: q.y, fx: q.x, fy: q.y, dir: state.dir }); }
    }
    if (ball.mode === 'head') {
      const b = 4 * ball.phase * (1 - ball.phase), q = onHead(b); ball.x = q.x; ball.y = q.y; state.bounce = b; ball.roll += dt * 0.5;
      const falling = ball.phase > 0.5 && ball.phase < 0.62;
      if (falling && !state.act && !state.hover && !calm.matches && (wantShot || (!resting && near()))) { wantShot = false; state.act = 'header'; actStart = clock; hush(); }
    }
  } else if (ball.mode === 'shot') {
    const to = goalX(ball.dir), T = clamp(Math.abs(to - ball.fx) / 520, 0.36, 0.95), k = clamp(ball.t / T, 0, 1), end = H - (small() ? 34 : 52);
    ball.x = ball.fx + (to - ball.fx) * k; ball.y = ball.fy + (end - ball.fy) * k - Math.sin(Math.PI * k) * (18 + 40 * T);
    if (k === 1) {
      const g = $(ball.dir > 0 ? '#goal-right' : '#goal-left'); g.classList.remove('hit'); g.getBoundingClientRect(); g.classList.add('hit');
      setBall('net', { vx: ball.dir * 60, vy: 0 }); goals++;
      act(['jump', 'dance', 'cheer'][goals % 3], goals % 5 ? 'GOAL!' : `GOAL! That's ${goals}!`);
      state.dir = -ball.dir;
    }
  } else if (ball.mode === 'floor' || ball.mode === 'net') {
    ball.vy += 900 * scale * dt; ball.y += ball.vy * dt; ball.x += ball.vx * dt; ball.vx *= Math.exp(-1.6 * dt);
    if (ball.y > H - r) { ball.y = H - r; ball.vy = ball.vy > 60 ? -0.5 * ball.vy : 0; }
    if (ball.mode === 'net') { const back = small() ? 20 : 30; ball.x = clamp(ball.x, back, innerWidth - back); }
    if (!state.act && !calm.matches) ball.mode === 'net' ? ball.t > 1 && setBall('drop', { y: H - 6.2 * unit(), vy: 0 }) : setBall('scoop', { fx: ball.x, fy: ball.y });
  } else if (ball.mode === 'scoop') {                  // flick it back up from the floor
    const k = clamp(ball.t / 0.5, 0, 1), q = onHead(0);
    ball.x = ball.fx + (q.x - ball.fx) * k; ball.y = ball.fy + (q.y - ball.fy) * k - Math.sin(Math.PI * k) * 1.1 * unit();
    if (k === 1) setBall('head', { phase: 0 });
  }
  ball.roll += (ball.x - before) / (2 * Math.PI * r);
  ballEl.style.opacity = ball.mode === 'away' ? 0 : 1;
  ballEl.style.transform = `translate(${ball.x}px, ${ball.y}px)`;
  const g = ballEl.getContext('2d'), n = frames.length;
  g.clearRect(0, 0, 96, 96); g.drawImage(frames[((Math.floor(ball.roll * n) % n) + n) % n], 0, 0);
}

// ---------- reactions ----------
const lines = { wave: ['Hi, I\'m Haris!', 'Hello there!'], jump: ['Wheee!', 'Hop!'], dance: ['My song!'], love: ['Thanks for visiting!'],
  toss: ['Heads up!'], whirl: ['Whoa, dizzy!'], balloon: ['Big ideas!'], bobble: ['Yes yes yes!'], cheer: ['Yes!'] };
const length = { wave: 2.4, jump: 1.1, dance: 3.2, love: 2.4, toss: 2, whirl: 2.6, balloon: 2.8, bobble: 2.4, cheer: 1.9, header: 0.9 };
const tall = ['toss', 'balloon', 'jump'];             // tricks that need room above the head
let hushTimer = 0, pokes = 0;
function hush() { say.classList.remove('show'); }
function act(kind, text) {                             // text '' means no speech bubble
  if (turn || !hero) return;
  if (kind === 'score') { wantShot = true; state.act = null; hush(); return; }
  if (ball.mode !== 'net') lose();
  state.act = kind; actStart = clock;
  if (text === '') return hush();
  say.classList.toggle('high', tall.includes(kind));
  const l = lines[kind]; say.textContent = text ?? l[pokes++ % l.length];
  const q = place(), half = say.offsetWidth * scale / 2 + 8;   // keep the bubble on the screen
  say.style.setProperty('--shift', (clamp(q.x, half, innerWidth - half) - q.x) / scale + 'px');
  say.classList.add('show'); clearTimeout(hushTimer); hushTimer = setTimeout(hush, 1900);
  if (calm.matches) setTimeout(() => { state.act = null; }, 1500);
}
const order = ['wave', 'toss', 'dance', 'balloon', 'score', 'whirl', 'jump', 'love', 'bobble'];
let turnOf = 0;
poke.onclick = e => {                                  // he may stand in front of a control: that click is for the control
  const under = e.detail && document.elementsFromPoint(e.clientX, e.clientY).map(n => n.closest('footer button, .sheet a, .sheet summary, .sheet button')).find(Boolean);
  under ? under.click() : act(order[turnOf++ % order.length]);
};
poke.onpointerenter = () => { state.hover = true; };
poke.onpointerleave = () => { state.hover = false; };
document.querySelectorAll('[data-act]').forEach(b => { b.onclick = () => act(b.dataset.act); });
$('#rest').onclick = e => {
  resting = !resting;
  e.target.textContent = resting ? 'Resume walking' : 'Pause walking';
  e.target.setAttribute('aria-pressed', resting);
};

// ---------- every frame ----------
function stepTurn(dt) {
  const T = turn, W = innerWidth, H = ground();
  const start = T.fwd ? W - 30 : 30;
  T.t += dt;
  if (T.stage === 'hop') {
    const k = clamp(T.t / 0.55, 0, 1), e = ease(k);
    state.dir = start > T.from.x ? 1 : -1; state.move = 'air';
    put({ x: T.from.x + (start - T.from.x) * e, y: T.from.y + (H - T.from.y) * e - Math.sin(Math.PI * k) * Math.min(170, H * 0.22) });
    if (k === 1) { T.stage = 'fold'; T.t = 0; }
    return;
  }
  const k = clamp(T.t / T.dur, 0, 1), e = ease(k);
  const x = T.fwd ? W * (1 - e) : W * e;
  drawFold(x);
  const reach = 40 * scale;                            // hands touch the fold
  if (T.fwd) { state.move = 'push'; state.dir = -1; }
  else { state.move = 'pull'; state.dir = 1; }
  const gx = clamp(x + reach, 30, W - 30);
  put({ x: gx, y: H });
  if (k === 1) {
    s = gx; state.dir = T.fwd ? 1 : -1; state.move = 'walk';
    turn = null; show(T.to); nextStop = clock + 7;
    if (wanted !== page) startTurn(wanted);
  }
}
const extras = ['jump', 'dance', 'love', 'toss', 'whirl', 'balloon'];   // these happen by themselves on the walk
let lastExtra = '';
function surprise() {
  const l = extras.filter(k => k !== lastExtra);
  return lastExtra = l[Math.floor(Math.random() * l.length)];
}
function stepWalk(dt) {
  scale = innerWidth < 760 ? 0.64 : 0.78;
  if (s === null) s = innerWidth * 0.3;
  s = clamp(s, 30, innerWidth - 30);
  if (state.act && clock - actStart > length[state.act]) state.act = null;
  const wait = near() && ball.mode !== 'away';         // close enough: stand and take the shot
  if (resting || calm.matches || state.act || state.hover || clock < pauseUntil || wait) state.move = 'idle';
  else {
    state.move = 'walk';
    s += state.dir * 74 * scale * dt;
    if (clock > nextStop) { pauseUntil = clock + 3; nextStop = clock + 10 + Math.random() * 8; act(surprise(), ''); }
  }
  put(place());
}

// The head looks at the pointer for a few seconds after it moves.
let mouse = null, mouseAt = -9;
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mouse = e; mouseAt = clock; } }, { passive: true });
function gaze() {
  if (!mouse || clock - mouseAt > 4 || s === null || turn) return null;
  const q = place();
  return { x: clamp((mouse.clientX - q.x) / 420, -1, 1), y: clamp((mouse.clientY - (q.y - 120 * scale)) / 420, -1, 1) };
}

let last = 0;
function frame(ms) {
  const dt = Math.min(0.05, (ms - last) / 1000 || 0); last = ms;
  clock += dt;
  turn ? stepTurn(dt) : stepWalk(dt);
  stepBall(dt);
  state.gaze = gaze();
  hero.render(state, clock, dt, state.act ? clamp((clock - actStart) / length[state.act], 0, 1) : 0);
  requestAnimationFrame(frame);
}

// ---------- input ----------
document.querySelector('nav').onclick = e => { const a = e.target.closest('a'); if (a) { e.preventDefault(); go(names.indexOf(a.hash.slice(1))); } };
$('#prev').onclick = () => go(wanted - 1);
$('#next').onclick = () => go(wanted + 1);
addEventListener('hashchange', () => { const i = names.indexOf(location.hash.slice(1)); if (i >= 0) go(i); });
addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest('pre')) return;
  if (e.key === 'ArrowRight') go(wanted + 1);
  if (e.key === 'ArrowLeft') go(wanted - 1);
});
let sx = 0, sy = 0, wheelAt = 0;
addEventListener('touchstart', e => { sx = e.target.closest('pre') ? NaN : e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
addEventListener('touchend', e => {
  const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
  if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) go(wanted + (dx < 0 ? 1 : -1));
}, { passive: true });
addEventListener('wheel', e => {
  if (Math.abs(e.deltaX) < 25 || Math.abs(e.deltaX) < 1.5 * Math.abs(e.deltaY) || e.timeStamp - wheelAt < 900 || e.target.closest('pre')) return;
  wheelAt = e.timeStamp; go(wanted + Math.sign(e.deltaX));
}, { passive: true });

show(page); mark(page);

// The text is readable at once; the character joins when its code has arrived.
try {
  const { createCharacter } = await import('./character.js');
  hero = await createCharacter($('#guy canvas'), SIZE);
  frames = hero.ballFrames(16);
  guy.hidden = ballEl.hidden = false;
  ball.y = ground() - 380;
  if (calm.matches) setBall('floor', { x: innerWidth * 0.3 + 40, y: ground() - 13 });
  requestAnimationFrame(t => { last = t; frame(t); setTimeout(() => act('wave'), 700); });
} catch (err) {
  console.warn('3D character unavailable, pages still work:', err);
  $('#rest').hidden = true;
}
