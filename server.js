// RingCache backend: distributed cache simulator with consistent hashing + LRU nodes
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');

const app = express();

app.use(cors(), express.json());

// Save the whole cluster to data.json after every change (POST / PUT / DELETE)
const FILE = __dirname + '/data.json';

function save() {
  try {
    fs.writeFileSync(FILE, JSON.stringify({ vnodes, colorCounter, nodes: [...nodes.values()].map(n => ({ id: n.id, cap: n.cap, color: n.color, keys: [...n.lru.m.entries()] })) }));
  } catch (e) { console.error('save failed', e.message); }
}

function restore() {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    vnodes = d.vnodes; colorCounter = d.colorCounter;
    d.nodes.forEach(n => { const lru = new LRU(n.cap); lru.m = new Map(n.keys); nodes.set(n.id, { id: n.id, cap: n.cap, color: n.color, lru }); });
    return nodes.size > 0;
  } catch (e) { return false; }
}


app.use((req, res, next) => { res.on('finish', () => { if (req.method !== 'GET') save(); }); next(); });

const hash = s => crypto.createHash('md5').update(String(s)).digest().readUInt32BE(0); // 0..2^32-1
const SPACE = 2 ** 32;

class LRU {
  constructor(cap) { this.cap = cap; this.m = new Map(); this.hits = 0; this.misses = 0; }
  get(k) {
    const e = this.m.get(k);
    if (!e || (e.exp && e.exp < Date.now())) { this.m.delete(k); this.misses++; return null; }
    this.m.delete(k); this.m.set(k, e); this.hits++; return e;
  }
  set(k, val, ttl) {
    this.m.delete(k);
    this.m.set(k, { val, exp: ttl ? Date.now() + ttl * 1000 : 0 });
    if (this.m.size > this.cap) this.m.delete(this.m.keys().next().value); // evict least recently used
  }
}

const nodes = new Map(); // id -> {id, cap, color, lru}
let vnodes = 28, ring = [], colorCounter = 0;

function rebuild() {
  ring = [];
  for (const n of nodes.values())
    for (let i = 0; i < vnodes; i++) ring.push({ pos: hash(`${n.id}#${i}`), node: n.id, v: `${n.id}#${i}` });
  ring.sort((a, b) => a.pos - b.pos);
}


function ownerOf(key) {
  if (!ring.length) return null;
  const h = hash(key);
  let lo = 0, hi = ring.length; // first vnode clockwise with pos >= h
  while (lo < hi) { const mid = (lo + hi) >> 1; ring[mid].pos < h ? lo = mid + 1 : hi = mid; }
  return ring[lo % ring.length];
}
const allKeys = () => [].concat(...[...nodes.values()].map(n => [...n.lru.m.keys()]));
const moduloOwner = (key, ids) => ids[hash(key) % ids.length];

// Re-home keys after topology change and build the rebalance report
function rebalance(label, mutate) {
  const keys = allKeys();
  const ids0 = [...nodes.keys()].sort();
  const before = {}, entries = {};
  nodes.forEach(n => { before[n.id] = n.lru.m.size; n.lru.m.forEach((e, k) => entries[k] = e); });
  const oldOwner = {};
  nodes.forEach(n => n.lru.m.forEach((_, k) => oldOwner[k] = n.id));
  mutate(); rebuild();
  nodes.forEach(n => n.lru.m.clear());
  const moved = [];
  for (const k of keys) {
    const o = ownerOf(k); if (!o) continue;
    nodes.get(o.node).lru.set(k, entries[k].val, 0); nodes.get(o.node).lru.m.get(k).exp = entries[k].exp;
    if (oldOwner[k] !== o.node) moved.push({ key: k, from: oldOwner[k], to: o.node });
  }
  const ids1 = [...nodes.keys()].sort();
  const modMoved = ids0.length && ids1.length ? keys.filter(k => moduloOwner(k, ids0) !== moduloOwner(k, ids1)).length : 0;
  const after = {}; nodes.forEach(n => after[n.id] = n.lru.m.size);
  const total = keys.length;
  return {
    label, keys_before: total, keys_moved: moved.length,
    moved_pct: total ? +(moved.length / total * 100).toFixed(2) : 0,
    modulo_pct: total ? +(modMoved / total * 100).toFixed(2) : 0,
    per_node: [...new Set([...Object.keys(before), ...Object.keys(after)])].map(id => ({ id, before: before[id] ?? 0, after: after[id] ?? 0 })),
    samples: moved.slice(0, 20)
  };
}

function cv(counts) {
  if (!counts.length) return 0;
  const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
  if (!mean) return 0;
  return +(Math.sqrt(counts.reduce((a, b) => a + (b - mean) ** 2, 0) / counts.length) / mean * 100).toFixed(2);
}

app.get('/api/state', (req, res) => {
  const list = [...nodes.values()].map(n => ({ id: n.id, cap: n.cap, color: n.color, keys: n.lru.m.size, hits: n.lru.hits, misses: n.lru.misses }));
  const sample = [];
  nodes.forEach(n => { let i = 0; for (const k of n.lru.m.keys()) { if (i++ > 80) break; sample.push({ key: k, angle: hash(k) / SPACE * 360, node: n.id }); } });
  const hits = list.reduce((a, n) => a + n.hits, 0), misses = list.reduce((a, n) => a + n.misses, 0);
  res.json({
    nodes: list, vnodes, ring: ring.map(r => ({ angle: r.pos / SPACE * 360, node: r.node })), sample,
    total_keys: list.reduce((a, n) => a + n.keys, 0), cv: cv(list.map(n => n.keys)),
    hit_ratio: hits + misses ? +(hits / (hits + misses) * 100).toFixed(1) : null
  });
});

app.post('/api/nodes', (req, res) => {
  let n = 1; while (nodes.has(`Server-${n}`)) n++;

  const id = (req.body.id || `Server-${n}`).trim();

  if (nodes.has(id)) return res.status(409).json({ error: `${id} already exists` });
  const cap = Math.max(10, +req.body.cap || 500);
  
  res.json(rebalance(`add ${id}`, () => nodes.set(id, { id, cap, color: colorCounter++ % 8, lru: new LRU(cap) })));
});

app.delete('/api/nodes/:id', (req, res) => {
  if (!nodes.has(req.params.id)) return res.status(404).json({ error: 'Node not found' });
  res.json(rebalance(`remove ${req.params.id}`, () => nodes.delete(req.params.id)));
});

app.post('/api/config', (req, res) => {
  const v = Math.min(200, Math.max(1, +req.body.vnodes || 28));
  res.json(rebalance(`vnodes → ${v}`, () => { vnodes = v; }));
});

app.post('/api/keys/bulk', (req, res) => {
  if (!ring.length) return res.status(400).json({ error: 'Add a server first' });
  const n = Math.min(2000, +req.body.count || 20);
  for (let i = 0; i < n; i++) {
    const k = `user:${crypto.randomBytes(3).toString('hex')}${i}`;
    nodes.get(ownerOf(k).node).lru.set(k, 'v-' + k, 0);
  }
  res.json({ added: n });
});
app.delete('/api/keys', (req, res) => { nodes.forEach(n => n.lru.m.clear()); res.json({ ok: true }); });

app.get('/api/lookup', (req, res) => {
  const key = String(req.query.key || '').trim();
  if (!key) return res.status(400).json({ error: 'Enter a key' });
  const o = ownerOf(key);
  if (!o) return res.status(400).json({ error: 'No servers yet. Add one to build the ring.' });
  const t = process.hrtime.bigint();
  const e = nodes.get(o.node).lru.get(key);
  const ms = +(Number(process.hrtime.bigint() - t) / 1e6).toFixed(3);
  const h = hash(key);
  res.json({ key, hash_hex: h.toString(16).padStart(8, '0'), hash_dec: h, angle: +(h / SPACE * 360).toFixed(2), owner: o.node, vnode: o.v, status: e ? 'HIT' : 'MISS', value: e ? e.val : null, latency_ms: ms });
});

app.put('/api/cache/:key', (req, res) => {
  const o = ownerOf(req.params.key);
  if (!o) return res.status(400).json({ error: 'No servers yet' });
  nodes.get(o.node).lru.set(req.params.key, req.body.value ?? 'value', +req.body.ttl || 0);
  res.json({ owner: o.node, vnode: o.v, angle: hash(req.params.key) / SPACE * 360 });
});
app.delete('/api/cache/:key', (req, res) => {
  const o = ownerOf(req.params.key);

  res.json({ deleted: !!(o && nodes.get(o.node).lru.m.delete(req.params.key)) });
});

// Ring vs modulo on synthetic keys
app.get('/api/compare', (req, res) => {
  const K = Math.min(100000, +req.query.keys || 10000), from = +req.query.from || 4, to = +req.query.to || 5;
  const mk = n => { const r = []; for (let i = 0; i < n; i++) for (let j = 0; j < vnodes; j++) r.push({ pos: hash(`n${i}#${j}`), n: i }); return r.sort((a, b) => a.pos - b.pos); };
  const own = (r, h) => { let lo = 0, hi = r.length; while (lo < hi) { const m = (lo + hi) >> 1; r[m].pos < h ? lo = m + 1 : hi = m; } return r[lo % r.length].n; };
  const A = mk(from), B = mk(to); let ring_m = 0, mod_m = 0;
  for (let i = 0; i < K; i++) { const h = hash('k' + i); if (own(A, h) !== own(B, h)) ring_m++; if (h % from !== h % to) mod_m++; }
  res.json({ keys: K, from, to, ring_pct: +(ring_m / K * 100).toFixed(1), modulo_pct: +(mod_m / K * 100).toFixed(1), ideal_pct: +(Math.abs(to - from) / Math.max(to, from) * 100).toFixed(1) });
});

if (!restore()) ['Server-1', 'Server-2', 'Server-3'].forEach(id => nodes.set(id, { id, cap: 500, color: colorCounter++ % 8, lru: new LRU(500) }));
rebuild();

app.listen(4000, (err) => console.log('RingCache API on http://localhost:4000'));