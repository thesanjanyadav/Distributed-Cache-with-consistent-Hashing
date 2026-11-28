const API = "http://localhost:4000/api";

const $ = (id) => document.getElementById(id),
  modal = $("modal");
let S = null,
  marker = null;
const col = (i) => `var(--c${i})`;
let DEMO = false;
const H = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
};
const SP = 4294967296,
  L = { nodes: new Map(), vn: 28, ring: [], cc: 0 };
const Lrebuild = () => {
  L.ring = [];
  L.nodes.forEach((n) => {
    for (let i = 0; i < L.vn; i++)
      L.ring.push({ pos: H(n.id + "#" + i), node: n.id, v: n.id + "#" + i });
  });
  L.ring.sort((a, b) => a.pos - b.pos);
};
const Lown = (k, ring = L.ring) => {
  if (!ring.length) return null;
  const h = H(k);
  let lo = 0,
    hi = ring.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    ring[m].pos < h ? (lo = m + 1) : (hi = m);
  }
  return ring[lo % ring.length];
};
const Ladd = (id, cap = 500) =>
  L.nodes.set(id, {
    id,
    cap,
    color: L.cc++ % 8,
    m: new Map(),
    hits: 0,
    miss: 0,
  });
const Lput = (n, k, e) => {
  n.m.delete(k);
  n.m.set(k, e);
  if (n.m.size > n.cap) n.m.delete(n.m.keys().next().value);
};
function Lreb(label, mut) {
  const keys = [],
    old = {},
    ent = {},
    before = {},
    after = {};
  L.nodes.forEach((n) => {
    before[n.id] = n.m.size;
    n.m.forEach((e, k) => {
      keys.push(k);
      old[k] = n.id;
      ent[k] = e;
    });
  });
  const ids0 = [...L.nodes.keys()].sort();
  mut();
  Lrebuild();
  L.nodes.forEach((n) => n.m.clear());
  const moved = [];
  keys.forEach((k) => {
    const o = Lown(k);
    if (!o) return;
    Lput(L.nodes.get(o.node), k, ent[k]);
    if (old[k] !== o.node) moved.push({ key: k, from: old[k], to: o.node });
  });
  const ids1 = [...L.nodes.keys()].sort(),
    T = keys.length;
  const mod =
    ids0.length && ids1.length
      ? keys.filter(
          (k) => ids0[H(k) % ids0.length] !== ids1[H(k) % ids1.length],
        ).length
      : 0;
  L.nodes.forEach((n) => (after[n.id] = n.m.size));
  return {
    label,
    keys_before: T,
    keys_moved: moved.length,
    moved_pct: T ? +((moved.length / T) * 100).toFixed(2) : 0,
    modulo_pct: T ? +((mod / T) * 100).toFixed(2) : 0,
    per_node: [...new Set([...Object.keys(before), ...Object.keys(after)])].map(
      (id) => ({ id, before: before[id] ?? 0, after: after[id] ?? 0 }),
    ),
    samples: moved.slice(0, 20),
  };
}
function local(p, o) {
  const [path, qs] = p.split("?"),
    q = new URLSearchParams(qs || ""),
    b = o.body || {},
    m = o.method || "GET",
    E = (t) => {
      throw new Error(t);
    };
  if (path === "/state") {
    const list = [...L.nodes.values()].map((n) => ({
        id: n.id,
        cap: n.cap,
        color: n.color,
        keys: n.m.size,
        hits: n.hits,
        misses: n.miss,
      })),
      sample = [];
    L.nodes.forEach((n) => {
      let i = 0;
      for (const k of n.m.keys()) {
        if (i++ > 80) break;
        sample.push({ key: k, angle: (H(k) / SP) * 360, node: n.id });
      }
    });
    const c = list.map((n) => n.keys),
      tot = c.reduce((a, x) => a + x, 0),
      mean = tot / (c.length || 1),
      hi = list.reduce((a, n) => a + n.hits, 0),
      mi = list.reduce((a, n) => a + n.misses, 0);
    return {
      nodes: list,
      vnodes: L.vn,
      ring: L.ring.map((r) => ({ angle: (r.pos / SP) * 360, node: r.node })),
      sample,
      total_keys: tot,
      cv: mean
        ? +(
            (Math.sqrt(c.reduce((a, x) => a + (x - mean) ** 2, 0) / c.length) /
              mean) *
            100
          ).toFixed(2)
        : 0,
      hit_ratio: hi + mi ? +((hi / (hi + mi)) * 100).toFixed(1) : null,
    };
  }
  if (path === "/nodes" && m === "POST") {
    let i = 1;
    while (L.nodes.has("Server-" + i)) i++;
    const id = (b.id || "Server-" + i).trim();
    if (L.nodes.has(id)) E(id + " already exists");
    return Lreb("add " + id, () => Ladd(id, +b.cap || 500));
  }
  if (path.startsWith("/nodes/") && m === "DELETE") {
    const id = decodeURIComponent(path.slice(7));
    if (!L.nodes.has(id)) E("Node not found");
    return Lreb("remove " + id, () => L.nodes.delete(id));
  }
  if (path === "/config") {
    const v = Math.min(200, Math.max(1, +b.vnodes || 28));
    return Lreb("vnodes → " + v, () => {
      L.vn = v;
    });
  }
  if (path === "/keys/bulk") {
    if (!L.ring.length) E("Add a server first");
    const n = +b.count || 20;
    for (let i = 0; i < n; i++) {
      const k = "user:" + Math.random().toString(16).slice(2, 8) + i;
      Lput(L.nodes.get(Lown(k).node), k, { val: "v-" + k, exp: 0 });
    }
    return { added: n };
  }
  if (path === "/keys" && m === "DELETE") {
    L.nodes.forEach((n) => n.m.clear());
    return { ok: true };
  }
  if (path === "/lookup") {
    const key = (q.get("key") || "").trim();
    if (!key) E("Enter a key");
    const o = Lown(key);
    if (!o) E("No servers yet. Add one to build the ring.");
    const n = L.nodes.get(o.node),
      t0 = performance.now();
    let e = n.m.get(key);
    if (e && e.exp && e.exp < Date.now()) {
      n.m.delete(key);
      e = null;
    }
    if (e) {
      n.hits++;
      n.m.delete(key);
      n.m.set(key, e);
    } else n.miss++;
    const h = H(key);
    return {
      key,
      hash_hex: h.toString(16).padStart(8, "0"),
      hash_dec: h,
      angle: +((h / SP) * 360).toFixed(2),
      owner: o.node,
      vnode: o.v,
      status: e ? "HIT" : "MISS",
      value: e ? e.val : null,
      latency_ms: +(performance.now() - t0).toFixed(3),
    };
  }
  if (path.startsWith("/cache/")) {
    const k = decodeURIComponent(path.slice(7)),
      o = Lown(k);
    if (!o) E("No servers yet");
    const n = L.nodes.get(o.node);
    if (m === "PUT") {
      Lput(n, k, {
        val: b.value || "value",
        exp: +b.ttl ? Date.now() + b.ttl * 1000 : 0,
      });
      return { owner: o.node, vnode: o.v, angle: (H(k) / SP) * 360 };
    }
    return { deleted: n.m.delete(k) };
  }
  if (path === "/compare") {
    const K = Math.min(100000, +q.get("keys") || 10000),
      f = +q.get("from") || 4,
      t = +q.get("to") || 5;
    const mk = (n) => {
      const r = [];
      for (let i = 0; i < n; i++)
        for (let j = 0; j < L.vn; j++)
          r.push({ pos: H("n" + i + "#" + j), node: i });
      return r.sort((a, b) => a.pos - b.pos);
    };
    const A = mk(f),
      B = mk(t);
    let rm = 0,
      mm = 0;
    for (let i = 0; i < K; i++) {
      const k = "k" + i,
        h = H(k);
      if (Lown(k, A).node !== Lown(k, B).node) rm++;
      if (h % f !== h % t) mm++;
    }
    return {
      keys: K,
      from: f,
      to: t,
      ring_pct: +((rm / K) * 100).toFixed(1),
      modulo_pct: +((mm / K) * 100).toFixed(1),
      ideal_pct: +((Math.abs(t - f) / Math.max(t, f)) * 100).toFixed(1),
    };
  }
  E("Unknown request");
}
const SAVE_KEY = "ringcache-state-v1";
function Lsave() {
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        vn: L.vn,
        cc: L.cc,
        nodes: [...L.nodes.values()].map((n) => ({
          id: n.id,
          cap: n.cap,
          color: n.color,
          hits: n.hits,
          miss: n.miss,
          keys: [...n.m.entries()],
        })),
      }),
    );
  } catch (e) {}
}
function Lload() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!d) return false;
    L.vn = d.vn;
    L.cc = d.cc;
    L.nodes.clear();
    d.nodes.forEach((n) =>
      L.nodes.set(n.id, {
        id: n.id,
        cap: n.cap,
        color: n.color,
        hits: n.hits,
        miss: n.miss,
        m: new Map(n.keys),
      }),
    );
    Lrebuild();
    return true;
  } catch (e) {
    return false;
  }
}
if (!Lload()) {
  ["Server-1", "Server-2", "Server-3"].forEach((id) => Ladd(id));
  Lrebuild();
}
const badge = () => {
  $("mode").innerHTML =
    `<i class="dot" style="background:${DEMO ? "var(--c2)" : "var(--c6)"}"></i>${DEMO ? "Demo mode · built-in engine" : "Live · backend connected"}`;
};
const api = async (p, o = {}) => {
  let r;
  try {
    r = await fetch(API + p, {
      headers: { "Content-Type": "application/json" },
      ...o,
      body: o.body && JSON.stringify(o.body),
    });
  } catch (e) {
    DEMO = true;
    badge();
    try {
      const out = local(p, o);
      Lsave();
      return out;
    } catch (e2) {
      toast(e2.message);
      throw e2;
    }
  }
  const j = await r.json();
  if (!r.ok) {
    toast(j.error || "Request failed");
    throw new Error(j.error);
  }
  DEMO = false;
  badge();
  return j;
};
function addLog(m) {
  const l = $("log");
  if (!l) return;
  const d = document.createElement("div");
  d.className = "lg";
  d.innerHTML = `<time>${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time>${m}`;
  l.prepend(d);
  while (l.children.length > 8) l.lastChild.remove();
}
function toast(m) {
  addLog(m);
  const t = $("toast");
  t.textContent = m;
  t.style.display = "block";
  clearTimeout(t.h);
  t.h = setTimeout(() => (t.style.display = "none"), 3200);
}

// theme
const setTheme = (t) => {
  document.documentElement.dataset.theme = t;
  $("theme").textContent = t === "dark" ? "☾" : "☀";
  localStorage.setItem("rc-theme", t);
  if (S) drawPanel();
};
$("theme").onclick = () =>
  setTheme(
    document.documentElement.dataset.theme === "dark" ? "light" : "dark",
  );
setTheme(
  localStorage.getItem("rc-theme") ||
    (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"),
);
$("nav").onclick = (e) => {
  const v = e.target.dataset.v;
  if (!v) return;
  document
    .querySelectorAll("nav button")
    .forEach((b) => b.classList.toggle("on", b === e.target));
  document
    .querySelectorAll(".view")
    .forEach((s) => s.classList.toggle("on", s.id === v));
};

// ring drawing
const CX = 300,
  CY = 300,
  pt = (a, r) => [
    CX + r * Math.sin((a * Math.PI) / 180),
    CY - r * Math.cos((a * Math.PI) / 180),
  ];
function arc(a0, a1, r) {
  if (a1 <= a0) a1 += 360;
  const [x0, y0] = pt(a0, r),
    [x1, y1] = pt(a1, r);
  return `M${x0},${y0} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1},${y1}`;
}
const cv = (n) =>
  getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function drawRing() {
  const svg = $("ring"),
    dark = document.documentElement.dataset.theme === "dark";
  const P = (i) => cv("--c" + i),
    tx = cv("--tx"),
    mut = cv("--mut");
  const track = dark ? "#26262a" : "#e4dcc9",
    dots = dark ? "#3c3c42" : "#cbbf9f";
  const nodes = S ? S.nodes : [],
    R = S ? S.ring : [],
    colorOf = {};
  nodes.forEach((n) => (colorOf[n.id] = n.color));
  // outer grey track
  let h = `<circle cx="300" cy="300" r="238" fill="none" stroke="${track}" stroke-width="64"/>
  <circle cx="300" cy="300" r="238" fill="none" stroke="${dots}" stroke-width="58" stroke-dasharray="1.2 11" opacity=".7"/>`;
  if (!R.length)
    h += `<text x="300" y="296" text-anchor="middle" fill="${mut}" font-size="15">No servers yet.</text><text x="300" y="320" text-anchor="middle" fill="${mut}" font-size="13">Add your first server to build the ring.</text>`;
  else {
    // thin inner ring: each arc has the colour of the server that owns it
    if (nodes.length === 1)
      h += `<circle cx="300" cy="300" r="200" fill="none" stroke="${P(colorOf[R[0].node])}" stroke-width="8" opacity=".85"/>`;
    else
      R.forEach((v, i) => {
        const prev = R[(i - 1 + R.length) % R.length];
        h += `<path d="${arc(prev.angle, v.angle, 200)}" fill="none" stroke="${P(colorOf[v.node])}" stroke-width="8" opacity=".85"><title>${v.node}</title></path>`;
      });
    // key dots
    S.sample.forEach((k) => {
      const [x, y] = pt(k.angle, 200);
      h += `<circle cx="${x}" cy="${y}" r="3.6" fill="${P(colorOf[k.node])}"/>`;
    });
    // server names on the track
    nodes.forEach((n) => {
      let best = 0,
        mid = 0;
      R.forEach((v, i) => {
        if (v.node !== n.id) return;
        const p = R[(i - 1 + R.length) % R.length].angle;
        let d = v.angle - p;
        if (d <= 0) d += 360;
        if (d > best) {
          best = d;
          mid = p + d / 2;
        }
      });
      const [x, y] = pt(mid, 238);
      h += `<text x="${x}" y="${y + 5}" text-anchor="middle" class="lbl" fill="${P(n.color)}" stroke="${track}" stroke-width="5" paint-order="stroke">${n.id}</text>`;
    });
  }
  // centre text
  h += `<text x="300" y="296" text-anchor="middle" class="mono" fill="${tx}" font-size="17">${nodes.length} servers</text><text x="300" y="320" text-anchor="middle" class="mono" fill="${tx}" font-size="17">${R.length} vnodes</text>`;
  // marker for the looked-up key
  if (marker !== null) {
    const [x, y] = pt(marker, 200),
      [x2, y2] = pt(marker, 238);
    h += `<line x1="300" y1="300" x2="${x}" y2="${y}" stroke="${tx}" stroke-dasharray="4 5" opacity=".5"/><circle cx="${x2}" cy="${y2}" r="9" fill="${tx}"/><circle cx="${x}" cy="${y}" r="6" fill="none" stroke="${tx}" stroke-width="3"/>`;
  }
  svg.innerHTML = h;
}
function drawPanel() {
  const maxK = Math.max(1, ...S.nodes.map((n) => n.keys));
  $("stats").innerHTML = [
    [S.nodes.length, "servers"],
    [S.total_keys, "keys stored"],
    [S.hit_ratio === null ? "—" : S.hit_ratio + "%", "hit ratio"],
    [S.cv + "%", "unevenness (CV)"],
  ]
    .map(([a, b]) => `<div class="stat"><b>${a}</b><span>${b}</span></div>`)
    .join("");
  $("nodes").innerHTML = S.nodes.length
    ? S.nodes
        .map(
          (n) =>
            `<div class="node"><i class="dot" style="background:${col(n.color)}"></i><div><b>${n.id}</b> <span class="mut mono">${n.keys}/${n.cap} keys · ${n.hits}h / ${n.misses}m</span><div class="bar"><i style="width:${(n.keys / maxK) * 100}%;background:${col(n.color)}"></i></div></div><span></span><button class="btn d" onclick="rmNode('${n.id}')">Remove</button></div>`,
        )
        .join("")
    : `<div class="empty">No servers yet. Add your first server to build the ring.</div>`;
  $("vn").value = S.vnodes;
  $("vnv").textContent = S.vnodes;
  $("legend").innerHTML = S.nodes
    .map(
      (n) =>
        `<span class="chip"><i class="dot" style="background:${col(n.color)}"></i>${n.id}</span>`,
    )
    .join("");
  drawRing();
}
async function load() {
  try {
    S = await api("/state");
  } catch (e) {
    S = S || {
      nodes: [],
      ring: [],
      sample: [],
      total_keys: 0,
      cv: 0,
      hit_ratio: null,
    };
  }
  drawPanel();
}

// actions
function report(r) {
  addLog(
    `${r.label}: ${r.keys_moved} of ${r.keys_before} keys moved (${r.moved_pct}%)`,
  );
  $("mt").textContent = `Rebalance report: ${r.label}`;
  $("mb").innerHTML =
    `<div class="stats" style="grid-template-columns:repeat(4,1fr)"><div class="stat"><b>${r.keys_before}</b><span>keys before</span></div><div class="stat"><b>${r.keys_moved}</b><span>keys moved</span></div><div class="stat"><b>${r.moved_pct}%</b><span>ring moved</span></div><div class="stat"><b style="color:var(--c0)">${r.modulo_pct}%</b><span>modulo would move</span></div></div>
  <div class="cmpbar" style="width:${Math.max(r.moved_pct, 8)}%;background:var(--c3)">Ring</div><div class="cmpbar" style="width:${Math.max(r.modulo_pct, 8)}%;background:var(--c0)">Modulo</div>
  <table><tr><th>server</th><th>before</th><th>after</th></tr>${r.per_node.map((p) => `<tr><td>${p.id}</td><td>${p.before}</td><td>${p.after}</td></tr>`).join("")}</table>
  ${r.samples.length ? `<p class="mut">First moved keys</p><table>${r.samples.map((s) => `<tr><td class="mono">${s.key}</td><td class="mono">${s.from} → ${s.to}</td></tr>`).join("")}</table>` : ""}`;
  modal.classList.add("show");
}
const fv = (id) => {
  const e = $(id);
  return e ? String(e.value).trim() : "";
}; // safe even if an input is missing
$("addNode").onclick = async () => {
  const id = fv("srvName"),
    cap = +fv("srvCap") || 500;
  try {
    report(
      await api("/nodes", {
        method: "POST",
        body: { id: id || undefined, cap },
      }),
    );
    if ($("srvName")) $("srvName").value = "";
    await load();
  } catch (e) {
    console.error(e);
  }
};
window.rmNode = async (id) => {
  report(await api("/nodes/" + id, { method: "DELETE" }));
  load();
};
window.bulk = async (n) => {
  await api("/keys/bulk", { method: "POST", body: { count: n } });
  toast(`Added ${n} keys`);
  load();
};
window.clearKeys = async () => {
  await api("/keys", { method: "DELETE" });
  toast("Keys cleared");
  load();
};
$("vn").oninput = (e) => ($("vnv").textContent = e.target.value);
$("vn").onchange = async (e) => {
  report(
    await api("/config", { method: "POST", body: { vnodes: +e.target.value } }),
  );
  load();
};
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
async function doFind(k) {
  const r = await api("/lookup?key=" + encodeURIComponent(k));
  marker = r.angle;
  const res = $("res");
  res.className = "res show";
  res.innerHTML =
    `<span class="tag ${r.status === "MISS" ? "m" : ""}">${r.status}</span> <b>${r.owner}</b> <span class="mut mono">via ${r.vnode}</span><br>` +
    (r.status === "HIT"
      ? `<span class="mono">value: ${esc(r.value)}</span><br>`
      : `<span class="mut">"${esc(k)}" is not stored yet. Press Save key to store it on ${r.owner}.</span><br>`) +
    `<span class="mono mut">hash 0x${r.hash_hex} · ${r.hash_dec} · ${r.angle}° · ${r.latency_ms} ms</span>`;
  await load();
}
const getKey = () => {
  const k = $("key").value.trim();
  if (!k) {
    toast("Type a key first, e.g. user:42");
    $("key").focus();
    return null;
  }
  return k;
};
$("find").onclick = async () => {
  const k = getKey();
  if (k) {
    try {
      await doFind(k);
    } catch (e) {
      console.error(e);
    }
  }
};
$("put").onclick = async () => {
  const k = getKey();
  if (!k) return;
  try {
    const r = await api("/cache/" + encodeURIComponent(k), {
      method: "PUT",
      body: { value: fv("val") || "value-of-" + k, ttl: +fv("ttl") },
    });
    toast(`Saved "${k}" on ${r.owner}`);
    await doFind(k);
  } catch (e) {
    console.error(e);
  }
};
$("del").onclick = async () => {
  const k = getKey();
  if (!k) return;
  try {
    const r = await api("/cache/" + encodeURIComponent(k), {
      method: "DELETE",
    });
    toast(r.deleted ? `Deleted "${k}"` : "Key was not cached");
    $("res").className = "res";
    await load();
  } catch (e) {
    console.error(e);
  }
};
$("key").onkeydown = (e) => e.key === "Enter" && $("find").click();
$("ring").onclick = (e) => {
  const svg = $("ring"),
    p = svg.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  const q = p.matrixTransform(svg.getScreenCTM().inverse()),
    a = ((Math.atan2(q.x - CX, -(q.y - CY)) * 180) / Math.PI + 360) % 360;
  marker = a;
  const next = S.ring.find((v) => v.angle >= a) || S.ring[0];
  if (next) toast(`${a.toFixed(1)}° belongs to ${next.node}`);
  drawRing();
};
const ringCard = $("ring").closest(".card");
ringCard.addEventListener("mousemove", (e) => {
  const b = ringCard.getBoundingClientRect(),
    x = (e.clientX - b.left) / b.width - 0.5,
    y = (e.clientY - b.top) / b.height - 0.5;
  ringCard.style.setProperty("--rx", 16 - y * 14 + "deg");
  ringCard.style.setProperty("--ry", x * 18 + "deg");
});
ringCard.addEventListener("mouseleave", () => {
  ringCard.style.setProperty("--rx", "16deg");
  ringCard.style.setProperty("--ry", "0deg");
});
$("runCmp").onclick = async () => {
  const r = await api(
    `/compare?keys=${$("ck").value}&from=${$("cf").value}&to=${$("ct").value}`,
  );
  $("cmpOut").className = "";
  $("cmpOut").innerHTML =
    `<b>Consistent hashing</b><div class="cmpbar" style="width:${Math.max(r.ring_pct, 10)}%;background:var(--c3)">${r.ring_pct}%</div><b>Modulo (hash % N)</b><div class="cmpbar" style="width:${Math.max(r.modulo_pct, 10)}%;background:var(--c0)">${r.modulo_pct}%</div><b>Ideal (1/N)</b><div class="cmpbar" style="width:${Math.max(r.ideal_pct, 10)}%;background:var(--c1);color:#042">${r.ideal_pct}%</div><p class="mut">Modulo changes the divisor, so almost every key gets a new owner. The ring only hands over the arc the new server claims.</p>`;
};
badge();
load();