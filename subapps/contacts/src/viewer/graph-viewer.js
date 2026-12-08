// Supra Contacts graph viewer. Plain browser JS, inlined into the exported HTML by src/graph.ts.
// Rules (Supra subapp CSP): no network, no HTML-string sinks, no dynamic code; all text goes through textContent.
// Two hosts: the exported HTML (data in <script id="data">, mounted automatically at the end of this
// file) and the Supra Contacts subapp, which builds the same DOM and calls
// globalThis.mountSupraGraph(data, { onOpen, onAdd, onEdit }) itself. Returns { destroy } so a host can unmount it.
(() => {
  "use strict";
function mountSupraGraph(DATA, opts = {}) {
  const onOpen = typeof opts.onOpen === "function" ? opts.onOpen : null;
  // Host hook (Contacts app): add a person or organization linked to the selected node.
  const onAdd = typeof opts.onAdd === "function" ? opts.onAdd : null;
  const onEdit = typeof opts.onEdit === "function" ? opts.onEdit : null;
  // Discovery Graph v2 (Contacts host, P25-C6): shapes, toolbar, drawer, list view and keyboard parity.
  // Host hooks: onHideCatchAll(on), onState({selectedId,hops,trustedOnly}), suggest(kind,text,fromId), relations(fromId,kind),
  // onAddLink({fromId,name,kind,relation}) -> Promise<{ok,error?}>, onNotify(text).
  const v2 = opts.v2 === true;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let stopped = false;
  const $ = (id) => document.getElementById(id);
  const N = DATA.nodes.length, L = DATA.links.length;
  const nodes = DATA.nodes, links = DATA.links;

  // ------------------------------------------------------------------ vocabulary
  const KIND = {
    person: { c: "#3b5bff", l: "People" }, organization: { c: "#1ed760", l: "Organizations" }, role: { c: "#ff2d2d", l: "Roles" },
    project: { c: "#ff7a3d", l: "Projects" }, event: { c: "#e040fb", l: "Events" }, group: { c: "#18d4e6", l: "Groups" },
    note: { c: "#cfcfcf", l: "Other notes" }, mention: { c: "#9a9a9a", l: "Unlinked names" },
  };
  const GHOST = "#5f5f5f";
  const REL = {
    work: { l: "Employment", r: ["works_at", "worked_at"] },
    involve: { l: "Roles, projects, lists", r: ["involved_in", "listed_under"] },
    people: { l: "Person ↔ person", r: ["knows", "key_contact", "primary_contact", "reports_to"] },
    affil: { l: "Schools, networks, related orgs", r: ["alumnus_of", "member_of", "related_to", "subsidiary_of", "owner"] },
    mention: { l: "Body mentions", r: ["mentions"] },
  };
  const relBit = {};
  Object.keys(REL).forEach((g, i) => REL[g].r.forEach((r) => (relBit[r] = 1 << i)));
  const AFFIL = 1 << Object.keys(REL).indexOf("affil");
  const lmask = new Uint8Array(L);
  links.forEach((l, k) => { for (const r of l.r.split(",")) lmask[k] |= relBit[r] ?? AFFIL; });
  const adj = Array.from({ length: N }, () => []);
  links.forEach((l, k) => { adj[l.s].push(k); adj[l.t].push(k); });
  const other = (k, i) => (links[k].s === i ? links[k].t : links[k].s);
  const byId = new Map(nodes.map((n, i) => [n.id, i]));
  const lower = nodes.map((n) => n.t.toLowerCase());
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);

  // ------------------------------------------------------------------ persisted preferences
  // In-memory fallback: sandbox="allow-scripts" srcdoc iframes have an opaque origin and localStorage throws.
  const mem = new Map();
  const store = {
    get(k, d) {
      if (mem.has(k)) return mem.get(k);
      try { const v = localStorage.getItem("supra-graph:" + k); return v === null ? d : JSON.parse(v); } catch { return d; }
    },
    set(k, v) { mem.set(k, v); try { localStorage.setItem("supra-graph:" + k, JSON.stringify(v)); } catch { /* private mode / sandbox */ } },
    del(k) { mem.delete(k); try { localStorage.removeItem("supra-graph:" + k); } catch { /* ignore */ } },
  };
  const big = N > 400;
  const st = Object.assign({
    kinds: Object.keys(KIND).filter((k) => k !== "mention"),
    rels: Object.keys(REL),
    ghosts: true, fold: big, labels: true, minDeg: 0, color: "kind", islands: big,
  }, store.get("prefs", {}));
  if (st.color === "tier") st.color = "seniority"; // saved before the O-6 split
  const savePrefs = () => store.set("prefs", st);
  let selected = -1, hover = -1, focusDepth = 0, path = null, query = "";
  // v2 state: roving keyboard node, the 1/2-hop focus set (dims the rest), trusted-only dimming, hub toggle.
  let kbd = -1, focusSet = null, hops = opts.hops === 2 ? 2 : 1, trustedOnly = opts.trustedOnly === true, listMode = false, hl = null;
  const hideHubs = opts.hideCatchAll !== false, hiddenHubs = DATA.hiddenHubCount | 0;
  const expanded = new Set();

  // ------------------------------------------------------------------ communities (label propagation; deterministic)
  const community = new Int32Array(N);
  {
    for (let i = 0; i < N; i++) community[i] = i;
    const order = [...Array(N).keys()].sort((a, b) => adj[b].length - adj[a].length);
    for (let it = 0; it < 12; it++) {
      let changed = 0;
      for (const i of order) {
        if (nodes[i].k === "mention") continue;
        const w = new Map();
        for (const k of adj[i]) { if (lmask[k] & 16) continue; const c = community[other(k, i)]; w.set(c, (w.get(c) || 0) + links[k].w); }
        let best = community[i], bw = 0;
        for (const [c, v] of w) if (v > bw || (v === bw && c < best)) { bw = v; best = c; }
        if (best !== community[i]) { community[i] = best; changed++; }
      }
      if (!changed) break;
    }
  }
  // Merge tiny communities (label propagation leaves many) into the cluster they're most tied to.
  for (let pass = 0; pass < 3; pass++) {
    const size = new Map(); for (let i = 0; i < N; i++) size.set(community[i], (size.get(community[i]) || 0) + 1);
    let moved = 0;
    for (let i = 0; i < N; i++) {
      if (size.get(community[i]) >= 6) continue;
      const w = new Map();
      for (const k of adj[i]) { const c = community[other(k, i)]; if (size.get(c) >= 6) w.set(c, (w.get(c) || 0) + links[k].w); }
      let best = -1, bw = 0; for (const [c, v] of w) if (v > bw) { bw = v; best = c; }
      if (best >= 0) { community[i] = best; moved++; }
    }
    if (!moved) break;
  }
  const PALETTE = ["#3b82f6", "#22c55e", "#ef4444", "#f59e0b", "#a855f7", "#06b6d4", "#ec4899", "#84cc16", "#f97316", "#14b8a6", "#eab308", "#8b5cf6"];
  const commColor = new Map();
  {
    const size = new Map();
    for (let i = 0; i < N; i++) size.set(community[i], (size.get(community[i]) || 0) + 1);
    [...size.entries()].sort((a, b) => b[1] - a[1]).forEach(([c, n], idx) => { if (n >= 6) commColor.set(c, PALETTE[idx % PALETTE.length]); });
  }
  const commName = (c) => { let best = -1; for (let i = 0; i < N; i++) if (community[i] === c && nodes[i].k !== "person" && (best < 0 || adj[i].length > adj[best].length)) best = i; return best >= 0 ? nodes[best].t : "cluster"; };
  const SEN = [...new Set(nodes.map((n) => n.sen).filter(Boolean))].sort();
  const RELS = [...new Set(nodes.map((n) => n.rel).filter(Boolean))].sort();

  function color(i) {
    const n = nodes[i];
    switch (st.color) {
      case "community": return commColor.get(community[i]) || GHOST;
      case "reach":
        if (n.k !== "person") return "#5a5a5a";
        if (!n.due) return n.g ? GHOST : "#6b7bd6";
        return n.due < today ? "#ff453a" : n.due <= soon ? "#ffb020" : "#30d158";
      case "seniority": return n.sen ? PALETTE[SEN.indexOf(n.sen) % PALETTE.length] : GHOST;
      case "relationship": return n.rel ? PALETTE[RELS.indexOf(n.rel) % PALETTE.length] : GHOST;
      default: return n.g ? GHOST : (KIND[n.k] || KIND.note).c;
    }
  }
  function legendItems() {
    switch (st.color) {
      case "community": return [...commColor.entries()].slice(0, 8).map(([c, col]) => [col, commName(c)]);
      case "reach": return [["#ff453a", "Overdue"], ["#ffb020", "Due in 14 days"], ["#30d158", "Scheduled"], ["#6b7bd6", "No schedule"]];
      case "seniority": return SEN.slice(0, 10).map((t, i) => [PALETTE[i % PALETTE.length], t]);
      case "relationship": return RELS.slice(0, 10).map((t, i) => [PALETTE[i % PALETTE.length], t]);
      default: return [...Object.entries(KIND).filter(([k]) => st.kinds.includes(k)).map(([, v]) => [v.c, v.l]), [GHOST, "No note yet"]];
    }
  }

  // ------------------------------------------------------------------ visibility (recomputed on change, not per frame)
  const vis = new Uint8Array(N), evis = new Uint8Array(L), vdeg = new Int32Array(N), folded = new Int32Array(N);
  let act = [], actLinks = [], local = null;
  function bfs(src, depth, edgeOk) {
    const dist = new Map([[src, 0]]); let frontier = [src];
    for (let d = 1; d <= depth; d++) {
      const next = [];
      for (const a of frontier) for (const k of adj[a]) { if (!edgeOk(k)) continue; const o = other(k, a); if (!dist.has(o)) { dist.set(o, d); next.push(o); } }
      frontier = next;
    }
    return dist;
  }
  function recompute() {
    const kinds = new Set(st.kinds);
    const relMask = st.rels.reduce((m, g) => m | (1 << Object.keys(REL).indexOf(g)), 0);
    const pinned = new Set(path || []);
    if (selected >= 0) pinned.add(selected);
    const base = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const n = nodes[i];
      base[i] = pinned.has(i) || (kinds.has(n.k) && (st.ghosts || !n.g)) ? 1 : 0;
    }
    const edgeOk = (k) => (lmask[k] & relMask) !== 0 && base[links[k].s] && base[links[k].t];
    local = focusDepth > 0 && selected >= 0 ? bfs(selected, focusDepth, edgeOk) : null;
    if (local) for (let i = 0; i < N; i++) if (!local.has(i) && !pinned.has(i)) base[i] = 0;
    const degree = () => { vdeg.fill(0); for (let k = 0; k < L; k++) if (edgeOk(k)) { vdeg[links[k].s]++; vdeg[links[k].t]++; } };
    degree();
    if (st.minDeg > 0) { for (let i = 0; i < N; i++) if (base[i] && vdeg[i] < st.minDeg && !pinned.has(i)) base[i] = 0; degree(); }
    folded.fill(0);
    vis.set(base);
    if (st.fold && !local) {
      for (let i = 0; i < N; i++) {
        if (!base[i] || vdeg[i] !== 1 || pinned.has(i)) continue;
        let j = -1; for (const k of adj[i]) if (edgeOk(k)) { j = other(k, i); break; }
        if (j >= 0 && vdeg[j] > 1 && !expanded.has(j) && j !== selected) { vis[i] = 0; folded[j]++; }
      }
    }
    act = []; actLinks = [];
    for (let i = 0; i < N; i++) if (vis[i]) act.push(i);
    for (let k = 0; k < L; k++) { evis[k] = edgeOk(k) && vis[links[k].s] && vis[links[k].t] ? 1 : 0; if (evis[k]) actLinks.push(k); }
    const nf = folded.reduce((a, b) => a + b, 0);
    $("stats").textContent = `${act.length} of ${N} nodes · ${actLinks.length} links` + (nf ? ` · ${nf} folded into hubs` : "") + (local ? ` · ${focusDepth}-hop view` : "");
    renderLegend();
    if (v2) v2Refresh();
  }

  // ------------------------------------------------------------------ positions (remembered between visits)
  const x = new Float64Array(N), y = new Float64Array(N), vx = new Float64Array(N), vy = new Float64Array(N), fixed = new Uint8Array(N);
  // Size grows slowly with links (a 200-link hub is ~4x a leaf, not 10x) so hubs don't swallow the view;
  // on screen it is also clamped (see drawR), and a collision pass keeps a gap around every node.
  const r = nodes.map((n) => (n.k === "mention" ? 1.8 : Math.min(2.6 + Math.log2(1 + n.d) * 1.7, 13)));
  const PAD = 3; // world units of space kept around each node
  let alpha = 1;
  function seed(keepSaved) {
    const saved = keepSaved ? store.get("pos", {}) : {};
    let hits = 0;
    for (let i = 0; i < N; i++) {
      const p = saved[nodes[i].id];
      if (p) { x[i] = p[0]; y[i] = p[1]; hits++; }
      else if (st.islands) { const c = commSeed.get(community[i]) || [0, 0], a = Math.random() * 6.283, d = 40 * Math.sqrt(Math.random()); x[i] = c[0] + Math.cos(a) * d; y[i] = c[1] + Math.sin(a) * d; }
      else { const a = i * 2.399963, d = 14 * Math.sqrt(i + 1); x[i] = Math.cos(a) * d; y[i] = Math.sin(a) * d; }
      vx[i] = vy[i] = 0;
    }
    // new nodes start next to a neighbour that already has a place
    if (hits) for (let i = 0; i < N; i++) if (!saved[nodes[i].id]) for (const k of adj[i]) { const o = other(k, i); if (saved[nodes[o].id]) { x[i] = x[o] + (Math.random() - 0.5) * 30; y[i] = y[o] + (Math.random() - 0.5) * 30; break; } }
    alpha = hits > N * 0.6 ? 0.12 : 1;
  }
  // Cluster seeds on a golden-angle spiral, biggest clusters in the middle.
  const commSeed = new Map(), commSize = new Map();
  {
    for (let i = 0; i < N; i++) commSize.set(community[i], (commSize.get(community[i]) || 0) + 1);
    // spacing grows with cluster size so big clusters get room
    let k = 0;
    [...commSize.entries()].sort((a, b) => b[1] - a[1]).forEach(([c, n]) => { if (n < 6) return; const a = k * 2.399963, d = 260 * Math.sqrt(k); commSeed.set(c, [Math.cos(a) * d, Math.sin(a) * d]); k++; });
  }
  const savePositions = () => { const o = {}; for (let i = 0; i < N; i++) o[nodes[i].id] = [Math.round(x[i]), Math.round(y[i])]; store.set("pos", o); };

  // ------------------------------------------------------------------ force layout over visible nodes (Barnes–Hut)
  const CAP = N * 4 + 16;
  const qx = new Float64Array(CAP), qy = new Float64Array(CAP), qm = new Float64Array(CAP), qbx = new Float64Array(CAP), qby = new Float64Array(CAP), qbs = new Float64Array(CAP);
  const qkid = new Int32Array(CAP * 4), qleaf = new Int32Array(CAP), qstack = new Int32Array(CAP);
  let qused = 0;
  function qnew(bx, by, bs) { const c = qused++; qx[c] = qy[c] = qm[c] = 0; qleaf[c] = -1; qkid.fill(-1, c * 4, c * 4 + 4); qbx[c] = bx; qby[c] = by; qbs[c] = bs; return c; }
  function qchild(nd, i) {
    const h = qbs[nd] / 2, cx = x[i] >= qbx[nd] + h ? 1 : 0, cy = y[i] >= qby[nd] + h ? 1 : 0, q = nd * 4 + cy * 2 + cx;
    if (qkid[q] < 0) { if (qused >= CAP) return -1; qkid[q] = qnew(qbx[nd] + cx * h, qby[nd] + cy * h, h); }
    return qkid[q];
  }
  function qinsert(i) {
    let nd = 0;
    for (let depth = 0; ; depth++) {
      if (qm[nd] === 0) { qx[nd] = x[i]; qy[nd] = y[i]; qm[nd] = 1; qleaf[nd] = i; return; }
      if (qleaf[nd] >= 0 && depth <= 40) { const j = qleaf[nd], c = qchild(nd, j); qleaf[nd] = -2; if (c >= 0) { qx[c] = x[j]; qy[c] = y[j]; qm[c] = 1; qleaf[c] = j; } }
      qx[nd] += x[i]; qy[nd] += y[i]; qm[nd] += 1;
      if (depth > 40) return;
      nd = qchild(nd, i); if (nd < 0) return;
    }
  }
  function tick() {
    if (!act.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const i of act) { if (x[i] < minX) minX = x[i]; if (y[i] < minY) minY = y[i]; if (x[i] > maxX) maxX = x[i]; if (y[i] > maxY) maxY = y[i]; }
    qused = 0; qnew(minX, minY, Math.max(maxX - minX, maxY - minY) + 1);
    for (const i of act) qinsert(i);
    const rep = 60 * alpha, theta2 = 0.81, maxD2 = 350 * 350;
    for (const i of act) {
      let sp = 0; qstack[sp++] = 0;
      while (sp) {
        const nd = qstack[--sp]; if (qm[nd] === 0 || qleaf[nd] === i) continue;
        let dx = qx[nd] / qm[nd] - x[i], dy = qy[nd] / qm[nd] - y[i], d2 = dx * dx + dy * dy;
        const far = (qbs[nd] * qbs[nd]) / (d2 + 1e-9) < theta2;
        if (d2 > maxD2 && far) continue;
        if (qleaf[nd] >= 0 || far) { if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; } const f = (rep * qm[nd]) / d2; vx[i] -= dx * f; vy[i] -= dy * f; }
        else for (let q = 0; q < 4; q++) { const c = qkid[nd * 4 + q]; if (c >= 0) qstack[sp++] = c; }
      }
    }
    for (const k of actLinks) {
      const a = links[k].s, b = links[k].t;
      const dx = x[b] + vx[b] - x[a] - vx[a], dy = y[b] + vy[b] - y[a] - vy[a], d = Math.sqrt(dx * dx + dy * dy) || 1;
      const da = vdeg[a] || 1, db = vdeg[b] || 1, bias = da / (da + db);
      const cross = st.islands && !local && community[a] !== community[b] ? 0.12 : 1; // loose ties between clusters
      const f = ((d - 34) / d) * alpha * cross / Math.min(da, db);
      vx[b] -= dx * f * bias; vy[b] -= dy * f * bias; vx[a] += dx * f * (1 - bias); vy[a] += dy * f * (1 - bias);
    }
    // Collision with padding: a spatial grid finds near neighbours, so this stays fast at 2,000 nodes.
    {
      const cell = 2 * 13 + PAD * 2, grid = new Map();
      for (const i of act) { const key = Math.floor(x[i] / cell) + "," + Math.floor(y[i] / cell); const b = grid.get(key); if (b) b.push(i); else grid.set(key, [i]); }
      for (const i of act) {
        const gx = Math.floor(x[i] / cell), gy = Math.floor(y[i] / cell);
        for (let ix = gx - 1; ix <= gx + 1; ix++) for (let iy = gy - 1; iy <= gy + 1; iy++) {
          const b = grid.get(ix + "," + iy); if (!b) continue;
          for (const j of b) {
            if (j <= i) continue;
            const dx = x[j] - x[i], dy = y[j] - y[i], min = r[i] + r[j] + PAD, d2 = dx * dx + dy * dy;
            if (d2 >= min * min) continue;
            const d = Math.sqrt(d2) || 0.01, push = ((min - d) / d) * 0.5;
            const px = (d2 ? dx : Math.random() - 0.5) * push, py = (d2 ? dy : Math.random() - 0.5) * push;
            if (!fixed[i]) { x[i] -= px; y[i] -= py; }
            if (!fixed[j]) { x[j] += px; y[j] += py; }
          }
        }
      }
    }
    const islands = st.islands && !local;
    for (const i of act) {
      // islands: each cluster is anchored at its own seed point instead of the global centre
      const a = islands && commSize.get(community[i]) >= 6 ? commSeed.get(community[i]) : null;
      if (a) { vx[i] += (a[0] - x[i]) * 0.1 * alpha; vy[i] += (a[1] - y[i]) * 0.1 * alpha; }
      else { vx[i] -= x[i] * 0.012 * alpha; vy[i] -= y[i] * 0.012 * alpha; }
      if (fixed[i]) { vx[i] = vy[i] = 0; continue; }
      vx[i] *= 0.6; vy[i] *= 0.6;
      const sp = Math.hypot(vx[i], vy[i]); if (sp > 40) { vx[i] *= 40 / sp; vy[i] *= 40 / sp; }
      x[i] += vx[i]; y[i] += vy[i];
    }
    alpha = Math.max(alpha * 0.985, 0.002);
  }
  // Reduced motion: no continuous force animation; a short burst of ticks gives a static layout.
  const reheat = (a) => { alpha = Math.max(alpha, a); settled = false; if (reduce) { for (let i = 0; i < 60; i++) tick(); alpha = 0; } };

  // ------------------------------------------------------------------ drawing
  const canvas = $("c"), ctx = canvas.getContext("2d");
  let scale = 1, ox = 0, oy = 0, dpr = 1, W = 0, H = 0, settled = false;
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  let BG = css("--bg"), TEXT = css("--text"), EDGE = css("--edge");
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { BG = css("--bg"); TEXT = css("--text"); EDGE = css("--edge"); });
  function resize() { dpr = window.devicePixelRatio || 1; W = innerWidth; H = innerHeight; canvas.width = W * dpr; canvas.height = H * dpr; }
  function fit(only) {
    const set = only || act; if (!set.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const i of set) { minX = Math.min(minX, x[i]); maxX = Math.max(maxX, x[i]); minY = Math.min(minY, y[i]); maxY = Math.max(maxY, y[i]); }
    scale = Math.min(W / (maxX - minX + 120), (H - 80) / (maxY - minY + 120), 3);
    ox = W / 2 - ((minX + maxX) / 2) * scale; oy = (H + 40) / 2 - ((minY + maxY) / 2) * scale;
  }
  // A node's radius on screen stays between 3 and 16 px whatever the zoom.
  function drawR(i) { return Math.min(Math.max(r[i] * scale, nodes[i].k === "mention" ? 2 : 3), 16) / scale; }
  // Shaded sphere sprites, one per colour: light from the top left, darker rim, soft shadow.
  const SPRITE = 64, SPRITE_SCALE = 1.35, sprites = new Map();
  function sprite(c) {
    let s = sprites.get(c);
    if (s) return s;
    s = document.createElement("canvas"); s.width = s.height = SPRITE;
    const g = s.getContext("2d"), R = SPRITE / 2 / SPRITE_SCALE, cx = SPRITE / 2;
    g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 6; g.shadowOffsetY = 2;
    const grad = g.createRadialGradient(cx - R * 0.35, cx - R * 0.4, R * 0.1, cx, cx, R);
    grad.addColorStop(0, "rgba(255,255,255,.9)"); grad.addColorStop(0.18, c); grad.addColorStop(1, shade(c, -0.45));
    g.fillStyle = grad; g.beginPath(); g.arc(cx, cx, R, 0, Math.PI * 2); g.fill();
    sprites.set(c, s);
    return s;
  }
  function shade(c, f) {
    const m = /^#([0-9a-f]{6})$/i.exec(c);
    if (!m) return c;
    const n = parseInt(m[1], 16), ch = (v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f);
    return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
  }
  function draw() {
    if (v2) { drawV2(); return; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
    const focus = path && path.length ? -1 : hover >= 0 ? hover : selected;
    const near = new Set();
    if (focus >= 0) { near.add(focus); for (const k of adj[focus]) if (evis[k]) near.add(other(k, focus)); }
    const pathSet = new Set(path || []);
    const q = query.toLowerCase();
    const dimmed = (i) => (path ? !pathSet.has(i) : focus >= 0 ? !near.has(i) : q ? !lower[i].includes(q) : false);
    const [vx0, vy0] = toWorld(0, 0), [vx1, vy1] = toWorld(W, H);
    const onScreen = (i) => x[i] > vx0 - 50 && x[i] < vx1 + 50 && y[i] > vy0 - 50 && y[i] < vy1 + 50;
    // edges: one batched path for the background, highlighted ones on top
    const lw = 0.7 / Math.sqrt(scale);
    ctx.lineWidth = lw;
    ctx.strokeStyle = `rgba(${EDGE},${focus >= 0 || path ? 0.1 : 0.38})`;
    ctx.beginPath();
    const hi = [];
    for (const k of actLinks) {
      const a = links[k].s, b = links[k].t;
      if ((focus >= 0 && (a === focus || b === focus)) || (path && pathSet.has(a) && pathSet.has(b) && Math.abs(path.indexOf(a) - path.indexOf(b)) === 1)) { hi.push(k); continue; }
      ctx.moveTo(x[a], y[a]); ctx.lineTo(x[b], y[b]);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(157,124,255,.95)"; ctx.lineWidth = path ? 3 / scale : 1.3 / scale;
    ctx.beginPath();
    for (const k of hi) { const a = links[k].s, b = links[k].t; ctx.moveTo(x[a], y[a]); ctx.lineTo(x[b], y[b]); }
    ctx.stroke();
    // nodes: shaded spheres (cached sprite per colour) with a soft shadow; radius clamped on screen
    for (const i of act) {
      if (!onScreen(i)) continue;
      ctx.globalAlpha = dimmed(i) ? 0.13 : 1;
      const rr = drawR(i);
      if (nodes[i].k === "mention") {
        ctx.beginPath(); ctx.arc(x[i], y[i], rr, 0, Math.PI * 2);
        ctx.lineWidth = 1 / scale; ctx.strokeStyle = color(i); ctx.stroke();
      } else {
        const s = sprite(color(i)), k = rr * SPRITE_SCALE;
        ctx.drawImage(s, x[i] - k, y[i] - k, k * 2, k * 2);
      }
      if (i === selected) {
        ctx.beginPath(); ctx.arc(x[i], y[i], rr + 3 / scale, 0, Math.PI * 2);
        ctx.strokeStyle = TEXT; ctx.lineWidth = 1.6 / scale; ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // fold badges
    ctx.font = `${10 / scale}px system-ui, sans-serif`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    for (const i of act) {
      if (!folded[i] || !onScreen(i) || (r[i] * scale < 4 && i !== selected) || dimmed(i)) continue;
      ctx.fillStyle = color(i); ctx.fillText("+" + folded[i], x[i] + r[i] + 2 / scale, y[i] - r[i]);
    }
    if (st.labels) drawLabels(focus, near, pathSet, q, dimmed, onScreen);
  }
  // Labels by priority (selection, path, neighbours, matches, then biggest hubs), skipping overlaps.
  function drawLabels(focus, near, pathSet, q, dimmed, onScreen) {
    const fs = 11.5;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `${fs}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "top";
    const cand = [];
    for (const i of act) {
      if (!onScreen(i)) continue;
      let p = r[i] * scale;
      if (i === focus || i === selected) p += 1e6; else if (pathSet.has(i)) p += 1e5; else if (near.has(i) && focus >= 0) p += 1e4; else if (v2 && (nodes[i].hub || nodes[i].trusted) && !dimV2(i)) p += 1e4; else if (q && lower[i].includes(q)) p += 1e3; else if (dimmed(i)) continue;
      if (v2 && dimV2(i) && i !== selected) continue;
      if (p < 3.2 && scale < 2.5) continue;
      cand.push([p, i]);
    }
    cand.sort((a, b) => b[0] - a[0]);
    const placed = [];
    ctx.lineWidth = 3; ctx.strokeStyle = BG; ctx.fillStyle = TEXT;
    for (const [, i] of cand.slice(0, 400)) {
      const nd = nodes[i], bold = v2 && (nd.hub || nd.trusted);
      if (v2) ctx.font = `${bold ? "bold " : ""}${fs}px system-ui, sans-serif`;
      // Hub labels wrap at about 18 characters (never truncated).
      const lines = v2 && nd.hub ? wrapLabel(nd.t, 18) : [nd.t];
      const w = Math.max(...lines.map((s) => ctx.measureText(s).width)), sx = x[i] * scale + ox, sy = v2 ? y[i] * scale + oy + extent(i) + 2 : (y[i] + r[i]) * scale + oy + 2;
      const box = [sx - w / 2 - 2, sy - 1, sx + w / 2 + 2, sy + fs * lines.length + 1];
      if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      placed.push(box);
      lines.forEach((t, li) => { ctx.strokeText(t, sx, sy + li * fs); ctx.fillText(t, sx, sy + li * fs); });
      if (placed.length > 140) break;
    }
  }

  // ------------------------------------------------------------------ pointer: pan, zoom, drag, pinch, pick
  const toWorld = (px, py) => [(px - ox) / scale, (py - oy) / scale];
  function pick(px, py) {
    const [wx, wy] = toWorld(px, py); let best = -1, bd = Infinity;
    for (const i of act) { const dx = x[i] - wx, dy = y[i] - wy, d = dx * dx + dy * dy, rr = Math.max(r[i], (v2 ? 24 : 7) / scale); if (d < rr * rr && d < bd) { bd = d; best = i; } }
    return best;
  }
  const pointers = new Map();
  let drag = null, pinch = null;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), scale, ox, oy, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 }; drag = null; return; }
    const i = pick(e.clientX, e.clientY);
    drag = { i, sx: e.clientX, sy: e.clientY, ox, oy, moved: false };
    if (i >= 0) { fixed[i] = 1; reheat(0.15); }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()], k = Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d;
      const [wx, wy] = [(pinch.mx - pinch.ox) / pinch.scale, (pinch.my - pinch.oy) / pinch.scale];
      scale = Math.min(Math.max(pinch.scale * k, 0.05), 12); ox = (a[0] + b[0]) / 2 - wx * scale; oy = (a[1] + b[1]) / 2 - wy * scale;
      return;
    }
    if (!drag) { const h = pick(e.clientX, e.clientY); if (h !== hover) { hover = h; canvas.style.cursor = h >= 0 ? "pointer" : "grab"; } return; }
    if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 4) drag.moved = true;
    if (drag.i >= 0) { const [wx, wy] = toWorld(e.clientX, e.clientY); x[drag.i] = wx; y[drag.i] = wy; }
    else { ox = drag.ox + e.clientX - drag.sx; oy = drag.oy + e.clientY - drag.sy; }
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; return; }
    if (drag && drag.i >= 0) { fixed[drag.i] = 0; if (drag.moved) savePositions(); }
    if (drag && !drag.moved) select(drag.i, false);
    drag = null;
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", () => { hover = -1; });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const k = Math.exp(-e.deltaY * 0.0015), [wx, wy] = toWorld(e.clientX, e.clientY);
    scale = Math.min(Math.max(scale * k, 0.05), 12); ox = e.clientX - wx * scale; oy = e.clientY - wy * scale;
  }, { passive: false });
  canvas.addEventListener("dblclick", (e) => { const i = pick(e.clientX, e.clientY); if (i >= 0) { select(i, true); setFocus(focusDepth || 1); } });

  // ------------------------------------------------------------------ DOM helpers
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) { if (k === "style") n.style.cssText = v; else if (k.startsWith("aria-") || k === "role") n.setAttribute(k, v); else n[k] = v; }
    for (const k of kids) if (k !== null && k !== undefined) n.append(k);
    return n;
  }
  const dot = (c) => el("i", { className: "dot", style: "background:" + c });
  function center(i) { ox = W / 2 - x[i] * scale; oy = (W <= 640 && selected >= 0 ? H * 0.27 : H / 2) - y[i] * scale; }

  // ------------------------------------------------------------------ selection panel
  const panel = $("panel");
  function select(i, recenter) {
    selected = i; path = null;
    if (i < 0) focusDepth = 0;
    try { history.replaceState(null, "", i >= 0 ? "#n=" + nodes[i].id : location.pathname + location.search); } catch { /* file:// */ }
    recompute(); reheat(0.08);
    if (recenter && i >= 0) center(i);
    if (v2) { kbd = i; updateFocus(true); if (i >= 0) announceNode(i); emitState(); }
    renderPanel();
  }
  function setFocus(d) { focusDepth = d; recompute(); reheat(0.3); fitSoon = 25; renderPanel(); }
  function renderPanel() {
    if (v2) { renderDrawerV2(); return; }
    panel.replaceChildren();
    if (selected < 0) { panel.classList.remove("open"); return; }
    const i = selected, n = nodes[i];
    panel.append(el("h2", { textContent: n.t }), el("div", { className: "meta", textContent: [(KIND[n.k] || KIND.note).l.replace(/s$/, ""), n.g ? "no note yet" : null, adj[i].length + " links"].filter(Boolean).join(" · ") }));
    const dl = el("dl");
    // n.info (host-provided profile rows, the card's YAML fields) replaces the fixed rows when present.
    const rows = Array.isArray(n.info) ? n.info.filter((r) => Array.isArray(r) && r.length === 2).slice(0, 40) : [["Title", n.job], ["Org", n.org], ["Seniority", n.sen], ["Relationship", n.rel], ["Email", n.email], ["Phone", n.phone]];
    for (const [k, v] of [...rows, ["Reach out", n.due ? n.due + (n.due < today ? " (overdue)" : "") : null]]) if (v) dl.append(el("dt", { textContent: String(k) }), el("dd", { textContent: String(v) }));
    if (dl.childNodes.length) panel.append(dl);

    const seg = el("div", { className: "seg", role: "group", "aria-label": "Neighbourhood depth" });
    for (const [d, label] of [[0, "All"], [1, "1 hop"], [2, "2 hops"], [3, "3 hops"]]) seg.append(el("button", { type: "button", textContent: label, "aria-pressed": String(focusDepth === d), onclick: () => setFocus(d) }));
    panel.append(el("div", { className: "row" }, seg, el("button", { className: "btn small", type: "button", textContent: "Close", onclick: () => select(-1) })));
    if ((onOpen && !n.g && n.k !== "mention") || (onAdd && n.k !== "mention")) {
      panel.append(el("div", { className: "row" },
        onOpen && !n.g && n.k !== "mention" ? el("button", { className: "btn small", type: "button", textContent: "Open card", onclick: () => onOpen(n.id) }) : null,
        onEdit && !n.g && n.k === "person" ? el("button", { className: "btn small", type: "button", textContent: "Edit", onclick: () => onEdit(n.id) }) : null,
        onAdd && n.k !== "mention" ? el("button", { className: "btn small", type: "button", textContent: "+ Add linked\u2026", onclick: () => onAdd(n.id) }) : null));
    }
    // Introductions: people two steps away (not already linked), through the most shared connections.
    if (n.k === "person") {
      const direct = new Set(adj[i].map((k) => other(k, i)));
      const via = new Map();
      for (const v of direct) {
        if (nodes[v].k === "mention" || nodes[v].g) continue;
        for (const k of adj[v]) {
          const p = other(k, v);
          if (p === i || direct.has(p) || nodes[p].k !== "person" || nodes[p].g) continue;
          let s = via.get(p); if (!s) via.set(p, (s = new Set())); s.add(v);
        }
      }
      const intro = [...via.entries()].sort((a, b) => b[1].size - a[1].size || nodes[a[0]].t.localeCompare(nodes[b[0]].t)).slice(0, 8);
      if (intro.length) {
        const ul = el("ul");
        for (const [p, vs] of intro) ul.append(el("li", null, el("button", { type: "button", onclick: () => { findPath(i, p); } }, dot(color(p)), nodes[p].t, el("small", { textContent: "via " + [...vs].slice(0, 2).map((v) => nodes[v].t).join(", ") + (vs.size > 2 ? " +" + (vs.size - 2) : "") }))));
        panel.append(el("h3", { textContent: "Introductions (2 steps away)" }), ul);
      }
    }

    // path finder
    const pin = el("input", { type: "search", placeholder: "How am I connected to…", "aria-label": "Find path to" });
    const go = () => { const t = bestMatch(pin.value); if (t >= 0) findPath(i, t); };
    pin.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    panel.append(el("div", { className: "row" }, pin, el("button", { className: "btn small", type: "button", textContent: "Path", onclick: go })));
    if (path) {
      if (!path.length) panel.append(el("p", { className: "hint", textContent: "No path with the current filters." }));
      else {
        const ol = el("ol", { className: "path" });
        path.forEach((p, idx) => {
          let rel = "";
          if (idx > 0) { const k = adj[p].find((k2) => other(k2, p) === path[idx - 1]); rel = k !== undefined ? links[k].r.replace(/_/g, " ").replace(/,/g, ", ") : ""; }
          ol.append(el("li", null, el("button", { type: "button", onclick: () => { center(p); } }, dot(color(p)), nodes[p].t, el("small", { textContent: rel }))));
        });
        panel.append(el("h3", { textContent: `Path · ${path.length - 1} steps` }), ol);
      }
    }

    // neighbours grouped by kind
    const groups = {};
    for (const k of adj[i]) { const o = other(k, i); (groups[nodes[o].k] ||= new Map()).set(o, links[k].r); }
    for (const kind of Object.keys(KIND)) {
      const items = groups[kind]; if (!items) continue;
      panel.append(el("h3", { textContent: `${KIND[kind].l} (${items.size})` }));
      const ul = el("ul");
      [...items.entries()].sort((a, b) => nodes[a[0]].t.localeCompare(nodes[b[0]].t)).slice(0, 200).forEach(([o, rel]) => {
        ul.append(el("li", null, el("button", { type: "button", onclick: () => select(o, true) }, dot(color(o)), nodes[o].t, el("small", { textContent: rel.replace(/_/g, " ").replace(/,/g, ", ") }))));
      });
      panel.append(ul);
    }
    panel.classList.add("open");
  }
  function findPath(a, b) {
    const relMask = st.rels.reduce((m, g) => m | (1 << Object.keys(REL).indexOf(g)), 0);
    const prev = new Map([[a, -1]]); let frontier = [a];
    while (frontier.length && !prev.has(b)) {
      const next = [];
      for (const u of frontier) for (const k of adj[u]) { if (!(lmask[k] & relMask)) continue; const v = other(k, u); if (!prev.has(v)) { prev.set(v, u); next.push(v); } }
      frontier = next;
    }
    path = [];
    if (prev.has(b)) { for (let v = b; v !== -1; v = prev.get(v)) path.unshift(v); }
    recompute(); reheat(0.1);
    if (path.length) { fitSoon = 0; fit(path); }
    renderPanel();
  }

  // ------------------------------------------------------------------ search with results list
  const qInput = $("q"), res = $("res");
  let resItems = [], resIdx = -1;
  function matches(text, limit) {
    const t = text.trim().toLowerCase(); if (!t) return [];
    const out = [];
    for (let i = 0; i < N; i++) { const p = lower[i].indexOf(t); if (p >= 0) out.push([p === 0 ? 0 : lower[i][p - 1] === " " ? 1 : 2, -adj[i].length, i]); }
    out.sort((a, b) => a[0] - b[0] || a[1] - b[1] || lower[a[2]].localeCompare(lower[b[2]]));
    return out.slice(0, limit).map((m) => m[2]);
  }
  const bestMatch = (t) => matches(t, 1)[0] ?? -1;
  function renderResults() {
    res.replaceChildren();
    resItems.forEach((i, idx) => {
      const li = el("li", { role: "option", id: "r" + idx, "aria-selected": String(idx === resIdx), onclick: () => choose(i) }, dot(color(i)), nodes[i].t, el("small", { textContent: (KIND[nodes[i].k] || KIND.note).l.replace(/s$/, "") + (vis[i] ? "" : " · hidden") }));
      res.append(li);
    });
    res.classList.toggle("open", resItems.length > 0);
    qInput.setAttribute("aria-expanded", String(resItems.length > 0));
  }
  function choose(i) { resItems = []; renderResults(); qInput.value = ""; query = ""; qInput.blur(); select(i, true); }
  qInput.addEventListener("input", () => { query = qInput.value.trim(); resItems = matches(query, 8); resIdx = resItems.length ? 0 : -1; renderResults(); });
  qInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (resItems.length) { resIdx = (resIdx + (e.key === "ArrowDown" ? 1 : resItems.length - 1)) % resItems.length; renderResults(); } }
    else if (e.key === "Enter" && resIdx >= 0) { e.preventDefault(); choose(resItems[resIdx]); }
    else if (e.key === "Escape") { qInput.value = ""; query = ""; resItems = []; renderResults(); }
  });
  qInput.addEventListener("blur", () => setTimeout(() => { resItems = []; renderResults(); }, 150));
  const onKey = (e) => {
    if (e.key === "/" && document.activeElement !== qInput) { e.preventDefault(); qInput.focus(); }
    else if (e.key === "Escape" && document.activeElement !== qInput) { select(-1); }
  };
  addEventListener("keydown", onKey);

  // ------------------------------------------------------------------ filters drawer
  const drawer = $("drawer");
  $("filters").onclick = () => { const open = !drawer.classList.contains("open"); drawer.classList.toggle("open", open); $("filters").setAttribute("aria-expanded", String(open)); };
  function check(label, on, onChange, extra) {
    const box = el("input", { type: "checkbox", checked: on, onchange: () => onChange(box.checked) });
    return el("label", null, box, ...(extra ? [extra[0]] : []), label, extra ? el("small", { textContent: extra[1] }) : null);
  }
  function renderDrawer() {
    drawer.replaceChildren();
    const counts = {}; for (const n of nodes) counts[n.k] = (counts[n.k] || 0) + 1;
    drawer.append(el("h3", { textContent: "Show" }));
    for (const [k, v] of Object.entries(KIND)) {
      if (!counts[k]) continue;
      drawer.append(check(v.l, st.kinds.includes(k), (on) => { st.kinds = on ? [...st.kinds, k] : st.kinds.filter((x2) => x2 !== k); changed(); }, [dot(v.c), String(counts[k])]));
    }
    const ghosts = nodes.filter((n) => n.g).length;
    drawer.append(check("Notes not created yet", st.ghosts, (on) => { st.ghosts = on; changed(); }, [dot(GHOST), String(ghosts)]));
    drawer.append(el("h3", { textContent: "Connections" }));
    for (const [g, v] of Object.entries(REL)) drawer.append(check(v.l, st.rels.includes(g), (on) => { st.rels = on ? [...st.rels, g] : st.rels.filter((x2) => x2 !== g); changed(); }));
    drawer.append(el("h3", { textContent: "Declutter" }));
    drawer.append(check("Fold single-link nodes into their hub (+N)", st.fold, (on) => { st.fold = on; expanded.clear(); changed(); }));
    drawer.append(check("Labels", st.labels, (on) => { st.labels = on; changed(); }));
    drawer.append(check("Group clusters into islands", st.islands, (on) => { st.islands = on; savePrefs(); store.del("pos"); seed(false); fitSoon = 60; }));
    const val = el("small", { textContent: String(st.minDeg) });
    const range = el("input", { type: "range", min: "0", max: "12", value: String(st.minDeg), "aria-label": "Minimum links", oninput: () => { st.minDeg = +range.value; val.textContent = range.value; changed(); } });
    drawer.append(el("label", null, "Minimum links", val), range, el("p", { className: "hint", textContent: "Hide nodes with fewer links. Selected and path nodes always stay." }));
    drawer.append(el("h3", { textContent: "Layout" }));
    drawer.append(el("div", { className: "row" },
      el("button", { className: "btn small", type: "button", textContent: "Re-run layout", onclick: () => { store.del("pos"); seed(false); fitSoon = 60; } }),
      el("button", { className: "btn small", type: "button", textContent: "Reset filters", onclick: () => { store.del("prefs"); location.reload(); } })));
  }
  function changed() { savePrefs(); recompute(); reheat(0.25); if (selected >= 0) renderPanel(); }

  // ------------------------------------------------------------------ colour lens + legend
  const colorSel = $("color");
  if (colorSel) {
    colorSel.value = st.color;
    colorSel.onchange = () => { st.color = colorSel.value; savePrefs(); renderLegend(); if (selected >= 0) renderPanel(); };
  }
  function renderLegend() { const lg = $("legend"); if (lg) lg.replaceChildren(...legendItems().map(([c, t]) => el("span", null, dot(c), t))); }
  $("fit").onclick = () => fit();

  // ================================================================== Discovery Graph v2 (P25-C6, D03 §C)
  const SVGNS = "http://www.w3.org/2000/svg";
  // 12 px kind glyphs, centred on 0,0: building = organization, briefcase = role, folder = project, calendar = event, cap = school.
  const GLYPH = {
    organization: "M-4 5V-5H4V5Z M-4 5H4 M-2 -3H-1 M1 -3H2 M-2 0H-1 M1 0H2 M-1 5V2H1V5",
    role: "M-5 -2H5V5H-5Z M-2 -2V-4H2V-2 M-5 1H5",
    project: "M-5 -4H-1L0 -2H5V4H-5Z",
    event: "M-5 -3H5V5H-5Z M-5 0H5 M-2 -5V-2 M2 -5V-2",
    school: "M0 -5L6 -2L0 1L-6 -2Z M-3 -0.5V3Q0 5 3 3V-0.5",
  };
  GLYPH.group = GLYPH.organization;
  const STAR = "M0 -5L1.3 -1.3L5 0L1.3 1.3L0 5L-1.3 1.3L-5 0L-1.3 -1.3Z";
  const paths2d = new Map();
  const p2d = (d) => { let p = paths2d.get(d); if (!p) paths2d.set(d, (p = new Path2D(d))); return p; };
  const isSchool = new Uint8Array(N);
  links.forEach((l) => { if (l.r.includes("alumnus_of")) for (const i of [l.s, l.t]) if (nodes[i].k !== "person") isSchool[i] = 1; });
  const hubGlyph = (i) => (isSchool[i] ? "school" : GLYPH[nodes[i].k] ? nodes[i].k : "organization");
  const KIND_WORD = { person: "person", organization: "organization", group: "organization", role: "role", project: "project", event: "event", note: "note", mention: "name" };
  const kindWord = (i) => (isSchool[i] ? "school" : KIND_WORD[nodes[i].k] || nodes[i].k);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const visDeg = (i) => { let d = 0; for (const k of adj[i]) if (evis[k]) d++; return d; };
  const HEALTH_GLYPH = { strong: ["●", "Strong"], cooling: ["◐", "Cooling"], "at-risk": ["▲!", "At Risk"], unscheduled: ["◌", "Unscheduled"] };
  const CIRCLE_BADGE = { inner: ["◉", "Inner"], acolyte: ["✦", "Acolyte"] };

  let ACC = "", MUT = "", SURF = "", FOC = "", BORD = "";
  function tokens() {
    BG = css("--bg"); TEXT = css("--text"); EDGE = css("--edge");
    ACC = css("--accent"); MUT = css("--muted"); SURF = css("--surface") || css("--panel"); FOC = css("--focus") || ACC; BORD = css("--border") || css("--line");
  }
  let themeObs = null;
  if (v2) {
    tokens();
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", tokens);
    themeObs = new MutationObserver(tokens);
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }
  // Screen-pixel half-size of a node's body, including a trusted node's rings.
  function extent(i) {
    const n = nodes[i];
    if (n.hub) return Math.min(11 + Math.log2(1 + n.d) * 1.2, 17);
    if (n.trusted) return n.circle === "inner" ? 14 : 12;
    return n.k === "mention" ? 3 : Math.min(7 + Math.log2(1 + n.d) * 0.6, 9);
  }
  const dimV2 = (i) => i !== selected && ((focusSet !== null && !focusSet.has(i)) || (trustedOnly && !nodes[i].trusted));
  function wrapLabel(t, max) {
    const out = []; let line = "";
    for (const w of t.split(/\s+/)) {
      if (line && (line + " " + w).length > max) { out.push(line); line = w; } else line = line ? line + " " + w : w;
      while (line.length > max * 1.6) { out.push(line.slice(0, max)); line = line.slice(max); }
    }
    if (line) out.push(line);
    return out;
  }
  function rrect(px, py, e, rad) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(px - e, py - e, e * 2, e * 2, rad); else ctx.rect(px - e, py - e, e * 2, e * 2); }
  function drawNodeV2(i) {
    const n = nodes[i], px = x[i] * scale + ox, py = y[i] * scale + oy;
    ctx.globalAlpha = dimV2(i) ? 0.25 : 1; ctx.setLineDash([]);
    if (n.hub) {
      const e = extent(i);
      rrect(px, py, e, 6); ctx.fillStyle = SURF; ctx.fill(); ctx.strokeStyle = MUT; ctx.lineWidth = 2; ctx.stroke();
      ctx.save(); ctx.translate(px, py); ctx.strokeStyle = TEXT; ctx.lineWidth = 1.2; ctx.stroke(p2d(GLYPH[hubGlyph(i)])); ctx.restore();
    } else if (n.trusted) {
      const R = 8;
      ctx.beginPath(); ctx.arc(px, py, R, 0, 6.2832); ctx.fillStyle = ACC; ctx.fill(); ctx.strokeStyle = BG; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.strokeStyle = ACC; ctx.lineWidth = 2;
      if (n.circle === "inner") { // solid double ring
        for (const d of [3, 6]) { ctx.beginPath(); ctx.arc(px, py, R + d, 0, 6.2832); ctx.stroke(); }
      } else { // dashed ring and a four-point star
        ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.arc(px, py, R + 4, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]);
        ctx.save(); ctx.translate(px, py); ctx.scale(0.9, 0.9); ctx.fillStyle = BG; ctx.fill(p2d(STAR)); ctx.restore();
      }
    } else {
      ctx.beginPath(); ctx.arc(px, py, extent(i), 0, 6.2832); ctx.fillStyle = BG; ctx.fill(); ctx.strokeStyle = MUT; ctx.lineWidth = 1.5; ctx.stroke();
    }
    const ring = i === selected || (i === kbd && document.activeElement === canvas);
    if (ring) {
      const e = extent(i) + 4; ctx.globalAlpha = 1; ctx.strokeStyle = FOC; ctx.lineWidth = 4;
      if (n.hub) rrect(px, py, e + 2, 9); else { ctx.beginPath(); ctx.arc(px, py, e + 1, 0, 6.2832); }
      ctx.stroke();
    }
  }
  function drawV2() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1; ctx.setLineDash([]);
    if (!act.length) return;
    const hlOn = hl && Date.now() < hl.until;
    // Edges: hub-to-person solid, person-to-person dashed; incident to a trusted or selected node accented.
    const buckets = new Map();
    for (const k of actLinks) {
      const a = links[k].s, b = links[k].t, na = nodes[a], nb = nodes[b];
      const isHl = hlOn && ((a === hl.a && b === hl.b) || (a === hl.b && b === hl.a));
      const hot = isHl || a === selected || b === selected || na.trusted || nb.trusted;
      const key = (isHl ? 8 : 0) + (hot ? 4 : 0) + (na.hub || nb.hub ? 2 : 0) + (dimV2(a) || dimV2(b) ? 1 : 0) + ((lmask[k] & ~16) !== 0 ? 16 : 0);
      let p = buckets.get(key); if (!p) buckets.set(key, (p = new Path2D()));
      p.moveTo(x[a] * scale + ox, y[a] * scale + oy); p.lineTo(x[b] * scale + ox, y[b] * scale + oy);
    }
    for (const [key, p] of buckets) {
      ctx.globalAlpha = key & 1 ? 0.25 : 1; ctx.setLineDash(key & 2 ? [] : [4, 3]);
      ctx.strokeStyle = key & 8 ? FOC : key & 4 ? ACC : key & 16 ? MUT : BORD; ctx.lineWidth = key & 8 ? 3 : key & 4 ? 2 : key & 16 ? 1.5 : 1;
      ctx.stroke(p);
    }
    ctx.setLineDash([]);
    const onScr = (i) => { const px = x[i] * scale + ox, py = y[i] * scale + oy; return px > -40 && px < W + 40 && py > -40 && py < H + 40; };
    for (let pass = 0; pass < 3; pass++) for (const i of act) {
      const rank = i === selected ? 2 : nodes[i].trusted ? 1 : 0;
      if (rank === pass && onScr(i)) drawNodeV2(i);
    }
    ctx.globalAlpha = 1;
    const near = new Set();
    if (selected >= 0) { near.add(selected); for (const k of adj[selected]) if (evis[k]) near.add(other(k, selected)); }
    drawLabels(selected, near, new Set(), query.toLowerCase(), dimV2, onScr);
  }

  // ---- focus, announcements and host state
  let liveEl = null, barEl = null, listEl = null, emptyEl = null, drawerEl = null, listBtn = null, built = false;
  const hopSync = [null, null]; // [toolbar group, drawer group]
  const say = (t) => { if (liveEl) liveEl.textContent = t; };
  const focusMsg = () => `Showing ${plural(focusSet ? focusSet.size - 1 : 0, "person or place", "people and places")} within ${plural(hops, "hop", "hops")} of ${nodes[selected].t}`;
  function updateFocus() {
    if (selected < 0) { focusSet = null; return; }
    focusSet = new Set(bfs(selected, hops, (k) => evis[k] === 1).keys());
    fitSoon = 0; fit([...focusSet]);
  }
  function describe(i) { const n = nodes[i]; return [n.t, kindWord(i), n.circle === "acolyte" ? "Acolyte" : n.circle === "inner" ? "Inner" : null, plural(visDeg(i), "connection", "connections")].filter(Boolean).join(", "); }
  function announceNode(i) { say(describe(i) + ". " + focusMsg()); }
  const emitState = () => { if (opts.onState) opts.onState({ selectedId: selected >= 0 ? nodes[selected].id : null, hops, trustedOnly }); };
  function setHops(h) {
    hops = h; for (const f of hopSync) if (f) f();
    if (selected >= 0) { updateFocus(); say(focusMsg()); }
    emitState();
  }
  function zoomBy(f) { const wx = (W / 2 - ox) / scale, wy = (H / 2 - oy) / scale; scale = Math.min(Math.max(scale * f, 0.05), 12); ox = W / 2 - wx * scale; oy = H / 2 - wy * scale; }
  function setList(on) {
    listMode = on; canvas.style.display = on ? "none" : "block"; listEl.hidden = !on;
    listBtn.setAttribute("aria-pressed", String(on)); renderList(); say(on ? "Showing the graph as a list" : "Showing the graph");
  }
  function v2Refresh() { if (!built) return; emptyEl.hidden = act.length > 0; if (listMode) renderList(); }

  function renderList() {
    listEl.replaceChildren();
    if (!listMode) return;
    const ul = el("ul", { className: "c-list gv2-list-ul" });
    [...act].sort((a, b) => nodes[a].t.localeCompare(nodes[b].t)).slice(0, 1000).forEach((i) => {
      const d = visDeg(i), nb = adj[i].filter((k) => evis[k]).map((k) => nodes[other(k, i)].t).slice(0, 8);
      ul.append(el("li", null, el("button", { type: "button", className: "c-row gv2-row", onclick: () => select(i, true) },
        el("span", { className: "c-row-title", textContent: `${nodes[i].t}, ${kindWord(i)}, ${plural(d, "connection", "connections")}` }),
        nb.length ? el("span", { className: "c-row-sub", textContent: "Connected to " + nb.join(", ") + (d > 8 ? `, and ${d - 8} more` : "") }) : null)));
    });
    listEl.append(ul);
  }

  // ---- toolbar
  function svgIcon(kind) {
    const s = document.createElementNS(SVGNS, "svg");
    s.setAttribute("viewBox", "-14 -14 28 28"); s.setAttribute("width", "28"); s.setAttribute("height", "28"); s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
    const add = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); s.append(e); return e; };
    if (GLYPH[kind]) { add("rect", { x: "-11", y: "-11", width: "22", height: "22", rx: "6", class: "gv2-s-hub" }); add("path", { d: GLYPH[kind], class: "gv2-s-glyph" }); }
    else if (kind === "person") add("circle", { r: "7", class: "gv2-s-person" });
    else {
      add("circle", { r: "8", class: "gv2-s-acc" });
      if (kind === "inner") { add("circle", { r: "11", class: "gv2-s-ring" }); add("circle", { r: "14", class: "gv2-s-ring" }); }
      else { add("circle", { r: "12", class: "gv2-s-ring gv2-s-dash" }); add("path", { d: STAR, class: "gv2-s-star", transform: "scale(.9)" }); }
    }
    return s;
  }
  function switchBtn(label, on, onToggle) {
    const state = el("span", { className: "gv2-state" });
    const b = el("button", { type: "button", className: "gv2-btn gv2-switch", role: "switch" }, state, el("span", { className: "gv2-label", textContent: label }));
    const paint = () => { b.setAttribute("aria-checked", String(on)); state.textContent = on ? "On" : "Off"; };
    b.onclick = () => { on = !on; paint(); onToggle(on); };
    paint();
    return b;
  }
  function hopsGroup(slot, label) {
    const wrap = el("div", { className: "gv2-seg", role: "radiogroup", "aria-label": label }), btns = [];
    for (const h of [1, 2]) {
      const b = el("button", { type: "button", className: "gv2-btn gv2-radio", role: "radio", textContent: plural(h, "hop", "hops") });
      b.onclick = () => setHops(h);
      b.addEventListener("keydown", (e) => {
        if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(e.key)) return;
        e.preventDefault(); const nh = e.key === "ArrowRight" || e.key === "ArrowDown" ? (hops === 1 ? 2 : 1) : (hops === 2 ? 1 : 2);
        setHops(nh); btns[nh - 1].focus();
      });
      btns.push(b); wrap.append(b);
    }
    hopSync[slot] = () => btns.forEach((b, k) => { const on = hops === k + 1; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; b.classList.toggle("on", on); });
    hopSync[slot]();
    return wrap;
  }
  function buildV2() {
    const host = canvas.parentElement;
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "application"); canvas.setAttribute("aria-roledescription", "network graph");
    canvas.setAttribute("aria-label", "Contacts graph. Arrow keys move between connected nodes. Enter selects. L shows as list.");
    liveEl = el("div", { className: "gv2-sr", role: "status", "aria-live": "polite", "aria-atomic": "true" });
    const hideSw = switchBtn("Hide catch-all hubs (LinkedIn, Baypath)", hideHubs, (on) => { if (opts.onHideCatchAll) opts.onHideCatchAll(on); });
    const hubNote = el("span", { className: "gv2-note", textContent: plural(hiddenHubs, "hub", "hubs") + " hidden" });
    const trustSw = switchBtn("Show only trusted bridges", trustedOnly, (on) => { trustedOnly = on; emitState(); say(on ? "Showing only trusted bridges" : "Showing everyone"); });
    listBtn = el("button", { type: "button", className: "gv2-btn", textContent: "Show as list", "aria-pressed": "false", onclick: () => setList(!listMode) });
    const legend = el("details", { className: "gv2-legend-box" }, el("summary", { className: "gv2-btn", textContent: "Legend" }));
    const ul = el("ul", { className: "gv2-legend-list" });
    for (const [kind, word] of [["organization", "Organization"], ["role", "Role"], ["project", "Project"], ["event", "Event"], ["school", "School"], ["person", "Person"], ["inner", "Inner"], ["acolyte", "Acolyte"]]) ul.append(el("li", null, svgIcon(kind), el("span", { textContent: word })));
    legend.append(ul);
    barEl = el("div", { className: "gv2-bar", role: "group", "aria-label": "Graph controls" },
      el("div", { className: "gv2-cluster" }, hideSw, hubNote), trustSw,
      hopsGroup(0, "Focus distance"),
      el("button", { type: "button", className: "gv2-btn", textContent: "Reset", onclick: () => { select(-1); fit(); say("Selection cleared"); } }),
      listBtn, legend,
      el("button", { type: "button", className: "gv2-btn gv2-zoom", "aria-label": "Zoom in", textContent: "+", onclick: () => zoomBy(1.4) }),
      el("button", { type: "button", className: "gv2-btn gv2-zoom", "aria-label": "Zoom out", textContent: "−", onclick: () => zoomBy(1 / 1.4) }));
    emptyEl = el("p", { className: "gv2-empty", textContent: "No connections to show yet. Link people to organizations or projects to see them here.", hidden: act.length > 0 });
    listEl = el("div", { className: "gv2-list", hidden: true, "aria-label": "Graph as a list", role: "region" });
    drawerEl = el("aside", { className: "gv2-drawer", role: "region", hidden: true });
    (document.querySelector(".bar") || host).append(barEl);
    host.append(liveEl, emptyEl, listEl, drawerEl);
    canvas.addEventListener("keydown", onCanvasKey);
    built = true;
    v2Refresh();
  }

  // ---- keyboard parity on the canvas
  function moveKbd(dx, dy) {
    const cur = kbd >= 0 && vis[kbd] ? kbd : selected >= 0 ? selected : act.length ? act.slice().sort((a, b) => adj[b].length - adj[a].length)[0] : -1;
    if (cur < 0) return;
    if (kbd < 0 || !vis[kbd]) { kbd = cur; announceNode(cur); return; }
    let best = -1, bs = Infinity;
    for (const k of adj[cur]) {
      if (!evis[k]) continue;
      const o = other(k, cur), ex = x[o] - x[cur], ey = y[o] - y[cur], d = Math.hypot(ex, ey) || 1, dot = (ex * dx + ey * dy) / d;
      if (dot <= 0.2) continue;
      const s = d * (2 - dot);
      if (s < bs) { bs = s; best = o; }
    }
    if (best >= 0) { kbd = best; say(describe(best)); const px = x[best] * scale + ox, py = y[best] * scale + oy; if (px < 40 || px > W - 40 || py < 40 || py > H - 40) center(best); }
  }
  function onCanvasKey(e) {
    const k = e.key;
    if (k === "ArrowLeft") moveKbd(-1, 0); else if (k === "ArrowRight") moveKbd(1, 0); else if (k === "ArrowUp") moveKbd(0, -1); else if (k === "ArrowDown") moveKbd(0, 1);
    else if (k === "Enter" || k === " ") { if (kbd >= 0 && vis[kbd]) select(kbd, true); else moveKbd(0, 0); }
    else if (k === "+" || k === "=") zoomBy(1.4); else if (k === "-" || k === "_") zoomBy(1 / 1.4);
    else if (k === "1") setHops(1); else if (k === "2") setHops(2);
    else if (k === "l" || k === "L") setList(!listMode);
    else if (k === "Escape") { select(-1); kbd = -1; say("Selection cleared"); }
    else return;
    e.preventDefault();
  }

  // ---- node-tap bottom drawer (non-modal)
  const LINK_KINDS = [["person", "Person"], ["organization", "Organization"], ["project", "Project"]];
  function suggestFor(kind, text, fromId) {
    if (opts.suggest) { try { return opts.suggest(kind, text, fromId) || []; } catch { return []; } }
    const t = text.toLowerCase(), ok = (k) => (kind === "organization" ? k === "organization" || k === "group" : k === kind);
    return nodes.filter((n) => ok(n.k) && n.id !== fromId && n.t.toLowerCase().includes(t)).slice(0, 6).map((n) => ({ id: n.id, title: n.t }));
  }
  function linkForm(i, collapse) {
    const n = nodes[i];
    let kind = n.hub || n.k !== "person" ? "person" : "organization", idx = -1, items = [];
    const kindSel = el("select", { className: "gv2-field", "aria-label": "Type of link" }, ...LINK_KINDS.map(([v, t]) => el("option", { value: v, textContent: t, selected: v === kind })));
    const input = el("input", { type: "text", className: "gv2-field", role: "combobox", "aria-label": "Search or create", placeholder: "Search or create…", autocomplete: "off", maxLength: 200, "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": "gv2-opts" });
    const list = el("ul", { id: "gv2-opts", className: "gv2-opts", role: "listbox", "aria-label": "Suggestions", hidden: true });
    const relSel = el("select", { className: "gv2-field", "aria-label": "How they are connected" });
    const err = el("p", { className: "c-error gv2-error", id: "gv2-err", hidden: true });
    const showErr = (t) => { err.textContent = t; err.hidden = !t; if (t) input.setAttribute("aria-describedby", "gv2-err"); else input.removeAttribute("aria-describedby"); };
    const fillRel = () => { const rels = opts.relations ? opts.relations(n.id, kind) : []; relSel.replaceChildren(...rels.map(([v, t]) => el("option", { value: v, textContent: t }))); };
    const paintOpts = () => {
      list.replaceChildren(...items.map((it, k) => el("li", { id: "gv2-o" + k, role: "option", className: "gv2-opt", "aria-selected": String(k === idx), textContent: it.create ? `+ Create "${it.title}"` : it.title, onmousedown: (e) => e.preventDefault(), onclick: () => choose(k) })));
      list.hidden = !items.length; input.setAttribute("aria-expanded", String(items.length > 0));
      if (idx >= 0 && items.length) input.setAttribute("aria-activedescendant", "gv2-o" + idx); else input.removeAttribute("aria-activedescendant");
    };
    const refresh = () => {
      const typed = input.value.trim(), found = typed ? suggestFor(kind, typed, n.id).slice(0, 6) : [];
      items = found.map((f) => ({ title: f.title, create: false }));
      if (typed && !found.some((f) => f.title.toLowerCase() === typed.toLowerCase())) items.push({ title: typed, create: true });
      idx = items.length ? 0 : -1; paintOpts();
      if (typed) say(items.length ? plural(items.length, "suggestion", "suggestions") : "No matches");
    };
    function choose(k) { input.value = items[k].title; items = []; idx = -1; paintOpts(); showErr(""); input.focus(); }
    kindSel.onchange = () => { kind = kindSel.value; fillRel(); refresh(); };
    input.addEventListener("input", () => { showErr(""); refresh(); });
    input.addEventListener("keydown", (e) => {
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) { e.preventDefault(); idx = (idx + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length; paintOpts(); }
      else if (e.key === "Enter" && items.length && idx >= 0) { e.preventDefault(); choose(idx); }
      else if (e.key === "Escape" && items.length) { e.stopPropagation(); items = []; idx = -1; paintOpts(); }
    });
    const add = el("button", { type: "button", className: "gv2-btn gv2-primary", textContent: "Add link" });
    add.onclick = async () => {
      const name = input.value.trim();
      if (!name) { showErr("Pick someone to link."); input.focus(); return; }
      if (!opts.onAddLink) return;
      showErr(""); add.disabled = true; add.textContent = "Adding…";
      let res;
      try { res = await opts.onAddLink({ fromId: n.id, name, kind, relation: relSel.value }); } catch { res = { ok: false, error: "Couldn't add the link." }; }
      if (stopped) return;
      add.disabled = false; add.textContent = "Add link";
      if (res && res.ok) collapse(); else showErr((res && res.error) || "Couldn't add the link.");
    };
    fillRel();
    return el("div", { className: "gv2-form" }, kindSel, el("div", { className: "gv2-combo" }, input, list), relSel, err, el("div", { className: "gv2-actions" }, add, el("button", { type: "button", className: "gv2-btn", textContent: "Cancel", onclick: collapse })));
  }
  function renderDrawerV2() {
    if (!built) return;
    drawerEl.replaceChildren(); hopSync[1] = null;
    if (selected < 0) { drawerEl.hidden = true; return; }
    const i = selected, n = nodes[i], d = visDeg(i);
    drawerEl.hidden = false; drawerEl.setAttribute("aria-label", "Selected: " + n.t);
    const head = el("div", { className: "gv2-head" },
      el("h2", { className: "gv2-title", textContent: n.t }),
      el("span", { className: "gv2-chip", textContent: kindWord(i) }),
      n.circle && CIRCLE_BADGE[n.circle] ? el("span", { className: "gv2-chip gv2-circle-" + n.circle }, el("span", { "aria-hidden": "true", textContent: CIRCLE_BADGE[n.circle][0] + " " }), CIRCLE_BADGE[n.circle][1]) : null,
      el("button", { type: "button", className: "gv2-btn gv2-close", "aria-label": "Close", textContent: "✕", onclick: () => { select(-1); canvas.focus(); } }));
    const hg = n.health && HEALTH_GLYPH[n.health];
    const meta = el("p", { className: "gv2-meta" }, el("span", { textContent: n.hub ? plural(d, "member", "members") : plural(d, "connection", "connections") }), hg ? el("span", { className: "gv2-health" }, el("span", { "aria-hidden": "true", textContent: hg[0] + " " }), hg[1]) : null);
    const form = el("div", { className: "gv2-linkbox", hidden: true });
    const linkBtn = el("button", { type: "button", className: "gv2-btn gv2-primary", "aria-expanded": "false", textContent: "+ Link person / org / project here" });
    const collapse = () => { form.hidden = true; form.replaceChildren(); linkBtn.setAttribute("aria-expanded", "false"); linkBtn.focus(); };
    linkBtn.onclick = () => {
      if (!form.hidden) { collapse(); return; }
      form.replaceChildren(linkForm(i, collapse)); form.hidden = false; linkBtn.setAttribute("aria-expanded", "true");
      const f = form.querySelector("input"); if (f) f.focus();
    };
    const canOpen = onOpen && !n.g && n.k !== "mention";
    drawerEl.append(head, meta, hopsGroup(1, "Focus"), onAdd || opts.onAddLink ? linkBtn : null, form,
      canOpen ? el("button", { type: "button", className: "gv2-btn", textContent: "Open card", onclick: () => onOpen(n.id) }) : null);
    drawerEl.onkeydown = (e) => { if (e.key === "Escape") { select(-1); canvas.focus(); } };
  }

  // ------------------------------------------------------------------ start
  window.__supraGraph = { x, y, community, get scale() { return scale; }, get alpha() { return alpha; }, get visible() { return act.length; }, select: (id) => select(byId.get(id) ?? -1, true) };
  resize(); addEventListener("resize", resize);
  seed(true); renderDrawer(); recompute();
  for (let i = 0, n = reduce ? 300 : alpha < 0.5 ? 5 : 80; i < n; i++) tick();
  if (reduce) alpha = 0;
  fit();
  if (v2) buildV2();
  let fitSoon = alpha < 0.5 ? 0 : 40;
  if (v2 && opts.selectId && byId.has(opts.selectId)) {
    select(byId.get(opts.selectId), true);
    if (opts.highlightId && byId.has(opts.highlightId)) hl = { a: byId.get(opts.selectId), b: byId.get(opts.highlightId), until: Date.now() + 2000 };
  }
  const hash = /#n=([a-z0-9]{15})/.exec(location.hash);
  if (hash && byId.has(hash[1])) select(byId.get(hash[1]), true);
  (function frame() {
    if (alpha > 0.003) {
      const t0 = performance.now(); do tick(); while (performance.now() - t0 < 10 && alpha > 0.003);
      if (fitSoon > 0 && !drag && !pinch) { fitSoon--; fit(local ? act : undefined); }
    } else if (!settled) { settled = true; savePositions(); }
    try { if (!listMode) draw(); } catch (err) {
      // v2: a drawing failure is a non-blocking notice and the list view takes over.
      if (!v2) throw err;
      if (opts.onNotify) opts.onNotify("Couldn't draw the graph. Try the list.");
      setList(true);
    }
    if (!stopped) requestAnimationFrame(frame);
  })();
  return {
    destroy() {
      stopped = true; removeEventListener("resize", resize); removeEventListener("keydown", onKey);
      if (v2) { savePositions(); if (themeObs) themeObs.disconnect(); for (const e of [barEl, liveEl, emptyEl, listEl, drawerEl]) if (e) e.remove(); } if (window.__supraGraph?.x === x) delete window.__supraGraph; },
  };
}
  globalThis.mountSupraGraph = mountSupraGraph;
  const embedded = typeof document !== "undefined" && document.getElementById("data");
  if (embedded) mountSupraGraph(JSON.parse(embedded.textContent));
})();
