import { createBackend } from './backend.js?v=8';
import { DEFAULT_WORDS } from './words.js?v=8';

const MAX_WORD = 40;
const LINE_BONUS = 2;
const LINES_CACHE = {};
function linesFor(n) {
  if (!LINES_CACHE[n]) {
    const idx = [...Array(n).keys()];
    const L = [];
    for (const r of idx) L.push(idx.map((c) => r * n + c));
    for (const c of idx) L.push(idx.map((r) => r * n + c));
    L.push(idx.map((i) => i * n + i), idx.map((i) => i * n + (n - 1 - i)));
    LINES_CACHE[n] = L;
  }
  return LINES_CACHE[n];
}
const sideOf = (count) => (count === 25 ? 5 : 4);

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

const S = {
  be: null, uid: null, code: null, hostSecret: null,
  meta: undefined, words: undefined, roster: undefined, suggestions: {}, board: undefined, boards: {}, progress: {}, winner: undefined, verification: null, lastCheck: null,
  generating: false, closedWinner: null, lastPhase: null, lastWinnerKey: null,
};
const G = () => `games/${S.code}`;

// ---------- Hilfen ----------
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids) if (kid != null) e.append(kid);
  return e;
}
let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
function show(id) {
  for (const v of document.querySelectorAll('[data-view]')) v.classList.toggle('hidden', v.id !== id);
}
function message(title, text) { $('message-title').textContent = title; $('message-text').textContent = text; show('view-message'); }
const normCode = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
const cleanWord = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, MAX_WORD);
function shuffle(a) {
  const r = new Uint32Array(a.length); crypto.getRandomValues(r);
  for (let i = a.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const fmtTime = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function fmtCountdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}
function toLocalInput(ms) {
  const d = new Date(ms); const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const errText = (e) => (String(e?.message || e).includes('PERMISSION_DENIED') ? 'Permission denied' : (e?.message || String(e)));

// ---------- Spiellogik ----------
const wordsArr = () => Object.values(S.words || {}).map((w) => w && w.t).filter(Boolean);
const size = () => (S.meta?.size === 5 ? 5 : 4);
const cellsN = () => size() * size();
const needed = () => cellsN();
const rule = () => S.meta?.rule || 'line';
function marksSet(m) {
  const s = new Set();
  if (m) for (const k of Object.keys(m)) if (m[k]) s.add(Number(k.slice(1)));
  return s;
}
const myMarks = () => S.progress?.[S.uid] || null;
function findBingo(set, r, n = size()) {
  if (r === 'full') return [...Array(n * n).keys()].every((i) => set.has(i)) ? [...Array(n * n).keys()] : null;
  return linesFor(n).find((L) => L.every((i) => set.has(i))) || null;
}
// Punkte: 1 je Feld, +2 je volle Zeile, Spalte oder Diagonale
function scoreOf(set, n = size()) {
  const full = linesFor(n).filter((L) => L.every((i) => set.has(i)));
  let fields = 0;
  for (const i of set) if (i < n * n) fields++;
  return { points: fields + LINE_BONUS * full.length, fields, lines: full.length, lineCells: [...new Set(full.flat())] };
}
const ruleText = () => (rule() === 'full' ? 'the whole board is ticked' : 'a full row, column or diagonal is ticked');
function phase() {
  const m = S.meta;
  if (!m) return 'none';
  if (S.winner) return 'ended';
  if (m.status === 'running') return 'running';
  if (typeof m.startAt === 'number' && S.be.now() >= m.startAt) return 'running';
  return 'lobby';
}
function makeCells() {
  const seen = new Set(); const pool = [];
  for (const w of wordsArr()) { const k = w.toLowerCase(); if (!seen.has(k)) { seen.add(k); pool.push(w); } }
  if (pool.length < needed()) return null;
  return shuffle(pool).slice(0, needed());
}

function renderBoard(container, cells, set, { interactive = false, highlight = null, onToggle = null } = {}) {
  container.replaceChildren();
  container.style.gridTemplateColumns = `repeat(${sideOf(cells.length)}, minmax(0, 1fr))`;
  container.classList.toggle('b5', cells.length === 25);
  const hl = new Set(highlight || []);
  cells.forEach((t, i) => {
    const on = set.has(i);
    const b = el('button', {
      type: 'button',
      class: 'cell' + (on ? ' on' : '') + (hl.has(i) ? ' win' : ''),
      'aria-pressed': String(on),
      text: t,
    });
    b.disabled = !interactive;
    if (interactive && onToggle) b.addEventListener('click', () => onToggle(i));
    container.append(b);
  });
  requestAnimationFrame(() => fitCells(container));
}

// Lange Begriffe auf kleinen Bildschirmen verkleinern, bis sie in ihr Feld passen
function fitCells(container) {
  for (const c of container.querySelectorAll('.cell')) {
    c.style.fontSize = ''; c.classList.remove('hy');
    const over = () => c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1;
    let size = parseFloat(getComputedStyle(c).fontSize);
    // erst verkleinern; unter 10 px lieber ein langes Wort trennen
    while (over() && size > 10) { size -= 0.5; c.style.fontSize = size + 'px'; }
    if (over()) { c.classList.add('hy'); c.style.fontSize = ''; size = parseFloat(getComputedStyle(c).fontSize); }
    while (over() && size > 7) { size -= 0.5; c.style.fontSize = size + 'px'; }
  }
}
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => document.querySelectorAll('.board').forEach(fitCells), 150);
});

// ---------- Start ----------
async function main() {
  wireStatic();
  const code = normCode(params.get('g'));
  const host = params.get('host');
  if (!code) {
    const del = normCode(params.get('deleted'));
    if (del) { message('Game deleted', `Game ${del} and all its data have been deleted. You can create a new game any time.`); return; }
    show(host !== null ? 'view-hostcreate' : 'view-start'); return;
  }
  S.code = code;
  S.hostSecret = host || null;
  $('code-badge').textContent = code; $('code-badge').classList.remove('hidden');
  show('view-loading');
  try {
    S.be = await createBackend();
  } catch (e) {
    message('Connection failed', 'The database cannot be reached (' + errText(e) + '). Check your internet connection or whether your company network blocks the service.');
    return;
  }
  S.uid = S.be.uid;
  if (S.be.mode === 'demo') $('demo-banner').classList.remove('hidden');
  if (S.hostSecret) {
    const res = await enterAsHost(code, S.hostSecret, params.get('new') === '1');
    if (res === 'missing') {
      message('Game does not exist', `There is no game ${code} (anymore) – maybe it was deleted. Use the button below to create a new, empty game with this code.`);
      const btn = el('a', { class: 'btn', href: `?g=${encodeURIComponent(code)}&host=${encodeURIComponent(S.hostSecret)}&new=1`, text: `Create new game ${code}` });
      $('message-text').after(btn);
      return;
    }
    if (res !== 'ok') { message('No access', 'The password does not match this game code, or the code is already taken.'); return; }
    if (params.get('new') === '1') { params.delete('new'); history.replaceState(null, '', '?' + params.toString()); }
  }
  subscribeAll();
  setInterval(tick, 500);
}

async function enterAsHost(code, secret, allowCreate) {
  const be = S.be;
  let meta = null;
  try { meta = await be.get(`games/${code}/meta`); } catch { /* weiter */ }
  if (!meta && !allowCreate) return 'missing';
  try { await be.set(`secrets/${code}`, secret); } catch { /* existiert schon */ }
  try { await be.set(`games/${code}/hosts/${S.uid}`, secret); } catch { return 'denied'; }
  try {
    if (!meta) {
      const words = {};
      DEFAULT_WORDS.forEach((t, i) => { words['w' + String(i).padStart(3, '0')] = { t }; });
      await be.update({
        [`games/${code}/meta`]: { title: 'Bullshit Bingo', status: 'lobby', rule: 'full', size: 4, createdAt: be.now() },
        [`games/${code}/words`]: words,
      });
    }
  } catch (e) { toast('Could not create the game: ' + errText(e)); return 'denied'; }
  return 'ok';
}

function subscribeAll() {
  const sub = (p, cb) => S.be.sub(p, cb, (e) => toast('Connection error: ' + errText(e), 6000));
  sub(`${G()}/meta`, (v) => { S.meta = v; update(); });
  sub(`${G()}/words`, (v) => { S.words = v || {}; update(); });
  sub(`${G()}/roster`, (v) => { S.roster = v || {}; update(); });
  sub(`${G()}/suggestions`, (v) => { S.suggestions = v || {}; update(); });
  sub(`${G()}/winner`, (v) => { S.winner = v; update(); });
  sub(`${G()}/progress`, (v) => { S.progress = v || {}; update(); });
  sub(`${G()}/verification`, (v) => { S.verification = v; update(); });
  if (S.hostSecret) sub(`${G()}/boards`, (v) => { S.boards = v || {}; update(); });
  else sub(`${G()}/boards/${S.uid}`, (v) => { S.board = v; update(); });
}

function tick() {
  if (!S.meta) return;
  const ph = phase();
  if (ph !== S.lastPhase) { update(); return; }
  if (S.hostSecret) renderHostStatus(); else renderStatus();
}

function update() {
  if (S.meta === undefined) return;
  if (S.meta === null) {
    message('Game not found', `There is no game with the code ${S.code} (yet). Check the code or ask the host.`);
    return;
  }
  const title = S.meta.title || 'Bullshit-Bingo';
  $('title').textContent = title; document.title = title;
  S.lastPhase = phase();
  renderWinner();
  if (S.hostSecret) { show('view-host'); renderHost(); return; }
  if (S.roster === undefined || S.board === undefined || S.words === undefined) return;
  if (!S.roster[S.uid]) {
    show('view-join');
    const inp = $('input-name');
    if (!inp.value) inp.value = localStorage.getItem('bingo-name') || '';
    return;
  }
  show('view-game');
  ensureBoard();
  renderGame();
}

// ---------- Spieler ----------
async function ensureBoard() {
  if (S.generating || (Array.isArray(S.board?.cells) && S.board.cells.length === cellsN()) || phase() === 'ended') return;
  const cells = makeCells();
  if (!cells) return;
  S.generating = true;
  try { await S.be.set(`${G()}/boards/${S.uid}/cells`, cells); }
  catch (e) { toast('Could not create your board: ' + errText(e)); }
  finally { S.generating = false; }
}

function renderStatus() {
  const ph = phase();
  const main = $('status-main'), subEl = $('status-sub');
  if (ph === 'lobby') {
    const at = S.meta.startAt;
    if (typeof at === 'number') {
      main.textContent = `Start in ${fmtCountdown(at - S.be.now())}`;
      subEl.textContent = `Your board will be locked at ${fmtTime(at)}. Until then you can shuffle it as often as you like.`;
    } else {
      main.textContent = 'Waiting for the start';
      subEl.textContent = 'The host will start the game. Until then you can shuffle your board as often as you like.';
    }
  } else if (ph === 'running') {
    main.textContent = 'The game is on';
    const me = scoreOf(marksSet(myMarks()));
    subEl.textContent = `Tap a term as soon as someone says it. You have ${me.points} points. Bingo when ${ruleText()} – or the host ends the game and the top score wins.`;
  } else if (ph === 'ended') {
    main.textContent = winnerTitle(S.winner);
    subEl.textContent = `At ${fmtTime(S.winner.at)}. The host can start a new round.`;
  }
}

function renderGame() {
  const ph = phase();
  renderStatus();
  $('rule-text').textContent = `Points: 1 per ticked field, +${LINE_BONUS} for every full row, column or diagonal. Bingo when ${ruleText()}. If nobody gets there, the host ends the game and the highest score wins.`;

  const cells = S.board?.cells;
  const note = $('board-note');
  const boardEl = $('board');
  if (Array.isArray(cells) && cells.length === cellsN()) {
    const set = marksSet(myMarks());
    const line = findBingo(set, rule());
    renderBoard(boardEl, cells, set, { interactive: ph === 'running', highlight: line || scoreOf(set).lineCells, onToggle: toggleMark });
    boardEl.classList.toggle('frozen-preview', ph === 'lobby');
    note.classList.add('hidden');
    $('btn-bingo').classList.toggle('hidden', !(ph === 'running' && line));
  } else {
    boardEl.replaceChildren();
    const have = new Set(wordsArr().map((w) => w.toLowerCase())).size;
    note.textContent = have < needed()
      ? `The word list is still too short (${have} of at least ${needed()} terms). The host is adding more.`
      : (ph === 'ended' ? 'This round is over.' : 'Creating your board …');
    note.classList.remove('hidden');
    $('btn-bingo').classList.add('hidden');
  }
  $('btn-shuffle').classList.toggle('hidden', ph !== 'lobby' || !Array.isArray(cells));
  $('btn-show-winner').classList.toggle('hidden', !(S.winner && S.closedWinner === winnerKey()));
  $('btn-certificate').classList.toggle('hidden', !S.winner);

  renderFactCheck($('fact-check'), $('fact-check-body'));

  // Spielstand aller Mitspieler
  $('players-title').textContent = `Scoreboard (${Object.keys(S.roster || {}).length})`;
  $('players').replaceChildren(...progressItems(false));

  // eigene Vorschläge
  const mine = Object.values(S.suggestions || {}).filter((s) => s.by === S.uid);
  $('my-suggestions').replaceChildren(...mine.map((s) => el('li', { text: `“${s.t}” is waiting for approval` })));
}

async function toggleMark(i) {
  if (phase() !== 'running') return;
  const key = 'm' + i;
  const on = !!myMarks()?.[key];
  try { await S.be.set(`${G()}/progress/${S.uid}/${key}`, on ? null : true); }
  catch (e) { toast('Could not save: ' + errText(e)); }
}

async function claimBingo() {
  const cells = S.board?.cells; const set = marksSet(myMarks());
  const line = findBingo(set, rule());
  if (!line || phase() !== 'running') return;
  $('btn-bingo').disabled = true;
  const sc = scoreOf(set);
  const entry = { uid: S.uid, name: S.roster[S.uid]?.name || 'Unknown', at: S.be.now(), cells, marks: myMarks() || {}, line, points: sc.points, reason: 'bingo' };
  try {
    const ok = await S.be.transaction(`${G()}/winner`, (cur) => (cur ? undefined : entry));
    if (!ok) toast('So close! Someone was faster.');
  } catch (e) {
    toast('Could not call Bingo: ' + errText(e));
  } finally { $('btn-bingo').disabled = false; }
}

// Mini-Boards: wer hat wie viele Felder? (nur Positionen, keine Begriffe)
function progressItems(forHost) {
  const n = size(), N = n * n;
  const rows = Object.entries(S.roster || {}).map(([id, p]) => {
    const set = marksSet(S.progress?.[id]);
    return { id, p, set, sc: scoreOf(set, n) };
  });
  rows.sort((a, b) => b.sc.points - a.sc.points || (a.p.at || 0) - (b.p.at || 0));
  if (!rows.length) return [el('li', { class: 'empty', text: 'Nobody here yet.' })];
  const best = rows[0].sc.points;
  return rows.map(({ id, p, set, sc }) => {
    const mini = el('span', { class: 'mini', 'aria-hidden': 'true', style: `grid-template-columns: repeat(${n}, ${n === 5 ? 9 : 11}px)` });
    for (let i = 0; i < N; i++) mini.append(el('span', { class: (set.has(i) ? 'on' : '') + (n === 5 ? ' s5' : '') }));
    const isMe = id === S.uid && !forHost;
    const tag = sc.points > 0 && sc.points === best ? 'Leading' : '';
    const detail = `${sc.fields}/${N} fields` + (sc.lines ? ` · ${sc.lines} line${sc.lines > 1 ? 's' : ''}` : '');
    const info = el('span', { class: 'who' },
      el('span', { class: 'pname', text: p.name + (isMe ? ' (you)' : '') }),
      el('span', { class: 'meta', text: detail + (tag ? ` · ${tag}` : '') + (forHost && !S.boards?.[id]?.cells ? ' · no board yet' : '') }));
    const pts = el('span', { class: 'pts', text: `${sc.points}` }, el('small', { text: ' pts' }));
    const li = el('li', { class: 'prog' + (isMe ? ' me' : ''), 'aria-label': `${p.name}: ${sc.points} points, ${detail}${tag ? ', ' + tag : ''}` }, mini, info, pts);
    if (forHost) li.append(el('span', { class: 'btns' }, el('button', { class: 'btn secondary', type: 'button', text: 'Remove', onclick: () => removePlayer(id, p.name) })));
    return li;
  });
}

// ---------- Sieger ----------
const winnerKey = () => (S.winner ? `${S.winner.uid}:${S.winner.at}` : null);
function winnerTitle(w) {
  const pts = typeof w.points === 'number' ? ` with ${w.points} points` : '';
  if (w.reason === 'score') {
    if (w.uid === S.uid && !S.hostSecret && !w.shared) return `You win${pts}!`;
    return w.shared ? `${w.name} share the win${pts}!` : `${w.name} wins${pts}!`;
  }
  return w.uid === S.uid && !S.hostSecret ? `You have Bingo${pts}!` : `${w.name} has Bingo${pts}!`;
}
function renderWinner() {
  const w = S.winner; const ov = $('winner-overlay');
  const key = winnerKey();
  if (!w || S.closedWinner === key) { ov.classList.add('hidden'); return; }
  const wasHidden = ov.classList.contains('hidden');
  ov.classList.remove('hidden');
  $('winner-kicker').textContent = w.reason === 'score' ? 'Game over' : 'Bingo!';
  $('winner-name').textContent = winnerTitle(w);
  $('winner-time').textContent = w.reason === 'score'
    ? `Game ended by the host at ${fmtTime(w.at)} – highest score wins.${w.shared ? ' It\'s a tie! Board shown: ' + w.boardOf + '.' : ''} Framed fields are full lines (+${LINE_BONUS} each).`
    : `Called at ${fmtTime(w.at)}. The framed fields are the winning line.`;
  renderBoard($('winner-board'), w.cells || [], marksSet(w.marks), { highlight: w.line });
  $('btn-certificate-ov').classList.toggle('hidden', !!S.hostSecret || !S.roster?.[S.uid]);
  if (wasHidden) $('btn-close-winner').focus();
}


// ---------- Faktencheck mit dem Transkript ----------
function normText(t) {
  return (t || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[’‘`´]/g, "'").replace(/<[^>]*>/g, ' ').replace(/[^a-z0-9'\s-]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const reEsc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function termPattern(term) {
  const words = normText(term).split(/[\s-]+/).filter(Boolean);
  if (!words.length) return null;
  // kleine Toleranz: Mehrzahl-Endungen (synergy/synergies sind getrennte Begriffe, "fruit"→"fruits" passt)
  const body = words.map((w) => reEsc(w) + (w.length > 3 ? "(?:s|es|'s)?" : '')).join('[\\s-]+');
  return new RegExp(`(?:^|[^a-z0-9'])${body}(?=$|[^a-z0-9'])`);
}
function verifyAll(transcript) {
  const text = ' ' + normText(transcript) + ' ';
  const cache = {};
  const said = (term) => {
    if (!(term in cache)) { const re = termPattern(term); cache[term] = !!(re && re.test(text)); }
    return cache[term];
  };
  const rows = [];
  for (const [id, p] of Object.entries(S.roster || {})) {
    const cells = S.boards?.[id]?.cells;
    if (!Array.isArray(cells)) continue;
    const n = sideOf(cells.length);
    const set = marksSet(S.progress?.[id]);
    const ok = new Set([...set].filter((i) => i < cells.length && said(cells[i])));
    const busted = [...set].filter((i) => i < cells.length && !ok.has(i)).map((i) => cells[i]);
    rows.push({ uid: id, name: p.name, claimed: scoreOf(set, n).points, verified: scoreOf(ok, n).points, ticked: set.size, confirmed: ok.size, busted });
  }
  rows.sort((a, b) => b.verified - a.verified || b.confirmed - a.confirmed);
  const best = rows.length ? rows[0].verified : 0;
  const top = rows.filter((r) => r.verified === best && best > 0).map((r) => r.name);
  return { at: S.be.now(), rows, top, best, words: text.split(' ').length };
}
function renderFactCheck(panel, body) {
  const v = S.verification;
  panel.classList.toggle('hidden', !v);
  if (!v) return;
  body.replaceChildren(...factCheckNodes(v));
}
function factCheckNodes(v) {
  const rows = Array.isArray(v.rows) ? v.rows : Object.values(v.rows || {});
  const top = Array.isArray(v.top) ? v.top : Object.values(v.top || {});
  const nodes = [];
  nodes.push(el('p', { class: 'fc-lead', text: top.length
    ? `Verified winner: ${top.join(' & ')} with ${v.best} points.`
    : 'Nobody has a single verified field. Impressive.' }));
  const ul = el('ul', { class: 'plain list fc' });
  for (const r of rows) {
    const busted = Array.isArray(r.busted) ? r.busted : Object.values(r.busted || {});
    const tag = !r.ticked ? 'Nothing ticked' : (busted.length ? `Busted: ${busted.map((b) => `“${b}”`).join(', ')}` : 'All ticks confirmed');
    ul.append(el('li', {},
      el('span', { class: 'who' }, el('span', { class: 'pname', text: r.name }), el('span', { class: 'meta', text: `${r.confirmed}/${r.ticked} ticks confirmed · ${tag}` })),
      el('span', { class: 'pts', text: `${r.verified}` }, el('small', { text: r.verified !== r.claimed ? ` pts (claimed ${r.claimed})` : ' pts' }))));
  }
  nodes.push(ul);
  return nodes;
}
async function runVerify() {
  const t = $('transcript').value;
  if (normText(t).length < 20) return toast('Please paste the transcript or load a file first.');
  if (!Object.keys(S.boards || {}).length) return toast('There are no boards to check.');
  S.lastCheck = verifyAll(t);
  $('verify-result').replaceChildren(el('h3', { text: 'Result (only you see this so far)' }), ...factCheckNodes(S.lastCheck));
  $('btn-publish-verify').classList.remove('hidden');
}


// ---------- Teilnahmezertifikat ----------
function finalRanking() {
  const n = size();
  const v = S.verification;
  let rows;
  if (v) {
    const vr = Array.isArray(v.rows) ? v.rows : Object.values(v.rows || {});
    rows = vr.map((r) => ({ uid: r.uid, name: r.name, points: r.verified, fields: r.confirmed, lines: null, checked: true, ticked: r.ticked, confirmed: r.confirmed }));
    // Spieler ohne Board/Häkchen tauchen im Faktencheck nicht auf
    for (const [id, p] of Object.entries(S.roster || {})) if (!rows.some((r) => r.uid === id)) rows.push({ uid: id, name: p.name, points: 0, fields: 0, lines: 0, checked: true, ticked: 0, confirmed: 0 });
  } else {
    rows = Object.entries(S.roster || {}).map(([id, p]) => {
      const sc = scoreOf(marksSet(S.progress?.[id]), n);
      return { uid: id, name: p.name, points: sc.points, fields: sc.fields, lines: sc.lines, checked: false };
    });
  }
  const bingoUid = !v && S.winner?.reason === 'bingo' ? S.winner.uid : null;
  rows.sort((a, b) => (b.uid === bingoUid) - (a.uid === bingoUid) || b.points - a.points);
  let place = 0, prev = null;
  rows.forEach((r, i) => {
    const key = r.uid === bingoUid ? 'bingo' : r.points;
    if (key !== prev) { place = i + 1; prev = key; }
    r.place = place;
  });
  return rows;
}
const ordinal = (k) => k + (k % 100 >= 11 && k % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[k % 10] || 'th'));
function rankTitle(r, total) {
  if (r.points === 0) return 'Chief Officer of Genuine Attention – actually listened to the content. Respect.';
  if (r.place === 1) return 'Undisputed Champion of Corporate Vocabulary';
  if (r.place === 2) return 'Senior Vice President of Buzzword Detection';
  if (r.place === 3) return 'Certified Synergy Specialist (with a strong mindset)';
  if (r.place === total) return 'Lead Architect of Deep Focus – too busy listening to tick boxes';
  return 'Associate Director of Strategic Listening';
}
let jsPdfPromise = null;
function loadJsPdf() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (!jsPdfPromise) jsPdfPromise = new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = './jspdf.umd.min.js';
    sc.onload = () => (window.jspdf?.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('jsPDF missing')));
    sc.onerror = () => { jsPdfPromise = null; reject(new Error('jsPDF could not be loaded')); };
    document.head.append(sc);
  });
  return jsPdfPromise;
}
function wrapLines(ctx, text, maxW) {
  const words = text.split(' '); const lines = []; let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
async function drawCertificate(me, rows) {
  const total = rows.length;
  const MM = 8; // px pro mm (A4 quer: 2376 x 1680 px)
  const W = 297 * MM, H = 210 * MM;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  try { await Promise.all(['400', '600', '700'].map((w) => document.fonts.load(`${w} 40px Poppins`))); } catch { /* Ersatzschrift */ }
  const F = (w, mm, italic = false) => `${italic ? 'italic ' : ''}${w} ${mm * MM}px Poppins, Arial, sans-serif`;
  const T = (txt, x, y, font, color = '#000', align = 'left') => { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(txt, x * MM, y * MM); };
  const fit = (txt, maxMm, font) => { ctx.font = font; if (ctx.measureText(txt).width <= maxMm * MM) return txt; let t = txt; while (t.length > 1 && ctx.measureText(t + '…').width > maxMm * MM) t = t.slice(0, -1); return t + '…'; };
  const LEFT = 20, LW = 158; // linke Spalte 20–178 mm
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
  // Kopfband
  ctx.fillStyle = '#FF9408'; ctx.fillRect(0, 0, W, 30 * MM);
  T('Bullshit Bingo', LEFT, 20.5, F(600, 13));
  T('CERTIFICATE OF PARTICIPATION', 277, 18.5, F(700, 4.6), '#000', 'right');
  // Einleitung
  const title = S.meta?.title && !/^bullshit[- ]bingo$/i.test(S.meta.title) ? S.meta.title : '';
  const date = new Date(S.winner?.at || Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  T('This is to certify that', LEFT, 46, F(400, 5.6));
  let nameMm = 19; ctx.font = F(600, nameMm);
  while (ctx.measureText(me.name).width > LW * MM && nameMm > 9) { nameMm -= 1; ctx.font = F(600, nameMm); }
  T(me.name, LEFT, 51 + nameMm * 0.95, F(600, nameMm));
  ctx.fillStyle = '#FF9408'; ctx.fillRect(LEFT * MM, (56 + nameMm) * MM, 50 * MM, 2 * MM);
  const intro = `has bravely survived ${title ? '“' + title + '”' : 'the meeting'} on ${date}, kept a straight face throughout and listened very, very carefully – spotting buzzwords where others only heard words.`;
  let y = 67 + nameMm;
  ctx.font = F(400, 4.8);
  for (const l of wrapLines(ctx, intro, LW * MM)) { T(l, LEFT, y, F(400, 4.8)); y += 6.8; }
  // Platzierung
  const boxTop = Math.max(y + 3, 112);
  ctx.fillStyle = '#000'; ctx.fillRect(LEFT * MM, boxTop * MM, 56 * MM, 42 * MM);
  T('YOUR PLACE', LEFT + 6, boxTop + 9, F(700, 3.6), '#FFFFFF');
  T(ordinal(me.place), LEFT + 6, boxTop + 28, F(700, 18), '#FFFFFF');
  T(`of ${total} player${total === 1 ? '' : 's'}`, LEFT + 6, boxTop + 36.5, F(400, 4.2), '#FFFFFF');
  const tx = LEFT + 62, tw = LW - 62;
  let ty = boxTop + 6;
  ctx.font = F(700, 5.6);
  for (const l of wrapLines(ctx, rankTitle(me, total), tw * MM)) { T(l, tx, ty + 1, F(700, 5.6)); ty += 7.2; }
  ty += 1.5;
  const stats = me.checked
    ? `${me.points} verified points · ${me.confirmed} of ${me.ticked} ticks confirmed by the transcript`
    : `${me.points} points · ${me.fields} buzzword${me.fields === 1 ? '' : 's'} spotted` + (me.lines ? ` · ${me.lines} full line${me.lines === 1 ? '' : 's'}` : '');
  ctx.font = F(400, 4.1);
  for (const l of wrapLines(ctx, stats, tw * MM)) { T(l, tx, ty, F(400, 4.1)); ty += 5.6; }
  const note = me.checked
    ? (me.confirmed < me.ticked ? 'Some ticks vanished in the transcript. We call it creative listening.' : 'Every single tick survived the fact check. Suspiciously honest.')
    : (me.place === 1 ? 'Winner. Please remain humble until at least the next meeting.' : 'Not first – but nobody can take this certificate away from you.');
  ctx.font = F(600, 4, true);
  for (const l of wrapLines(ctx, note, tw * MM)) { T(l, tx, ty + 0.5, F(600, 4, true)); ty += 5.4; }
  // Endstand (rechte Spalte)
  const PX = 188, PW = 89, PY = 40;
  const maxRows = 16;
  const lineH = Math.min(6.2, 104 / Math.min(total, maxRows));
  const PH = Math.min(128, 26 + Math.min(total, maxRows) * lineH + (total > maxRows ? 6 : 0));
  ctx.fillStyle = '#F9F4EA'; ctx.fillRect(PX * MM, PY * MM, PW * MM, PH * MM);
  T('FINAL STANDINGS', PX + 6, PY + 9, F(700, 4));
  T(me.checked ? 'fact-checked against the transcript' : `when the game ended · ${date}`, PX + 6, PY + 14.5, F(400, 3.2));
  const fs = Math.min(4.1, lineH * 0.66);
  let ly = PY + 22;
  rows.slice(0, maxRows).forEach((r) => {
    const mine = r.uid === me.uid;
    if (mine) { ctx.fillStyle = '#FF9408'; ctx.fillRect((PX + 3) * MM, (ly - lineH * 0.72) * MM, (PW - 6) * MM, lineH * MM); }
    const fw = mine ? 700 : 400;
    T(ordinal(r.place), PX + 6, ly, F(700, fs));
    T(fit(r.name, PW - 40, F(fw, fs)), PX + 20, ly, F(fw, fs));
    T(`${r.points} ${r.points === 1 ? 'pt' : 'pts'}`, PX + PW - 6, ly, F(fw, fs), '#000', 'right');
    ly += lineH;
  });
  if (total > maxRows) T(`+ ${total - maxRows} more`, PX + 6, ly, F(400, 3.4));
  // Abschluss
  ctx.fillStyle = '#000'; ctx.fillRect(LEFT * MM, 176 * MM, 257 * MM, 0.5 * MM);
  T('With kind regards,', LEFT, 187, F(400, 5.4));
  T('your Bullshit Bingo Team', LEFT, 196, F(700, 6.4));
  const fine = ['Valid until the next all-hands. Non-transferable.', 'Not redeemable for salary increases or extra holidays.', '100 % renewable buzzwords.'];
  fine.forEach((l, i) => T(l, 277, 186 + i * 4.8, F(400, 3.4), '#000', 'right'));
  return cv;
}
async function downloadCertificate() {
  const rows = finalRanking();
  const me = rows.find((r) => r.uid === S.uid);
  if (!me) return toast('Only players who joined this round get a certificate.');
  const btns = [$('btn-certificate'), $('btn-certificate-ov')];
  btns.forEach((b) => { b.disabled = true; });
  try {
    const cv = await drawCertificate(me, rows);
    const safe = me.name.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'Player';
    try {
      const jsPDF = await loadJsPdf();
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210);
      pdf.save(`Bullshit-Bingo-Certificate-${safe}.pdf`);
    } catch {
      const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = `Bullshit-Bingo-Certificate-${safe}.png`; a.click();
      toast('PDF not available – downloaded as an image instead.');
    }
  } catch (e) {
    toast('Could not create the certificate: ' + errText(e));
  } finally { btns.forEach((b) => { b.disabled = false; }); }
}

// ---------- Spielleitung ----------
const dirty = { words: false, settings: false, start: false };

function renderHostStatus() {
  const ph = phase();
  const at = S.meta.startAt;
  const n = Object.keys(S.roster || {}).length;
  let main = '', sub = '';
  if (ph === 'lobby') {
    main = typeof at === 'number' ? `Lobby – starts in ${fmtCountdown(at - S.be.now())}` : 'Lobby – no start time yet';
    sub = typeof at === 'number' ? `Start at ${fmtTime(at)}. ` : '';
    sub += `${n} player(s) joined. Boards can still be shuffled.`;
  } else if (ph === 'running') {
    main = 'Game running – boards are locked';
    sub = `${n} player(s) joined. Bingo when ${ruleText()}. Meeting over and no Bingo? Click “End game – top score wins”.`;
  } else if (ph === 'ended') {
    main = `Finished – ${winnerTitle(S.winner)}`;
    sub = `At ${fmtTime(S.winner.at)}. “New round” resets everything; players stay joined.`;
  }
  $('host-status').textContent = main;
  $('host-status-sub').textContent = sub;
}

function renderHost() {
  const ph = phase();
  renderHostStatus();
  $('btn-reshuffle-all').disabled = ph !== 'lobby';
  $('btn-start-now').disabled = ph !== 'lobby';
  $('btn-end-game').disabled = ph !== 'running';
  $('set-size').disabled = ph !== 'lobby';
  $('btn-set-start').disabled = ph !== 'lobby';
  $('btn-clear-start').disabled = ph !== 'lobby' || typeof S.meta.startAt !== 'number';
  if (!dirty.start) $('host-start').value = typeof S.meta.startAt === 'number' ? toLocalInput(S.meta.startAt) : '';

  const link = `${location.origin}${location.pathname}?g=${S.code}`;
  $('player-link').value = link;
  $('link-play-self').href = link;
  $('host-code-show').textContent = S.code;

  if (!dirty.settings) {
    $('set-title').value = S.meta.title || '';
    $('set-rule').value = rule();
    $('set-size').value = String(size());
  }

  // Spieler
  $('host-players-title').textContent = `Players (${Object.keys(S.roster || {}).length})`;
  $('host-players').replaceChildren(...progressItems(true));

  // Vorschläge
  const sugg = Object.entries(S.suggestions || {});
  $('host-suggestions').replaceChildren(...(sugg.length ? sugg.map(([sid, s]) => el('li', {},
    el('span', {}, el('strong', { text: s.t }), el('span', { class: 'meta', text: `  from ${s.name || '?'}` })),
    el('span', { class: 'btns' },
      el('button', { class: 'btn', type: 'button', text: 'Accept', onclick: () => approve([sid]) }),
      el('button', { class: 'btn secondary', type: 'button', text: 'Reject', onclick: () => rejectSugg(sid) })),
  )) : [el('li', { text: 'No open suggestions.' })]));
  $('btn-approve-all').classList.toggle('hidden', sugg.length < 2);

  // Faktencheck
  renderFactCheck($('host-fact-published'), $('host-fact-published-body'));
  $('btn-clear-verify').classList.toggle('hidden', !S.verification);

  // Wörter
  if (!dirty.words) $('words-text').value = wordsArr().join('\n');
  updateWordCount();
}

function parseWordsText() {
  const seen = new Set(); const out = [];
  for (const line of $('words-text').value.split('\n')) {
    const w = cleanWord(line); const k = w.toLowerCase();
    if (w.length >= 2 && !seen.has(k)) { seen.add(k); out.push(w); }
  }
  return out;
}
function updateWordCount() {
  const n = parseWordsText().length;
  $('word-count').textContent = `${n} terms${n < needed() ? ` – at least ${needed()} needed!` : (n < 40 ? ' – with 40+ the boards differ more.' : '')}`;
}

async function hostUpdate(obj, okMsg) {
  try { await S.be.update(obj); if (okMsg) toast(okMsg); return true; }
  catch (e) { toast('Error: ' + errText(e)); return false; }
}

async function endGameByScore() {
  if (phase() !== 'running') return;
  const n = size();
  const rows = Object.entries(S.roster || {}).map(([id, p]) => ({ id, name: p.name, set: marksSet(S.progress?.[id]) }))
    .map((r) => ({ ...r, sc: scoreOf(r.set, n) }));
  if (!rows.length) return toast('Nobody is playing yet.');
  const best = Math.max(...rows.map((r) => r.sc.points));
  const top = rows.filter((r) => r.sc.points === best);
  const names = top.map((r) => r.name);
  const nameStr = names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1] : names[0];
  if (!confirm(`End the game now? ${nameStr} ${top.length > 1 ? 'share' : 'wins'} with ${best} points.`)) return;
  const shown = top[0];
  const entry = {
    uid: shown.id, name: nameStr, at: S.be.now(), points: best, reason: 'score',
    cells: S.boards?.[shown.id]?.cells || [], marks: S.progress?.[shown.id] || {}, line: shown.sc.lineCells,
  };
  if (top.length > 1) { entry.shared = true; entry.boardOf = shown.name; }
  await hostUpdate({ [`${G()}/winner`]: entry }, `Game over – ${nameStr} ${top.length > 1 ? 'share the win' : 'wins'}!`);
}

async function saveWords() {
  const list = parseWordsText();
  if (list.length < needed() && !confirm(`Only ${list.length} terms – a board needs ${needed()}. Save anyway?`)) return;
  const words = {};
  list.forEach((t, i) => { words['w' + String(i).padStart(3, '0')] = { t }; });
  if (await hostUpdate({ [`${G()}/words`]: words }, 'Word list saved.')) dirty.words = false;
  renderHost();
}

async function approve(ids) {
  const have = new Set(wordsArr().map((w) => w.toLowerCase()));
  const obj = {};
  for (const sid of ids) {
    const s = S.suggestions[sid]; if (!s) continue;
    const w = cleanWord(s.t);
    if (w.length >= 2 && !have.has(w.toLowerCase())) {
      have.add(w.toLowerCase());
      obj[`${G()}/words/${S.be.newKey(`${G()}/words`)}`] = { t: w };
    }
    obj[`${G()}/suggestions/${sid}`] = null;
  }
  await hostUpdate(obj, ids.length > 1 ? 'Suggestions accepted.' : 'Accepted.');
}
const rejectSugg = (sid) => hostUpdate({ [`${G()}/suggestions/${sid}`]: null });

async function removePlayer(id, name) {
  if (!confirm(`Remove ${name} from the game?`)) return;
  await hostUpdate({ [`${G()}/roster/${id}`]: null, [`${G()}/boards/${id}`]: null, [`${G()}/progress/${id}`]: null }, `${name} removed.`);
}

// ---------- Ereignisse ----------
function wireStatic() {
  $('form-code').addEventListener('submit', (e) => {
    e.preventDefault();
    const c = normCode($('input-code').value);
    if (c.length < 3) return toast('The code has at least 3 characters.');
    location.search = '?g=' + encodeURIComponent(c);
  });
  $('form-host').addEventListener('submit', (e) => {
    e.preventDefault();
    const c = normCode($('host-code').value); const pw = $('host-pw').value;
    if (c.length < 3) return toast('The game code needs at least 3 characters (letters and digits only).');
    if (pw.length < 4) return toast('The password needs at least 4 characters.');
    location.search = `?g=${encodeURIComponent(c)}&host=${encodeURIComponent(pw)}&new=1`;
  });
  $('form-join').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('input-name').value.replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!name) return;
    localStorage.setItem('bingo-name', name);
    try { await S.be.set(`${G()}/roster/${S.uid}`, { name, at: S.be.now() }); }
    catch (err) { toast('Could not join: ' + errText(err)); }
  });
  $('btn-shuffle').addEventListener('click', async () => {
    if (phase() !== 'lobby') return;
    const cells = makeCells();
    if (!cells) return toast('Not enough terms to shuffle.');
    try { await S.be.set(`${G()}/boards/${S.uid}/cells`, cells); }
    catch (err) { toast('Shuffling is no longer possible: ' + errText(err)); }
  });
  $('btn-bingo').addEventListener('click', claimBingo);
  $('btn-certificate').addEventListener('click', downloadCertificate);
  $('btn-certificate-ov').addEventListener('click', downloadCertificate);
  $('form-suggest').addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = cleanWord($('input-suggest').value);
    if (t.length < 2) return;
    if (wordsArr().some((w) => w.toLowerCase() === t.toLowerCase())) { toast('That term is already in the list.'); return; }
    try {
      await S.be.set(`${G()}/suggestions/${S.be.newKey(`${G()}/suggestions`)}`, { t, by: S.uid, name: S.roster?.[S.uid]?.name || '' });
      $('input-suggest').value = '';
      toast('Thanks! Your suggestion was sent to the host.');
    } catch (err) { toast('Could not send suggestion: ' + errText(err)); }
  });
  $('btn-close-winner').addEventListener('click', () => { S.closedWinner = winnerKey(); update(); });
  $('btn-show-winner').addEventListener('click', () => { S.closedWinner = null; update(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('winner-overlay').classList.contains('hidden')) $('btn-close-winner').click(); });

  // Spielleitung
  $('host-start').addEventListener('input', () => { dirty.start = true; });
  $('btn-set-start').addEventListener('click', async () => {
    const v = $('host-start').value;
    if (!v) return toast('Please pick a date and time first.');
    const ms = new Date(v).getTime();
    if (!(ms > S.be.now())) return toast('The start time is in the past.');
    if (await hostUpdate({ [`${G()}/meta/startAt`]: ms }, `Start set for ${fmtTime(ms)}.`)) dirty.start = false;
  });
  $('btn-clear-start').addEventListener('click', async () => {
    if (await hostUpdate({ [`${G()}/meta/startAt`]: null }, 'Start time removed.')) dirty.start = false;
  });
  $('btn-start-now').addEventListener('click', () => {
    if (!confirm('Start the game now? All boards will be locked.')) return;
    hostUpdate({ [`${G()}/meta/status`]: 'running', [`${G()}/meta/startAt`]: S.be.now() }, 'The game is on.');
  });
  $('btn-end-game').addEventListener('click', endGameByScore);
  $('btn-verify').addEventListener('click', runVerify);
  $('transcript-file').addEventListener('change', (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    if (/\.docx?$/i.test(f.name)) { toast('Word files can’t be read here – open it, copy all text and paste it in.'); e.target.value = ''; return; }
    const r = new FileReader();
    r.onload = () => { $('transcript').value = String(r.result || ''); toast(`Loaded ${f.name}.`); };
    r.readAsText(f); e.target.value = '';
  });
  $('btn-publish-verify').addEventListener('click', async () => {
    if (!S.lastCheck) return;
    if (await hostUpdate({ [`${G()}/verification`]: S.lastCheck }, 'Fact check is now visible to everyone.')) $('btn-publish-verify').classList.add('hidden');
  });
  $('btn-clear-verify').addEventListener('click', () => hostUpdate({ [`${G()}/verification`]: null }, 'Fact check removed.'));
  $('btn-reshuffle-all').addEventListener('click', () => {
    if (!confirm('Reshuffle all boards?')) return;
    hostUpdate({ [`${G()}/boards`]: null, [`${G()}/progress`]: null }, 'All boards are being reshuffled.');
  });
  $('btn-new-round').addEventListener('click', () => {
    if (!confirm('Start a new round? Winner, boards and start time will be reset. Players stay joined.')) return;
    S.closedWinner = null; dirty.start = false;
    hostUpdate({
      [`${G()}/meta/status`]: 'lobby', [`${G()}/meta/startAt`]: null,
      [`${G()}/boards`]: null, [`${G()}/progress`]: null, [`${G()}/winner`]: null, [`${G()}/verification`]: null,
    }, 'New round: the lobby is open.');
  });
  $('btn-copy-link').addEventListener('click', async () => {
    const v = $('player-link').value;
    try { await navigator.clipboard.writeText(v); toast('Link copied.'); }
    catch { $('player-link').select(); toast('Please copy with Ctrl+C.'); }
  });
  for (const id of ['set-title', 'set-rule', 'set-size']) $(id).addEventListener('input', () => { dirty.settings = true; });
  $('form-settings').addEventListener('submit', async (e) => {
    e.preventDefault();
    const obj = {
      [`${G()}/meta/title`]: $('set-title').value.trim().slice(0, 60) || 'Bullshit-Bingo',
      [`${G()}/meta/rule`]: $('set-rule').value === 'full' ? 'full' : 'line',
    };
    const newSize = $('set-size').value === '5' ? 5 : 4;
    if (phase() === 'lobby' && newSize !== size()) {
      obj[`${G()}/meta/size`] = newSize; obj[`${G()}/boards`] = null; obj[`${G()}/progress`] = null;
    }
    if (await hostUpdate(obj, 'Settings saved.')) dirty.settings = false;
  });
  $('words-text').addEventListener('input', () => { dirty.words = true; updateWordCount(); });
  $('btn-save-words').addEventListener('click', saveWords);
  $('btn-add-defaults').addEventListener('click', () => {
    const cur = parseWordsText(); const have = new Set(cur.map((w) => w.toLowerCase()));
    const add = DEFAULT_WORDS.filter((w) => !have.has(w.toLowerCase()));
    if (!add.length) return toast('All default terms are already in the list.');
    $('words-text').value = [...cur, ...add].join('\n'); dirty.words = true; updateWordCount();
    toast(`${add.length} terms added – remember to save!`);
  });
  $('btn-replace-defaults').addEventListener('click', () => {
    if (!confirm('Replace the whole list with the default terms? Your own terms in the box will be removed (nothing is saved until you click “Save word list”).')) return;
    $('words-text').value = DEFAULT_WORDS.join('\n'); dirty.words = true; updateWordCount();
    toast('Default list loaded – remember to save!');
  });
  $('btn-approve-all').addEventListener('click', () => approve(Object.keys(S.suggestions || {})));
  $('btn-delete-game').addEventListener('click', async () => {
    if (!confirm(`Permanently delete game ${S.code} with all its data?`)) return;
    try {
      await S.be.update({ [`games/${S.code}`]: null, [`secrets/${S.code}`]: null });
      location.href = `${location.pathname}?deleted=${encodeURIComponent(S.code)}`;
    } catch (e) { toast('Delete failed: ' + errText(e)); }
  });
}

main();
