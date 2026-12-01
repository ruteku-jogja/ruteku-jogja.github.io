/* RuteKu — mesin AI (search + aturan + penjelasan)
 * Berjalan di browser (window.RuteKu) dan di Node (module.exports) untuk pengujian.
 * Materi: P1–2 agen, P4–5 search (A*, UCS, BFS; binary search untuk "harus sampai jam X"), P6 aturan + forward chaining.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- utilitas
  const EARTH = 6371000;
  const rad = (x) => (x * Math.PI) / 180;
  function haversine(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH * Math.asin(Math.sqrt(h));
  }
  const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
  const fmt = (min) => {
    const m = Math.round(min) % 1440;
    return String(Math.floor(m / 60)).padStart(2, '0') + '.' + String(m % 60).padStart(2, '0');
  };

  class MinHeap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(item, pri) {
      const a = this.a; a.push([pri, item]); let i = a.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
    }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last; let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top;
    }
  }

  // ---------------------------------------------------------------- model
  const DEFAULTS = {
    speedKmh: 20,        // kecepatan rata-rata bus (asumsi, bisa dikalibrasi)
    detour: 1.3,         // faktor jalan berkelok terhadap garis lurus
    dwellMin: 0.5,       // berhenti di tiap halte
    walkKmh: 4.5,
    walkMaxM: 250,       // jarak jalan kaki maksimum untuk pindah halte
    beta: 5,             // penalti tiap naik bus (menit); dinaikkan ke 30 bila "tanpa transit"
  };

  function buildModel(data, options) {
    const o = Object.assign({}, DEFAULTS, options || {});
    const halte = {};
    for (const [id, v] of Object.entries(data.halte)) {
      halte[id] = { id, name: v[0], lat: v[1], lon: v[2], wheelchair: v[3] || '' };
    }
    const routes = {};
    const routesAt = {}; // halteId -> [{ref, i}]
    for (const r of data.routes) {
      const stops = r.stops.map(String);
      const seg = [], off = [0];
      for (let i = 0; i < stops.length; i++) {
        const a = halte[stops[i]], b = halte[stops[(i + 1) % stops.length]];
        const ride = (haversine(a, b) * o.detour) / (o.speedKmh * 1000 / 60) + o.dwellMin;
        seg.push(ride);
        off.push(off[i] + ride);
      }
      const [open, close] = r.hours.split('-').map(toMin);
      routes[r.ref] = { ref: r.ref, name: r.name, color: r.color || '#555', interval: r.interval, open, close, stops, seg, off };
      stops.forEach((h, i) => (routesAt[h] = routesAt[h] || []).push({ ref: r.ref, i }));
    }
    // tautan jalan kaki antar-halte berdekatan
    const walk = {};
    const ids = Object.keys(halte);
    for (const a of ids) for (const b of ids) {
      if (a === b) continue;
      const d = haversine(halte[a], halte[b]);
      if (d <= o.walkMaxM) (walk[a] = walk[a] || []).push({ to: b, m: Math.round(d), min: (d * 1.2) / (o.walkKmh * 1000 / 60) });
    }
    return { o, halte, routes, routesAt, walk };
  }

  // waktu tunggu bus jalur r di indeks i bila tiba di halte pada menit T (null bila tidak ada bus lagi)
  // Jam operasional (OSM opening_hours) dianggap berlaku di setiap halte: penumpang bisa naik
  // selama bus melewati halte itu di antara jam buka dan jam tutup.
  function waitAt(model, ref, i, T) {
    const r = model.routes[ref];
    const t0 = Math.max(T, r.open);
    const k = Math.max(0, Math.ceil((t0 - r.open - r.off[i]) / r.interval - 1e-9));
    const pass = r.open + k * r.interval + r.off[i];
    if (pass > r.close) return null;
    return pass - T;
  }

  // ---------------------------------------------------------------- basis pengetahuan (P6)
  // Fakta berupa string sederhana; aturan diterapkan dengan forward chaining sampai tidak ada fakta baru.
  const RULES = [
    {
      id: 'R1', text: 'jam_berangkat(T) ∧ di_luar_jam_operasional(J, T) → jalur_tidak_tersedia(J)',
      fire(ctx) {
        const out = [];
        for (const r of Object.values(ctx.model.routes)) {
          if (ctx.T > r.close) out.push({ fact: `jalur_tidak_tersedia(${r.ref})`, why: `Jalur ${r.ref} melayani penumpang ${fmt(r.open)}–${fmt(r.close)}, sedangkan jam berangkat ${fmt(ctx.T)}.` });
        }
        return out;
      },
    },
    {
      id: 'R2', text: 'halte_di(H, J1) ∧ halte_di(H, J2) ∧ J1≠J2 → transit_mungkin(H, J1, J2)',
      fire(ctx) {
        const out = [];
        for (const [h, list] of Object.entries(ctx.model.routesAt)) {
          const refs = [...new Set(list.map((x) => x.ref))];
          for (const a of refs) for (const b of refs) if (a !== b) out.push({ fact: `transit_mungkin(${h},${a},${b})`, why: `${ctx.model.halte[h].name} dilewati jalur ${a} dan ${b}.`, quiet: true });
        }
        return out;
      },
    },
    {
      id: 'R3', text: 'pengguna_kursi_roda ∧ ¬ramah_difabel(H) → hindari(H)',
      fire(ctx) {
        if (!ctx.facts.has('pengguna_kursi_roda')) return [];
        return Object.values(ctx.model.halte).filter((h) => h.wheelchair === 'no')
          .map((h) => ({ fact: `hindari(${h.id})`, why: `${h.name} tercatat tidak ramah kursi roda di OSM.`, quiet: true }));
      },
    },
    {
      id: 'R4', text: 'preferensi(tanpa_transit) → beta(tinggi)',
      fire(ctx) {
        return ctx.facts.has('preferensi(tanpa_transit)') ? [{ fact: 'beta(tinggi)', why: 'Pengguna tidak mau transit, jadi setiap transit diberi penalti 30 menit.' }] : [];
      },
    },
    {
      id: 'R5', text: 'tujuan_tempat(P) ∧ halte_terdekat(P, H) → halte_tujuan(H)',
      fire(ctx) {
        const out = [];
        for (const f of ctx.facts) {
          const m = /^halte_terdekat\((asal|tujuan),(\d+)\)$/.exec(f);
          if (m) out.push({ fact: `halte_${m[1]}(${m[2]})`, why: `Tempat ${m[1]} dipetakan ke ${ctx.model.halte[m[2]].name}.` });
        }
        return out;
      },
    },
  ];

  function forwardChain(model, initialFacts, T) {
    const facts = new Set(initialFacts);
    const trace = [];
    const ctx = { model, facts, T };
    let changed = true, rounds = 0;
    while (changed && rounds < 10) {
      changed = false; rounds++;
      for (const rule of RULES) {
        for (const d of rule.fire(ctx)) {
          if (!facts.has(d.fact)) { facts.add(d.fact); changed = true; trace.push({ rule: rule.id, ruleText: rule.text, ...d }); }
        }
      }
    }
    return { facts, trace };
  }

  // backward chaining kecil: buktikan sebuah tujuan dari fakta + aturan R2
  function canTransfer(model, h, j1, j2) {
    const has = (ref) => (model.routesAt[h] || []).some((x) => x.ref === ref);
    return { goal: `transit_mungkin(${h},${j1},${j2})`, proven: j1 !== j2 && has(j1) && has(j2), via: 'R2', sub: [`halte_di(${h},${j1})`, `halte_di(${h},${j2})`] };
  }

  // ---------------------------------------------------------------- pencarian (P4–5)
  // State: "S:h" = berdiri di halte h; "B:ref:i" = di dalam bus jalur ref di posisi i.
  function search(model, req, algo) {
    const { from, to, T } = req;
    const o = model.o;
    const beta = req.beta != null ? req.beta : o.beta;
    const avoid = req.avoid || new Set();
    const blocked = req.blockedRoutes || new Set();
    const vmax = o.speedKmh * 1000 / 60; // m/menit
    const goal = model.halte[to];
    const hFn = algo === 'astar' ? (h) => haversine(model.halte[h], goal) / vmax : () => 0;
    const halteOf = (s) => (s[0] === 'S' ? s.slice(2) : model.routes[s.split(':')[1]].stops[+s.split(':')[2] % model.routes[s.split(':')[1]].stops.length]);

    const start = 'S:' + from;
    const best = { [start]: 0 };
    const info = { [start]: { g: 0, t: T, prev: null, act: null } };
    const pq = new MinHeap(); pq.push(start, hFn(from));
    const closed = new Set();
    const expanded = []; let maxFrontier = 1;

    while (pq.size) {
      maxFrontier = Math.max(maxFrontier, pq.size);
      const [, s] = pq.pop();
      if (closed.has(s)) continue;
      closed.add(s);
      const cur = info[s];
      const h = halteOf(s);
      expanded.push(h);
      if (s === 'S:' + to) return finish(model, req, s, info, expanded, maxFrontier, algo);

      const nexts = [];
      if (s[0] === 'S') {
        // naik bus (kecuali di halte yang dihindari, selain halte asal)
        if (!(avoid.has(h) && h !== from)) {
          for (const { ref, i } of model.routesAt[h] || []) {
            if (blocked.has(ref)) continue;
            if (req.firstRoute && cur.prev === null && ref !== req.firstRoute) continue;
            const w = waitAt(model, ref, i, cur.t);
            if (w === null) continue;
            nexts.push({ s: `B:${ref}:${i}`, dt: w, dg: w + beta, act: { type: 'board', ref, i, halte: h, wait: w } });
          }
        }
        // jalan kaki ke halte dekat
        for (const wl of model.walk[h] || []) {
          if (avoid.has(wl.to) && wl.to !== to) continue;
          nexts.push({ s: 'S:' + wl.to, dt: wl.min, dg: wl.min, act: { type: 'walk', from: h, to: wl.to, m: wl.m } });
        }
      } else {
        const [, ref, is] = s.split(':'); const i = +is; const r = model.routes[ref];
        if (i + 1 <= r.stops.length) {
          const ns = `B:${ref}:${i + 1}`; // indeks n = kembali ke terminal (akhir putaran)
          nexts.push({ s: ns, dt: r.seg[i], dg: r.seg[i], act: { type: 'ride', ref, i } });
        }
        if (i > 0 && !(avoid.has(h) && h !== to)) nexts.push({ s: 'S:' + h, dt: 0, dg: 0, act: { type: 'alight', ref, i, halte: h } });
      }
      for (const n of nexts) {
        const g = cur.g + n.dg;
        if (best[n.s] === undefined || g < best[n.s] - 1e-9) {
          best[n.s] = g;
          info[n.s] = { g, t: cur.t + n.dt, prev: s, act: n.act };
          pq.push(n.s, g + hFn(halteOf(n.s)));
        }
      }
    }
    return { found: false, algo, expanded, expandedCount: expanded.length, maxFrontier };
  }

  function finish(model, req, goalState, info, expanded, maxFrontier, algo) {
    const acts = []; let s = goalState;
    while (info[s].prev) { acts.push(info[s].act); s = info[s].prev; }
    acts.reverse();
    const legs = actsToLegs(model, acts);
    const plan = legs.map((l) => (l.type === 'walk' ? { type: 'walk', from: l.from, to: l.to } : { type: 'ride', ref: l.ref, from: l.from, to: l.to }));
    const ev = evaluatePlan(model, plan, req.T, { beta: req.beta });
    return { found: true, algo, legs: ev.legs, plan, totalMin: ev.totalMin, arrive: ev.arrive, rides: ev.rides, transfers: ev.transfers, objective: info[goalState].g, expanded, expandedCount: new Set(expanded).size, expansions: expanded.length, maxFrontier };
  }

  function actsToLegs(model, acts) {
    const legs = []; let ride = null;
    for (const a of acts) {
      if (a.type === 'board') ride = { type: 'ride', ref: a.ref, from: a.halte, i0: a.i, i1: a.i };
      else if (a.type === 'ride') ride.i1 = a.i + 1;
      else if (a.type === 'alight') { const r = model.routes[ride.ref]; ride.to = r.stops[ride.i1 % r.stops.length]; legs.push(ride); ride = null; }
      else if (a.type === 'walk') legs.push({ type: 'walk', from: a.from, to: a.to });
    }
    return legs;
  }

  // BFS: paling sedikit naik bus (0-1 BFS; jalan kaki tidak dihitung naik)
  function bfsFewestBoardings(model, req) {
    const { from, to } = req; const blocked = req.blockedRoutes || new Set();
    const dist = { [from]: 0 }, prev = {}; const dq = [from]; const expanded = []; let maxFrontier = 1;
    while (dq.length) {
      maxFrontier = Math.max(maxFrontier, dq.length);
      const h = dq.shift(); expanded.push(h);
      if (h === to) break;
      for (const wl of model.walk[h] || []) if (dist[wl.to] === undefined || dist[h] < dist[wl.to]) { dist[wl.to] = dist[h]; prev[wl.to] = { type: 'walk', from: h, to: wl.to }; dq.unshift(wl.to); }
      for (const { ref, i } of model.routesAt[h] || []) {
        if (blocked.has(ref)) continue;
        const r = model.routes[ref];
        for (let j = i + 1; j <= r.stops.length; j++) {
          const h2 = r.stops[j % r.stops.length];
          if (dist[h2] === undefined) { dist[h2] = dist[h] + 1; prev[h2] = { type: 'ride', ref, from: h, to: h2 }; dq.push(h2); }
        }
      }
    }
    if (dist[to] === undefined) return { found: false, algo: 'bfs', expanded, expandedCount: expanded.length, maxFrontier };
    const plan = []; let x = to; while (x !== from) { plan.unshift(prev[x]); x = prev[x].from; }
    const ev = evaluatePlan(model, plan, req.T, { beta: req.beta });
    return { found: ev.valid, algo: 'bfs', plan, legs: ev.legs, totalMin: ev.totalMin, arrive: ev.arrive, rides: ev.rides, transfers: ev.transfers, objective: ev.objective, expanded, expandedCount: new Set(expanded).size, expansions: expanded.length, maxFrontier, invalid: ev.valid ? null : ev.error };
  }

  // ---------------------------------------------------------------- evaluasi rencana (dipakai AI & pemain)
  // plan: [{type:'ride', ref, from, to} | {type:'walk', from, to}]
  function evaluatePlan(model, plan, T0, opts) {
    const beta = opts && opts.beta != null ? opts.beta : model.o.beta;
    let t = T0, rides = 0; const legs = [];
    const H = (id) => model.halte[id] ? model.halte[id].name : id;
    for (let k = 0; k < plan.length; k++) {
      const p = plan[k];
      const prevTo = k === 0 ? null : plan[k - 1].to;
      if (prevTo && p.from !== prevTo) {
        const near = (model.walk[prevTo] || []).some((w) => w.to === p.from);
        if (!near) return { valid: false, error: { rule: 'R2', msg: `Langkah ${k + 1} dimulai di ${H(p.from)}, padahal kamu turun di ${H(prevTo)}. Transit harus di halte yang sama atau yang berdekatan (≤ ${model.o.walkMaxM} m).` } };
        const w = model.walk[prevTo].find((x) => x.to === p.from);
        legs.push({ type: 'walk', from: prevTo, to: p.from, depart: t, arrive: t + w.min, min: w.min, m: w.m, auto: true }); t += w.min;
      }
      if (p.type === 'walk') {
        const w = (model.walk[p.from] || []).find((x) => x.to === p.to);
        if (!w) return { valid: false, error: { rule: 'R2', msg: `${H(p.from)} dan ${H(p.to)} terlalu jauh untuk jalan kaki.` } };
        legs.push({ type: 'walk', from: p.from, to: p.to, depart: t, arrive: t + w.min, min: w.min, m: w.m }); t += w.min; continue;
      }
      const r = model.routes[p.ref];
      if (!r) return { valid: false, error: { rule: 'R2', msg: `Jalur ${p.ref} tidak ada di data.` } };
      const n = r.stops.length;
      const iFroms = r.stops.map((h, i) => (h === p.from ? i : -1)).filter((i) => i >= 0);
      if (!iFroms.length) return { valid: false, error: { rule: 'R2', msg: `Jalur ${p.ref} tidak berhenti di ${H(p.from)}.`, hint: hintRoutes(model, p.from) } };
      const iTos = r.stops.map((h, i) => (h === p.to ? i : -1)).filter((i) => i >= 0);
      if (!iTos.length) return { valid: false, error: { rule: 'R2', msg: `Jalur ${p.ref} tidak berhenti di ${H(p.to)}.`, hint: hintRoutes(model, p.to) } };
      let bestPair = null;
      for (const i of iFroms) for (let j0 of iTos) { const j = j0 > i ? j0 : (j0 === 0 ? n : -1); if (j > i && (!bestPair || j - i < bestPair[1] - bestPair[0])) bestPair = [i, j]; }
      if (!bestPair) return { valid: false, error: { rule: 'R2', msg: `Di jalur ${p.ref}, ${H(p.to)} dilewati sebelum ${H(p.from)} (putarannya searah), jadi tidak bisa langsung. Coba jalur lain atau transit.` } };
      const [i, j] = bestPair;
      const w = waitAt(model, p.ref, i, t);
      if (w === null) return { valid: false, error: { rule: 'R1', msg: `Saat tiba di ${H(p.from)} (${fmt(t)}), jalur ${p.ref} sudah tidak beroperasi (jam ${fmt(r.open)}–${fmt(r.close)}).` } };
      const depart = t + w; const rideMin = r.off[j] - r.off[i];
      legs.push({ type: 'ride', ref: p.ref, from: p.from, to: p.to, i0: i, i1: j, wait: w, depart, arrive: depart + rideMin, rideMin, stops: j - i, color: r.color });
      t = depart + rideMin; rides++;
    }
    const totalMin = t - T0;
    return { valid: true, legs, totalMin, arrive: t, rides, transfers: Math.max(0, rides - 1), objective: totalMin + beta * rides };
  }

  function hintRoutes(model, h) {
    const refs = [...new Set((model.routesAt[h] || []).map((x) => x.ref))];
    return refs.length ? `${model.halte[h].name} dilewati jalur ${refs.join(', ')}.` : '';
  }

  // ---------------------------------------------------------------- pemahaman bahasa (parser + pencocokan tempat)
  const ALIASES = {
    'ugm': 'Halte GIK UGM', 'kampus ugm': 'Halte GIK UGM', 'gik': 'Halte GIK UGM', 'gik ugm': 'Halte GIK UGM', 'kampus biru': 'Halte GIK UGM',
    'sardjito': 'Halte RS Sardjito (Timur)', 'rs sardjito': 'Halte RS Sardjito (Timur)',
    'malioboro': 'Malioboro 1', 'jalan malioboro': 'Malioboro 1', 'beringharjo': 'Malioboro 3', 'pasar beringharjo': 'Malioboro 3',
    'titik nol': 'Malioboro 3', 'nol kilometer': 'Malioboro 3', 'vredeburg': 'Malioboro 3', 'kraton': 'Malioboro 3', 'keraton': 'Malioboro 3',
    'tugu': 'Mangkubumi 2', 'stasiun tugu': 'Mangkubumi 2', 'stasiun yogyakarta': 'Mangkubumi 2',
    'bandara': 'Bandara Adisutjipto', 'adisutjipto': 'Bandara Adisutjipto', 'adisucipto': 'Bandara Adisutjipto',
    'prambanan': 'Terminal Prambanan', 'candi prambanan': 'Terminal Prambanan',
    'amplaz': 'Ambarrukmo Plaza 1', 'ambarrukmo': 'Ambarrukmo Plaza 1', 'jec': 'Halte JEC', 'kotagede': 'TPB Lapangan Karang',
    'giwangan': 'Halte Terminal Giwangan', 'terminal giwangan': 'Halte Terminal Giwangan', 'condongcatur': 'Terminal Condong Catur', 'condong catur': 'Terminal Condong Catur',
    'jombor': 'Terminal Jombor', 'ngabean': 'Terminal Ngabean', 'kridosono': 'Kridosono', 'kotabaru': 'Kridosono',
    'uny': 'Halte Jl. Colombo (UNY)', 'gembira loka': 'Halte Gembira Loka', 'kebun binatang': 'Halte Gembira Loka', 'upn': 'Halte RRU TJ (UPN)',
    'pakuwon': 'Halte Pakuwon Mall Jogja', 'pakuwon mall': 'Halte Pakuwon Mall Jogja', 'tamansari': 'Tamansari', 'taman sari': 'Tamansari',
    'jcm': 'TPB PDAM Monjali', 'monjali': 'Halte RRU Monjali 1', 'transmart': 'Transmart Maguwo', 'kalasan': 'Pasar Kalasan',
  };
  const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const stripHalte = (s) => norm(s).replace(/\b(halte|tpb|tj|terminal|portabel)\b/g, ' ').replace(/\s+/g, ' ').trim();
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  function similarity(q, name) {
    const a = stripHalte(q), b = stripHalte(name);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (b.includes(a) || a.includes(b)) return 0.9 * Math.min(a.length, b.length) / Math.max(a.length, b.length) + 0.1;
    return 1 - lev(a, b) / Math.max(a.length, b.length);
  }
  function matchPlace(model, text) {
    const q = norm(text);
    const byName = {}; for (const h of Object.values(model.halte)) byName[h.name] = h.id;
    if (ALIASES[q] && byName[ALIASES[q]]) return { id: byName[ALIASES[q]], score: 1, via: 'alias', query: text };
    // alias yang muncul sebagai bagian kalimat ("kampus ugm bulaksumur")
    for (const [k, v] of Object.entries(ALIASES).sort((a, b) => b[0].length - a[0].length)) {
      if (new RegExp('\\b' + k + '\\b').test(q) && byName[v]) return { id: byName[v], score: 0.95, via: 'alias', query: text };
    }
    let best = null;
    for (const h of Object.values(model.halte)) {
      const s = similarity(q, h.name);
      if (!best || s > best.score) best = { id: h.id, score: s, via: 'fuzzy', query: text };
    }
    return best && best.score >= 0.55 ? best : { id: null, score: best ? best.score : 0, via: 'none', query: text, guess: best && best.id };
  }

  function parseQuestion(model, text, nowMin) {
    let t = ' ' + norm(text) + ' ';
    const out = { raw: text, from: null, to: null, T: null, arriveBy: null, noTransfer: false, wheelchair: false, notes: [] };
    // batas tiba (F4): "harus sampai jam 8", "tiba sebelum jam 07 30", "sebelum pukul 9 pagi".
    // Frasa ini dibuang dari kalimat supaya tidak terbaca sebagai jam berangkat atau bagian nama tempat.
    const by = /(?:(?:harus|biar|supaya|agar|mau|pengen|ingin) )?(?:(?:sampai|sampe|nyampe|tiba)(?: di (?:sana|tujuan|kampus|kantor|sekolah))? (?:sebelum )?|sebelum )(?:jam|pukul|pkl) (\d{1,2})(?: (\d{2}))?(?: (pagi|siang|sore|malam))?/.exec(t);
    if (by) {
      let h = +by[1]; const mi = by[2] ? +by[2] : 0; const part = by[3];
      if ((part === 'sore' || part === 'malam') && h < 12) h += 12;
      if (part === 'siang' && h < 11) h += 12;
      if (h <= 24 && mi < 60) out.arriveBy = h * 60 + mi;
      t = t.slice(0, by.index) + ' ' + t.slice(by.index + by[0].length);
    }
    // jam
    let m = /(?:jam|pukul|pkl)\s*(\d{1,2})(?:\s+(\d{2}))?\s*(pagi|siang|sore|malam)?/.exec(t) || /\b(\d{1,2}) (\d{2})\s*(pagi|siang|sore|malam)?\b/.exec(t);
    if (m) {
      let h = +m[1]; const mi = m[2] ? +m[2] : 0; const part = m[3];
      if ((part === 'sore' || part === 'malam') && h < 12) h += 12;
      if (part === 'siang' && h < 11) h += 12;
      if (h <= 24 && mi < 60) out.T = h * 60 + mi;
    } else if (/\bsekarang\b/.test(t) && nowMin != null) out.T = nowMin;
    else if (/\bpagi\b/.test(t)) out.T = 7 * 60;
    else if (/\bsiang\b/.test(t)) out.T = 12 * 60;
    else if (/\bsore\b/.test(t)) out.T = 16 * 60;
    else if (/\bmalam\b/.test(t)) out.T = 19 * 60;
    if (/tanpa transit|ga mau transit|gak mau transit|tidak mau transit|nggak mau transit|langsung saja|sekali naik/.test(t)) out.noTransfer = true;
    if (/kursi roda|difabel|disabilitas/.test(t)) out.wheelchair = true;
    // asal dan tujuan
    const stop = '(?= jam | pukul | pkl | berangkat | besok | nanti | sekarang | tanpa | pakai | naik | pagi | siang | sore | malam | dengan | ga | gak | tidak | nggak | $)';
    let fm = new RegExp(' dari (.+?) (?:ke|menuju|sampai|sampe|tujuan) (.+?)' + stop).exec(t);
    if (!fm) { const g = new RegExp(' (?:ke|menuju) (.+?) dari (.+?)' + stop).exec(t); if (g) fm = [g[0], g[2], g[1]]; }
    if (!fm) fm = new RegExp(' (?:mau |pengen |ingin )?(?:pergi )?(.+?) (?:ke|menuju) (.+?)' + stop).exec(t);
    if (fm) { out.fromText = fm[1].trim(); out.toText = fm[2].trim(); out.from = matchPlace(model, out.fromText); out.to = matchPlace(model, out.toText); }
    return out;
  }

  // ---------------------------------------------------------------- agen: perceive → think → act
  // perceive: pertanyaan → fakta awal → forward chaining → permintaan pencarian
  function prepare(model, q) {
    const T = q.T != null ? q.T : 7 * 60;
    const facts = [`jam_berangkat(${T})`];
    if (q.noTransfer) facts.push('preferensi(tanpa_transit)');
    if (q.wheelchair) facts.push('pengguna_kursi_roda');
    if (q.from && q.from.id) facts.push(`halte_terdekat(asal,${q.from.id})`);
    if (q.to && q.to.id) facts.push(`halte_terdekat(tujuan,${q.to.id})`);
    const kb = forwardChain(model, facts, T);
    const blocked = new Set([...kb.facts].filter((f) => f.startsWith('jalur_tidak_tersedia')).map((f) => f.slice(21, -1)));
    const avoid = new Set([...kb.facts].filter((f) => f.startsWith('hindari(')).map((f) => f.slice(8, -1)));
    const beta = kb.facts.has('beta(tinggi)') ? 30 : model.o.beta;
    return { T, kb, req: { from: q.from.id, to: q.to.id, T, beta, blockedRoutes: blocked, avoid } };
  }

  function ask(model, q) {
    if (q.arriveBy != null && q.T == null) return askArriveBy(model, q);
    const { T, kb, req } = prepare(model, q);
    const { from, blockedRoutes: blocked } = req;
    // waktu komputasi diukur berulang (median dari 7 kali) supaya adil antar-algoritma
    const timeIt = (fn) => { const ts = []; let r; for (let k = 0; k < 7; k++) { const t0 = now(); r = fn(); ts.push(now() - t0); } ts.sort((a, b) => a - b); r.ms = ts[3]; return r; };
    const astar = timeIt(() => search(model, req, 'astar'));
    const ucs = timeIt(() => search(model, req, 'ucs'));
    const bfs = timeIt(() => bfsFewestBoardings(model, req));
    // kontrafaktual per jalur pertama: "kalau naik jalur X dulu?"
    const firstOptions = [];
    for (const ref of [...new Set((model.routesAt[from] || []).map((x) => x.ref))]) {
      if (blocked.has(ref)) continue;
      const r = search(model, Object.assign({}, req, { firstRoute: ref }), 'astar');
      if (r.found) firstOptions.push({ ref, totalMin: r.totalMin, transfers: r.transfers, legs: r.legs, plan: r.plan });
    }
    // kontrafaktual untuk penjelasan (T4):
    // (a) tanpa jalur utama: rute terbaik bila jalur yang paling lama dinaiki tidak ada;
    // (b) ketinggalan bus: tiba di halte naik sesaat setelah bus pertama berangkat.
    let without = null, missed = null;
    const rides = astar.found ? astar.legs.filter((l) => l.type === 'ride') : [];
    if (rides.length) {
      const main = rides.reduce((a, b) => (b.rideMin > a.rideMin ? b : a));
      const r = search(model, Object.assign({}, req, { blockedRoutes: new Set([...blocked, main.ref]) }), 'astar');
      without = { ref: main.ref, found: r.found, totalMin: r.found ? r.totalMin : null, transfers: r.found ? r.transfers : null, refs: r.found ? [...new Set(r.legs.filter((l) => l.type === 'ride').map((l) => l.ref))] : [] };
      const first = rides[0];
      const atStop = first.depart - first.wait; // saat tiba di halte naik
      const r2 = search(model, Object.assign({}, req, { T: T + (first.depart - atStop) + 0.5 }), 'astar');
      missed = { ref: first.ref, depart: first.depart, latest: T + (first.depart - atStop), found: r2.found, arrive: r2.found ? r2.arrive : null };
    }
    return { T, req, kb, astar, ucs, bfs, firstOptions, without, missed, arriveBy: null };
  }

  // F4: "harus sampai jam X" → jam berangkat PALING LAMBAT yang masih tiba tepat waktu.
  // Di model ini berangkat lebih lambat tidak pernah membuat tiba lebih awal (penumpang bisa menunggu bus),
  // jadi jam tiba naik monoton terhadap jam berangkat dan cukup dicari dengan binary search (±8 kali A*).
  function latestDeparture(model, q) {
    const D = q.arriveBy;
    const arriveAt = (T) => { const r = search(model, prepare(model, Object.assign({}, q, { T })).req, 'astar'); return r.found ? r.arrive : Infinity; };
    let lo = Math.max(0, D - 240), hi = D;
    if (arriveAt(lo) > D) return null;
    while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (arriveAt(mid) <= D) lo = mid; else hi = mid; }
    return lo;
  }
  function askArriveBy(model, q) {
    const T = latestDeparture(model, q);
    // tidak mungkin tepat waktu: tampilkan rute paling awal (berangkat saat bus mulai beroperasi)
    const open = Math.min(...Object.values(model.routes).map((r) => r.open));
    const res = ask(model, Object.assign({}, q, { T: T === null ? Math.max(open, q.arriveBy - 240) : T, arriveBy: null }));
    res.arriveBy = q.arriveBy;
    res.arriveByFail = T === null;
    return res;
  }
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // ---------------------------------------------------------------- penjelasan (template, grounded)
  function describeLegs(model, legs) {
    const H = (id) => model.halte[id].name;
    return legs.map((l) => (l.type === 'walk'
      ? `Jalan kaki ${l.m} m dari ${H(l.from)} ke ${H(l.to)} (±${Math.ceil(l.min)} menit).`
      : `Naik Jalur ${l.ref} dari ${H(l.from)} pukul ${fmt(l.depart)} (tunggu ±${Math.round(l.wait)} menit), turun di ${H(l.to)} pukul ${fmt(l.arrive)} (${l.stops} halte).`));
  }

  function explain(model, res) {
    const H = (id) => model.halte[id].name;
    const A = res.astar;
    if (!A.found) {
      const r1 = res.kb.trace.filter((x) => x.rule === 'R1');
      // banyak jalur dengan jam yang sama: ringkas jadi satu kalimat per jam operasional
      const byHours = {};
      for (const x of r1) { const r = model.routes[x.fact.slice(21, -1)]; const k = `${fmt(r.open)}–${fmt(r.close)}`; (byHours[k] = byHours[k] || []).push(r.ref); }
      const r1Why = Object.entries(byHours).map(([k, refs]) => `${refs.length === Object.keys(model.routes).length ? `Semua ${refs.length} jalur` : `Jalur ${refs.join(', ')}`} melayani penumpang ${k}, sedangkan jam berangkat ${fmt(res.T)}. Coba berangkat lebih pagi.`);
      return { headline: 'Maaf, saya tidak menemukan rute untuk jam itu.', steps: [], why: r1.length ? r1Why : [`Tidak ada kombinasi jalur dalam data (${Object.keys(model.routes).join(', ')}) yang menghubungkan kedua halte.`] };
    }
    const steps = describeLegs(model, A.legs);
    const transferTxt = A.transfers === 0 ? 'tanpa transit' : `${A.transfers}× transit`;
    let headline = `Perkiraan ${Math.round(A.totalMin)} menit, ${transferTxt}. Tiba ±${fmt(A.arrive)}.`;
    const why = [];
    if (res.arriveBy != null) {
      if (res.arriveByFail) {
        headline = `Tidak ada rute yang tiba sebelum ${fmt(res.arriveBy)}. Paling cepat tiba ±${fmt(A.arrive)}.`;
        why.push(`Berangkat ${fmt(res.T)} pun baru tiba ±${fmt(A.arrive)}, ${Math.round(A.arrive - res.arriveBy)} menit setelah batas. Bus Trans Jogja mulai beroperasi ${fmt(Math.min(...Object.values(model.routes).map((r) => r.open)))} dan saya hanya mencari sampai 4 jam sebelum batas.`);
      } else {
        headline = `Berangkat paling lambat ${fmt(res.T)} supaya tiba ±${fmt(A.arrive)} (batas ${fmt(res.arriveBy)}).`;
        why.push(`Jam berangkat dicari dengan binary search: berangkat ${fmt(res.T)} masih tiba ${fmt(A.arrive)}, sedangkan berangkat ${fmt(res.T + 1)} sudah lewat dari ${fmt(res.arriveBy)} karena harus menunggu bus berikutnya.`);
      }
    }
    // alternatif jalur pertama: hanya yang rutenya benar-benar berbeda, paling banyak tiga yang tercepat
    const same = JSON.stringify(A.plan);
    const alts = res.firstOptions.filter((o) => o.legs[0] && o.plan[0].ref !== (A.plan.find((p) => p.type === 'ride') || {}).ref && JSON.stringify(o.plan) !== same)
      .sort((a, b) => a.totalMin - b.totalMin).slice(0, 3);
    for (const o of alts) {
      const diff = Math.round(o.totalMin - A.totalMin);
      const w = Math.round(o.legs.find((l) => l.type === 'ride').wait);
      if (diff > 0) why.push(`Kalau naik Jalur ${o.ref} dulu: ${Math.round(o.totalMin)} menit${o.transfers ? `, ${o.transfers}× transit` : ''} (${diff} menit lebih lama; ${w >= 1 ? `tunggu bus ±${w} menit` : 'bus langsung datang'}${o.transfers ? ', lalu transit' : ''}).`);
      else if (diff === 0) why.push(`Naik Jalur ${o.ref} dulu juga ${Math.round(o.totalMin)} menit; rute di atas dipilih karena transitnya ${A.transfers <= o.transfers ? 'tidak lebih banyak' : 'sama'}.`);
    }
    if (res.bfs.found && res.bfs.rides < A.rides) {
      why.push(`Rute dengan paling sedikit naik bus (BFS) hanya ${res.bfs.rides}× naik, tetapi ${Math.round(res.bfs.totalMin)} menit. Saya memilih yang lebih cepat${res.req.beta >= 30 ? '' : '; bilang "tanpa transit" kalau kamu lebih suka sekali naik'}.`);
    }
    if (res.req.beta >= 30 && A.transfers > 0) why.unshift(`Kamu minta tanpa transit, tetapi tidak ada satu jalur pun yang menghubungkan ${H(res.req.from)} dan ${H(res.req.to)} secara langsung. Ini rute dengan transit paling sedikit.`);
    // tanpa jalur utama: seberapa penting jalur ini
    const W = res.without;
    if (W && !W.found) why.push(`Jalur ${W.ref} adalah kunci rute ini: tanpa jalur itu, tidak ada rute lain yang sampai pada jam tersebut.`);
    else if (W) {
      const d = Math.round(W.totalMin - A.totalMin);
      const via = W.refs.map((r) => 'Jalur ' + r).join(' + ');
      if (d >= 1) why.push(`Tanpa Jalur ${W.ref}, rute terbaik berikutnya (lewat ${via}) butuh ${Math.round(W.totalMin)} menit, ${d} menit lebih lama.`);
      else if (via) why.push(`Lewat ${via} juga sekitar ${Math.round(W.totalMin)} menit; rute di atas dipilih karena ${W.transfers > A.transfers ? 'transitnya lebih sedikit' : 'sedikit lebih cepat'}.`);
    }
    // ketinggalan bus: seberapa ketat jadwalnya
    const X = res.missed;
    if (X && X.found && res.arriveBy == null && X.arrive - A.arrive >= 2) {
      why.push(`Bus Jalur ${X.ref} yang dinaiki lewat pukul ${fmt(X.depart)}. Kalau tertinggal, kamu baru tiba ±${fmt(X.arrive)} (${Math.round(X.arrive - A.arrive)} menit lebih lambat), jadi usahakan sudah di halte sebelum ${fmt(X.latest)}.`);
    }
    const refsAtFrom = [...new Set((model.routesAt[res.req.from] || []).map((x) => x.ref))];
    if (refsAtFrom.length === 1 && why.length < 2) why.push(`${H(res.req.from)} hanya dilewati Jalur ${refsAtFrom[0]}, jadi keputusan utamanya adalah di mana turun${A.transfers ? ' dan transit' : ''}.`);
    if (!why.length) why.push('Hanya rute ini yang masuk akal dari halte asal pada jam tersebut.');
    return { headline, steps, why };
  }

  // ---------------------------------------------------------------- tantangan (mode Tantang AI)
  function judge(model, playerPlan, req0) {
    // mode tantangan dinilai murni dengan waktu (beta = 0), supaya adil dan A* pasti optimal
    // beta sangat kecil hanya untuk memecah seri: bila sama cepat, AI memilih naik bus lebih sedikit
    const req = Object.assign({}, req0, { beta: 0.01 });
    const ai = search(model, req, 'astar');
    const ev = evaluatePlan(model, playerPlan, req.T, { beta: 0 });
    const H = (id) => model.halte[id].name;
    if (!ev.valid) return { kind: 'invalid', ai, ev, score: null, title: 'Rutemu belum bisa dipakai', msg: ev.error.msg + (ev.error.hint ? ' ' + ev.error.hint : ''), rule: ev.error.rule };
    if (!ai.found) return { kind: 'invalid', ai, ev, score: null, title: 'Tidak ada bus pada jam itu', msg: 'Pada jam tersebut tidak ada bus yang bisa dinaiki menurut jam operasional (aturan R1).', rule: 'R1' };
    const lastTo = playerPlan[playerPlan.length - 1].to;
    if (lastTo !== req.to) return { kind: 'invalid', ai, ev, score: null, title: 'Belum sampai tujuan', msg: `Rutemu berakhir di ${H(lastTo)}, sedangkan tujuannya ${H(req.to)}.` };
    const p = ev.totalMin, a = ai.totalMin;
    const score = Math.min(100, Math.round((a / p) * 100));
    const label = score >= 100 ? 'Sempurna' : score >= 90 ? 'Hampir optimal' : score >= 70 ? 'Lumayan' : 'Coba lagi';
    const same = JSON.stringify(playerPlan.filter((x) => x.type === 'ride')) === JSON.stringify(ai.plan.filter((x) => x.type === 'ride'));
    if (p < a - 0.5) return { kind: 'faster', ai, ev, score: 100, label: 'Lebih cepat dari AI?!', title: 'Rutemu lebih cepat dari rute saya', msg: `Rutemu ${Math.round(a - p)} menit lebih cepat. Itu berarti ada yang salah dalam perhitungan saya (misalnya heuristik atau penalti transit). Kasus ini dicatat untuk diperiksa.` };
    if (same) return { kind: 'same', ai, ev, score: 100, label, title: 'Sempurna! Sama dengan rute terbaik saya', msg: `${Math.round(p)} menit. Untuk memastikannya, A* memeriksa ${ai.expandedCount} halte.` };
    if (Math.abs(p - a) <= 0.5) return { kind: 'equal', ai, ev, score: 100, label, title: 'Beda rute, sama cepatnya', msg: `Rutemu ${Math.round(p)} menit, sama dengan rute saya. Ada lebih dari satu rute terbaik; saya memilih ${ai.transfers <= ev.transfers ? 'yang transitnya tidak lebih banyak' : 'salah satunya'}.` };
    // lebih lambat: cari langkah pertama yang berbeda
    const pr = playerPlan.filter((x) => x.type === 'ride'), ar = ai.plan.filter((x) => x.type === 'ride');
    let k = 0; while (k < pr.length && k < ar.length && pr[k].ref === ar[k].ref && pr[k].to === ar[k].to) k++;
    const pl = ev.legs.filter((l) => l.type === 'ride'), al = ai.legs.filter((l) => l.type === 'ride');
    let detail = '';
    if (k < pr.length && k < ar.length) {
      if (pr[k].ref !== ar[k].ref) detail = `Bedanya di langkah ${k + 1}: kamu naik Jalur ${pr[k].ref} (tunggu ±${Math.round(pl[k].wait)} menit), saya naik Jalur ${ar[k].ref} (tunggu ±${Math.round(al[k].wait)} menit).`;
      else detail = `Bedanya di langkah ${k + 1}: kamu turun di ${H(pr[k].to)}, saya turun di ${H(ar[k].to)}.`;
    } else if (pr.length > ar.length) detail = `Kamu naik bus ${pr.length}×, saya cukup ${ar.length}×. Transit tambahan menambah waktu tunggu.`;
    const waitP = pl.reduce((s, l) => s + l.wait, 0), waitA = al.reduce((s, l) => s + l.wait, 0);
    return { kind: 'slower', ai, ev, score, label, title: `${label}: ${Math.round(p - a)} menit lebih lama`, msg: `Rutemu ${Math.round(p)} menit, rute saya ${Math.round(a)} menit. ${detail} Total menunggu: kamu ±${Math.round(waitP)} menit, saya ±${Math.round(waitA)} menit.` };
  }

  // misi acak yang menarik (butuh pilihan yang tidak trivial)
  function randomMission(model, rng) {
    const ids = Object.keys(model.halte).filter((h) => (model.routesAt[h] || []).length);
    const rnd = rng || Math.random;
    for (let tries = 0; tries < 200; tries++) {
      const from = ids[Math.floor(rnd() * ids.length)], to = ids[Math.floor(rnd() * ids.length)];
      if (from === to || haversine(model.halte[from], model.halte[to]) < 2500) continue;
      const T = (6 + Math.floor(rnd() * 12)) * 60 + [0, 15, 30, 45][Math.floor(rnd() * 4)];
      const r = search(model, { from, to, T, beta: 0 }, 'astar');
      const refs = new Set((model.routesAt[from] || []).map((x) => x.ref));
      if (r.found && r.totalMin <= 75 && (refs.size >= 2 || r.transfers >= 1)) return { from, to, T };
    }
    return null;
  }

  const api = { DEFAULTS, buildModel, waitAt, forwardChain, canTransfer, RULES, search, bfsFewestBoardings, evaluatePlan, parseQuestion, matchPlace, prepare, ask, latestDeparture, explain, describeLegs, judge, randomMission, haversine, fmt, toMin };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RuteKu = api;
})(typeof window !== 'undefined' ? window : this);
