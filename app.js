import { createBackend } from './backend.js?v=3';
import { DEFAULT_WORDS } from './words.js?v=3';

const SIZE = 4;
const CELLS = SIZE * SIZE;
const MAX_WORD = 40;
const LINES = (() => {
  const idx = [...Array(SIZE).keys()];
  const L = [];
  for (const r of idx) L.push(idx.map((c) => r * SIZE + c));
  for (const c of idx) L.push(idx.map((r) => r * SIZE + c));
  L.push(idx.map((i) => i * SIZE + i), idx.map((i) => i * SIZE + (SIZE - 1 - i)));
  return L;
})();

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

const S = {
  be: null, uid: null, code: null, hostSecret: null,
  meta: undefined, words: undefined, roster: undefined, suggestions: {}, board: undefined, boards: {}, progress: {}, winner: undefined,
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
const fmtTime = (ms) => new Date(ms).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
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
const errText = (e) => (String(e?.message || e).includes('PERMISSION_DENIED') ? 'Keine Berechtigung' : (e?.message || String(e)));

// ---------- Spiellogik ----------
const wordsArr = () => Object.values(S.words || {}).map((w) => w && w.t).filter(Boolean);
const needed = () => CELLS;
const rule = () => S.meta?.rule || 'line';
function marksSet(m) {
  const s = new Set();
  if (m) for (const k of Object.keys(m)) if (m[k]) s.add(Number(k.slice(1)));
  return s;
}
const myMarks = () => S.progress?.[S.uid] || null;
function findBingo(set, r) {
  if (r === 'full') return set.size >= CELLS ? [...Array(CELLS).keys()] : null;
  return LINES.find((L) => L.every((i) => set.has(i))) || null;
}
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
  if (!code) { show(host !== null ? 'view-hostcreate' : 'view-start'); return; }
  S.code = code;
  S.hostSecret = host || null;
  $('code-badge').textContent = code; $('code-badge').classList.remove('hidden');
  show('view-loading');
  try {
    S.be = await createBackend();
  } catch (e) {
    message('Verbindung fehlgeschlagen', 'Die Datenbank ist nicht erreichbar (' + errText(e) + '). Prüfe die Internetverbindung oder ob das Firmennetz den Dienst blockiert.');
    return;
  }
  S.uid = S.be.uid;
  if (S.be.mode === 'demo') $('demo-banner').classList.remove('hidden');
  if (S.hostSecret) {
    const ok = await enterAsHost(code, S.hostSecret);
    if (!ok) { message('Kein Zugriff', 'Das Passwort passt nicht zu diesem Spielcode, oder der Code ist schon vergeben.'); return; }
  }
  subscribeAll();
  setInterval(tick, 500);
}

async function enterAsHost(code, secret) {
  const be = S.be;
  try { await be.set(`secrets/${code}`, secret); } catch { /* existiert schon */ }
  try { await be.set(`games/${code}/hosts/${S.uid}`, secret); } catch { return false; }
  try {
    const meta = await be.get(`games/${code}/meta`);
    if (!meta) {
      const words = {};
      DEFAULT_WORDS.forEach((t, i) => { words['w' + String(i).padStart(3, '0')] = { t }; });
      await be.update({
        [`games/${code}/meta`]: { title: 'Bullshit-Bingo', status: 'lobby', rule: 'line', createdAt: be.now() },
        [`games/${code}/words`]: words,
      });
    }
  } catch (e) { toast('Spiel konnte nicht angelegt werden: ' + errText(e)); return false; }
  return true;
}

function subscribeAll() {
  const sub = (p, cb) => S.be.sub(p, cb, (e) => toast('Verbindungsfehler: ' + errText(e), 6000));
  sub(`${G()}/meta`, (v) => { S.meta = v; update(); });
  sub(`${G()}/words`, (v) => { S.words = v || {}; update(); });
  sub(`${G()}/roster`, (v) => { S.roster = v || {}; update(); });
  sub(`${G()}/suggestions`, (v) => { S.suggestions = v || {}; update(); });
  sub(`${G()}/winner`, (v) => { S.winner = v; update(); });
  sub(`${G()}/progress`, (v) => { S.progress = v || {}; update(); });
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
    message('Spiel nicht gefunden', `Zum Code ${S.code} gibt es (noch) kein Spiel. Prüfe den Code oder frag die Spielleitung.`);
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
  if (S.generating || (Array.isArray(S.board?.cells) && S.board.cells.length === CELLS) || phase() === 'ended') return;
  const cells = makeCells();
  if (!cells) return;
  S.generating = true;
  try { await S.be.set(`${G()}/boards/${S.uid}/cells`, cells); }
  catch (e) { toast('Board konnte nicht erstellt werden: ' + errText(e)); }
  finally { S.generating = false; }
}

function renderStatus() {
  const ph = phase();
  const main = $('status-main'), subEl = $('status-sub');
  if (ph === 'lobby') {
    const at = S.meta.startAt;
    if (typeof at === 'number') {
      main.textContent = `Start in ${fmtCountdown(at - S.be.now())}`;
      subEl.textContent = `Um ${fmtTime(at)} Uhr wird dein Board eingefroren. Bis dahin kannst du neu mischen.`;
    } else {
      main.textContent = 'Warten auf den Start';
      subEl.textContent = 'Die Spielleitung startet das Spiel. Bis dahin kannst du dein Board neu mischen.';
    }
  } else if (ph === 'running') {
    main.textContent = 'Das Spiel läuft';
    subEl.textContent = 'Tippe auf einen Begriff, sobald er im Meeting fällt.';
  } else if (ph === 'ended') {
    main.textContent = S.winner.uid === S.uid ? 'Du hast gewonnen!' : `${S.winner.name} hat Bingo!`;
    subEl.textContent = `Gewonnen um ${fmtTime(S.winner.at)} Uhr. Für eine neue Runde setzt die Spielleitung das Spiel zurück.`;
  }
}

function renderGame() {
  const ph = phase();
  renderStatus();
  $('rule-text').textContent = rule() === 'full'
    ? 'Bingo hat, wer das ganze Board abgehakt hat.'
    : 'Bingo hat, wer eine volle Reihe, Spalte oder Diagonale hat.';

  const cells = S.board?.cells;
  const note = $('board-note');
  const boardEl = $('board');
  if (Array.isArray(cells) && cells.length === CELLS) {
    const set = marksSet(myMarks());
    const line = findBingo(set, rule());
    renderBoard(boardEl, cells, set, { interactive: ph === 'running', highlight: line, onToggle: toggleMark });
    boardEl.classList.toggle('frozen-preview', ph === 'lobby');
    note.classList.add('hidden');
    $('btn-bingo').classList.toggle('hidden', !(ph === 'running' && line));
  } else {
    boardEl.replaceChildren();
    const have = new Set(wordsArr().map((w) => w.toLowerCase())).size;
    note.textContent = have < needed()
      ? `Die Wortliste ist noch zu kurz (${have} von mindestens ${needed()} Begriffen). Die Spielleitung ergänzt sie gerade.`
      : (ph === 'ended' ? 'Diese Runde ist vorbei.' : 'Dein Board wird erstellt …');
    note.classList.remove('hidden');
    $('btn-bingo').classList.add('hidden');
  }
  $('btn-shuffle').classList.toggle('hidden', ph !== 'lobby' || !Array.isArray(cells));
  $('btn-show-winner').classList.toggle('hidden', !(S.winner && S.closedWinner === winnerKey()));

  // Spielstand aller Mitspieler
  $('players-title').textContent = `Spielstand (${Object.keys(S.roster || {}).length})`;
  $('players').replaceChildren(...progressItems(false));

  // eigene Vorschläge
  const mine = Object.values(S.suggestions || {}).filter((s) => s.by === S.uid);
  $('my-suggestions').replaceChildren(...mine.map((s) => el('li', { text: `„${s.t}“ wartet auf Freigabe` })));
}

async function toggleMark(i) {
  if (phase() !== 'running') return;
  const key = 'm' + i;
  const on = !!myMarks()?.[key];
  try { await S.be.set(`${G()}/progress/${S.uid}/${key}`, on ? null : true); }
  catch (e) { toast('Konnte nicht speichern: ' + errText(e)); }
}

async function claimBingo() {
  const cells = S.board?.cells; const set = marksSet(myMarks());
  const line = findBingo(set, rule());
  if (!line || phase() !== 'running') return;
  $('btn-bingo').disabled = true;
  const entry = { uid: S.uid, name: S.roster[S.uid]?.name || 'Unbekannt', at: S.be.now(), cells, marks: myMarks() || {}, line };
  try {
    const ok = await S.be.transaction(`${G()}/winner`, (cur) => (cur ? undefined : entry));
    if (!ok) toast('Knapp! Jemand war schneller.');
  } catch (e) {
    toast('Bingo konnte nicht gemeldet werden: ' + errText(e));
  } finally { $('btn-bingo').disabled = false; }
}

// Mini-Boards: wer hat wie viele Felder? (nur Positionen, keine Begriffe)
function progressItems(forHost) {
  const rows = Object.entries(S.roster || {}).map(([id, p]) => {
    const set = marksSet(S.progress?.[id]);
    return { id, p, set, n: set.size, line: !!findBingo(set, rule()) };
  });
  rows.sort((a, b) => b.n - a.n || (a.p.at || 0) - (b.p.at || 0));
  if (!rows.length) return [el('li', { class: 'empty', text: 'Noch niemand da.' })];
  const best = rows[0].n;
  return rows.map(({ id, p, set, n, line }) => {
    const mini = el('span', { class: 'mini', 'aria-hidden': 'true' });
    for (let i = 0; i < CELLS; i++) mini.append(el('span', { class: set.has(i) ? 'on' : '' }));
    const isMe = id === S.uid && !forHost;
    let tag = '';
    if (line) tag = 'Bingo-Linie!';
    else if (n > 0 && n === best) tag = 'Führt';
    const info = el('span', { class: 'who' },
      el('span', { class: 'pname', text: p.name + (isMe ? ' (du)' : '') }),
      el('span', { class: 'meta', text: `${n}/${CELLS}` + (tag ? ` · ${tag}` : '') + (forHost && !S.boards?.[id]?.cells ? ' · noch kein Board' : '') }));
    const li = el('li', { class: 'prog' + (isMe ? ' me' : ''), 'aria-label': `${p.name}: ${n} von ${CELLS} Feldern${tag ? ', ' + tag : ''}` }, mini, info);
    if (forHost) li.append(el('span', { class: 'btns' }, el('button', { class: 'btn secondary', type: 'button', text: 'Entfernen', onclick: () => removePlayer(id, p.name) })));
    return li;
  });
}

// ---------- Sieger ----------
const winnerKey = () => (S.winner ? `${S.winner.uid}:${S.winner.at}` : null);
function renderWinner() {
  const w = S.winner; const ov = $('winner-overlay');
  const key = winnerKey();
  if (!w || S.closedWinner === key) { ov.classList.add('hidden'); return; }
  const wasHidden = ov.classList.contains('hidden');
  ov.classList.remove('hidden');
  $('winner-name').textContent = w.uid === S.uid && !S.hostSecret ? 'Du hast gewonnen!' : `${w.name} hat Bingo!`;
  $('winner-time').textContent = `Gemeldet um ${fmtTime(w.at)} Uhr. Die markierte Linie ist die Bingo-Linie.`;
  renderBoard($('winner-board'), w.cells || [], marksSet(w.marks), { highlight: w.line });
  if (wasHidden) $('btn-close-winner').focus();
}

// ---------- Spielleitung ----------
const dirty = { words: false, settings: false, start: false };

function renderHostStatus() {
  const ph = phase();
  const at = S.meta.startAt;
  const n = Object.keys(S.roster || {}).length;
  let main = '', sub = '';
  if (ph === 'lobby') {
    main = typeof at === 'number' ? `Lobby – Start in ${fmtCountdown(at - S.be.now())}` : 'Lobby – noch keine Startzeit';
    sub = typeof at === 'number' ? `Start um ${fmtTime(at)} Uhr. ` : '';
    sub += `${n} Spieler dabei. Die Boards können noch neu gemischt werden.`;
  } else if (ph === 'running') {
    main = 'Spiel läuft – Boards sind eingefroren';
    sub = `${n} Spieler dabei.`;
  } else if (ph === 'ended') {
    main = `Beendet – ${S.winner.name} hat Bingo`;
    sub = `Um ${fmtTime(S.winner.at)} Uhr. „Neue Runde“ setzt alles zurück, die Spieler bleiben angemeldet.`;
  }
  $('host-status').textContent = main;
  $('host-status-sub').textContent = sub;
}

function renderHost() {
  const ph = phase();
  renderHostStatus();
  $('btn-reshuffle-all').disabled = ph !== 'lobby';
  $('btn-start-now').disabled = ph !== 'lobby';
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
  }

  // Spieler
  $('host-players-title').textContent = `Spieler (${Object.keys(S.roster || {}).length})`;
  $('host-players').replaceChildren(...progressItems(true));

  // Vorschläge
  const sugg = Object.entries(S.suggestions || {});
  $('host-suggestions').replaceChildren(...(sugg.length ? sugg.map(([sid, s]) => el('li', {},
    el('span', {}, el('strong', { text: s.t }), el('span', { class: 'meta', text: `  von ${s.name || '?'}` })),
    el('span', { class: 'btns' },
      el('button', { class: 'btn', type: 'button', text: 'Übernehmen', onclick: () => approve([sid]) }),
      el('button', { class: 'btn secondary', type: 'button', text: 'Ablehnen', onclick: () => rejectSugg(sid) })),
  )) : [el('li', { text: 'Keine offenen Vorschläge.' })]));
  $('btn-approve-all').classList.toggle('hidden', sugg.length < 2);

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
  $('word-count').textContent = `${n} Begriffe${n < needed() ? ` – mindestens ${needed()} nötig!` : (n < 40 ? ' – mit 40+ werden die Boards unterschiedlicher.' : '')}`;
}

async function hostUpdate(obj, okMsg) {
  try { await S.be.update(obj); if (okMsg) toast(okMsg); return true; }
  catch (e) { toast('Fehler: ' + errText(e)); return false; }
}

async function saveWords() {
  const list = parseWordsText();
  if (list.length < needed() && !confirm(`Nur ${list.length} Begriffe – für ein Board braucht es ${needed()}. Trotzdem speichern?`)) return;
  const words = {};
  list.forEach((t, i) => { words['w' + String(i).padStart(3, '0')] = { t }; });
  if (await hostUpdate({ [`${G()}/words`]: words }, 'Wortliste gespeichert.')) dirty.words = false;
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
  await hostUpdate(obj, ids.length > 1 ? 'Vorschläge übernommen.' : 'Übernommen.');
}
const rejectSugg = (sid) => hostUpdate({ [`${G()}/suggestions/${sid}`]: null });

async function removePlayer(id, name) {
  if (!confirm(`${name} aus dem Spiel entfernen?`)) return;
  await hostUpdate({ [`${G()}/roster/${id}`]: null, [`${G()}/boards/${id}`]: null, [`${G()}/progress/${id}`]: null }, `${name} entfernt.`);
}

// ---------- Ereignisse ----------
function wireStatic() {
  $('form-code').addEventListener('submit', (e) => {
    e.preventDefault();
    const c = normCode($('input-code').value);
    if (c.length < 3) return toast('Der Code hat mindestens 3 Zeichen.');
    location.search = '?g=' + encodeURIComponent(c);
  });
  $('form-host').addEventListener('submit', (e) => {
    e.preventDefault();
    const c = normCode($('host-code').value); const pw = $('host-pw').value;
    if (c.length < 3) return toast('Der Spielcode hat mindestens 3 Zeichen (nur Buchstaben und Ziffern).');
    if (pw.length < 4) return toast('Das Passwort hat mindestens 4 Zeichen.');
    location.search = `?g=${encodeURIComponent(c)}&host=${encodeURIComponent(pw)}`;
  });
  $('form-join').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('input-name').value.replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!name) return;
    localStorage.setItem('bingo-name', name);
    try { await S.be.set(`${G()}/roster/${S.uid}`, { name, at: S.be.now() }); }
    catch (err) { toast('Beitreten fehlgeschlagen: ' + errText(err)); }
  });
  $('btn-shuffle').addEventListener('click', async () => {
    if (phase() !== 'lobby') return;
    const cells = makeCells();
    if (!cells) return toast('Zu wenige Begriffe zum Mischen.');
    try { await S.be.set(`${G()}/boards/${S.uid}/cells`, cells); }
    catch (err) { toast('Mischen nicht mehr möglich: ' + errText(err)); }
  });
  $('btn-bingo').addEventListener('click', claimBingo);
  $('form-suggest').addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = cleanWord($('input-suggest').value);
    if (t.length < 2) return;
    if (wordsArr().some((w) => w.toLowerCase() === t.toLowerCase())) { toast('Den Begriff gibt es schon.'); return; }
    try {
      await S.be.set(`${G()}/suggestions/${S.be.newKey(`${G()}/suggestions`)}`, { t, by: S.uid, name: S.roster?.[S.uid]?.name || '' });
      $('input-suggest').value = '';
      toast('Danke! Dein Vorschlag ist bei der Spielleitung.');
    } catch (err) { toast('Vorschlag fehlgeschlagen: ' + errText(err)); }
  });
  $('btn-close-winner').addEventListener('click', () => { S.closedWinner = winnerKey(); update(); });
  $('btn-show-winner').addEventListener('click', () => { S.closedWinner = null; update(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('winner-overlay').classList.contains('hidden')) $('btn-close-winner').click(); });

  // Spielleitung
  $('host-start').addEventListener('input', () => { dirty.start = true; });
  $('btn-set-start').addEventListener('click', async () => {
    const v = $('host-start').value;
    if (!v) return toast('Bitte zuerst Datum und Uhrzeit wählen.');
    const ms = new Date(v).getTime();
    if (!(ms > S.be.now())) return toast('Die Startzeit liegt in der Vergangenheit.');
    if (await hostUpdate({ [`${G()}/meta/startAt`]: ms }, `Start um ${fmtTime(ms)} Uhr gesetzt.`)) dirty.start = false;
  });
  $('btn-clear-start').addEventListener('click', async () => {
    if (await hostUpdate({ [`${G()}/meta/startAt`]: null }, 'Startzeit entfernt.')) dirty.start = false;
  });
  $('btn-start-now').addEventListener('click', () => {
    if (!confirm('Spiel jetzt starten? Alle Boards werden eingefroren.')) return;
    hostUpdate({ [`${G()}/meta/status`]: 'running', [`${G()}/meta/startAt`]: S.be.now() }, 'Das Spiel läuft.');
  });
  $('btn-reshuffle-all').addEventListener('click', () => {
    if (!confirm('Alle Boards neu mischen?')) return;
    hostUpdate({ [`${G()}/boards`]: null, [`${G()}/progress`]: null }, 'Alle Boards werden neu gemischt.');
  });
  $('btn-new-round').addEventListener('click', () => {
    if (!confirm('Neue Runde starten? Sieger, Boards und Startzeit werden zurückgesetzt. Die Spieler bleiben angemeldet.')) return;
    S.closedWinner = null; dirty.start = false;
    hostUpdate({
      [`${G()}/meta/status`]: 'lobby', [`${G()}/meta/startAt`]: null,
      [`${G()}/boards`]: null, [`${G()}/progress`]: null, [`${G()}/winner`]: null,
    }, 'Neue Runde: Lobby ist offen.');
  });
  $('btn-copy-link').addEventListener('click', async () => {
    const v = $('player-link').value;
    try { await navigator.clipboard.writeText(v); toast('Link kopiert.'); }
    catch { $('player-link').select(); toast('Bitte mit Strg+C kopieren.'); }
  });
  for (const id of ['set-title', 'set-rule']) $(id).addEventListener('input', () => { dirty.settings = true; });
  $('form-settings').addEventListener('submit', async (e) => {
    e.preventDefault();
    const obj = {
      [`${G()}/meta/title`]: $('set-title').value.trim().slice(0, 60) || 'Bullshit-Bingo',
      [`${G()}/meta/rule`]: $('set-rule').value === 'full' ? 'full' : 'line',
    };
    if (await hostUpdate(obj, 'Einstellungen gespeichert.')) dirty.settings = false;
  });
  $('words-text').addEventListener('input', () => { dirty.words = true; updateWordCount(); });
  $('btn-save-words').addEventListener('click', saveWords);
  $('btn-add-defaults').addEventListener('click', () => {
    const cur = parseWordsText(); const have = new Set(cur.map((w) => w.toLowerCase()));
    const add = DEFAULT_WORDS.filter((w) => !have.has(w.toLowerCase()));
    if (!add.length) return toast('Alle Standardbegriffe sind schon drin.');
    $('words-text').value = [...cur, ...add].join('\n'); dirty.words = true; updateWordCount();
    toast(`${add.length} Begriffe ergänzt – noch speichern!`);
  });
  $('btn-approve-all').addEventListener('click', () => approve(Object.keys(S.suggestions || {})));
  $('btn-delete-game').addEventListener('click', async () => {
    if (!confirm(`Spiel ${S.code} mit allen Daten endgültig löschen?`)) return;
    try {
      await S.be.update({ [`games/${S.code}`]: null, [`secrets/${S.code}`]: null });
      location.href = location.pathname;
    } catch (e) { toast('Löschen fehlgeschlagen: ' + errText(e)); }
  });
}

main();
