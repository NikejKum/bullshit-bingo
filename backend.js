// Datenanbindung: Firebase Realtime Database oder lokaler Demo-Modus.
// Beide bieten dieselbe kleine Schnittstelle:
//   uid, mode, now(), sub(path, cb, onErr) -> unsubscribe, get(path), set(path, value),
//   update({ 'a/b': v, ... }), newKey(path), transaction(path, fn) -> committed (bool)
import { firebaseConfig } from './firebase-config.js?v=8';

const FB_VERSION = '10.12.2';

export async function createBackend() {
  if (firebaseConfig && firebaseConfig.apiKey) return firebaseBackend(firebaseConfig);
  return demoBackend();
}

async function firebaseBackend(cfg) {
  const base = `https://www.gstatic.com/firebasejs/${FB_VERSION}/`;
  const [appM, authM, dbM] = await Promise.all([
    import(base + 'firebase-app.js'),
    import(base + 'firebase-auth.js'),
    import(base + 'firebase-database.js'),
  ]);
  const app = appM.initializeApp(cfg);
  const auth = authM.getAuth(app);
  await auth.authStateReady();
  if (!auth.currentUser) await authM.signInAnonymously(auth);
  const db = dbM.getDatabase(app);
  let offset = 0;
  dbM.onValue(dbM.ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });
  const r = (p) => dbM.ref(db, p);
  return {
    mode: 'firebase',
    uid: auth.currentUser.uid,
    now: () => Date.now() + offset,
    sub: (p, cb, onErr) => dbM.onValue(r(p), (s) => cb(s.val()), (e) => onErr && onErr(e)),
    get: async (p) => (await dbM.get(r(p))).val(),
    set: (p, v) => dbM.set(r(p), v),
    update: (obj) => dbM.update(dbM.ref(db), obj),
    newKey: (p) => dbM.push(r(p)).key,
    transaction: async (p, fn) => (await dbM.runTransaction(r(p), fn, { applyLocally: false })).committed,
  };
}

// ---------- Demo-Modus (ohne Server, nur dieser Browser) ----------
function demoBackend() {
  const KEY = 'bingo-demo-db';
  let uid = sessionStorage.getItem('bingo-demo-uid');
  if (!uid) {
    uid = 'demo-' + Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('bingo-demo-uid', uid);
  }
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
  let tree = load();
  const subs = new Set();
  let bc = null;
  try { bc = new BroadcastChannel('bingo-demo'); bc.onmessage = () => { tree = load(); notify(); }; } catch { /* egal */ }
  window.addEventListener('storage', (e) => { if (e.key === KEY) { tree = load(); notify(); } });

  const parts = (p) => p.split('/').filter(Boolean);
  const getAt = (p) => {
    let n = tree;
    for (const k of parts(p)) { if (n == null || typeof n !== 'object') return null; n = n[k]; }
    return n === undefined ? null : n;
  };
  const clean = (v) => {
    if (v == null) return null;
    if (typeof v === 'object') {
      if (v['.sv'] === 'timestamp') return Date.now();
      if (Array.isArray(v)) return v.map(clean);
      const o = {};
      for (const k of Object.keys(v)) { const c = clean(v[k]); if (c != null) o[k] = c; }
      return Object.keys(o).length ? o : null;
    }
    return v;
  };
  const setIn = (node, ks, v) => {
    if (!ks.length) return clean(v);
    const n = node && typeof node === 'object' && !Array.isArray(node) ? { ...node } : (Array.isArray(node) ? { ...node } : {});
    const child = setIn(n[ks[0]], ks.slice(1), v);
    if (child == null) delete n[ks[0]]; else n[ks[0]] = child;
    return Object.keys(n).length ? n : null;
  };
  const commit = () => {
    localStorage.setItem(KEY, JSON.stringify(tree));
    if (bc) bc.postMessage('changed');
    notify();
  };
  function notify() {
    for (const s of subs) {
      const v = getAt(s.path);
      const j = JSON.stringify(v);
      if (j !== s.last) { s.last = j; s.cb(v == null ? null : JSON.parse(j)); }
    }
  }
  // Nachbildung der zwei Regeln, die für die Spielleitung wichtig sind
  const check = (p, v) => {
    const k = parts(p);
    if (k[0] === 'secrets' && k.length === 2 && getAt(p) != null && v != null) throw new Error('PERMISSION_DENIED');
    if (k[0] === 'games' && k[2] === 'hosts' && k.length === 4 && v !== getAt('secrets/' + k[1])) throw new Error('PERMISSION_DENIED');
  };
  let seq = 0;
  return {
    mode: 'demo',
    uid,
    now: () => Date.now(),
    sub: (path, cb) => {
      const s = { path, cb, last: undefined };
      subs.add(s);
      queueMicrotask(() => { const v = getAt(path); s.last = JSON.stringify(v); cb(v); });
      return () => subs.delete(s);
    },
    get: async (p) => getAt(p),
    set: async (p, v) => { check(p, v); tree = setIn(tree, parts(p), v); commit(); },
    update: async (obj) => {
      for (const [p, v] of Object.entries(obj)) check(p, v);
      for (const [p, v] of Object.entries(obj)) tree = setIn(tree, parts(p), v);
      commit();
    },
    newKey: () => Date.now().toString(36) + (seq++).toString(36).padStart(3, '0') + Math.random().toString(36).slice(2, 6),
    transaction: async (p, fn) => {
      tree = load() ?? tree;
      const res = fn(getAt(p));
      if (res === undefined) return false;
      tree = setIn(tree, parts(p), res); commit();
      return true;
    },
  };
}
