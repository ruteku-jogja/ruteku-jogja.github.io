/* Eksperimen RuteKu — jalankan: node tools/experiments.js
 * Memakai mesin yang sama dengan aplikasi (js/engine.js), lalu menulis CSV ke results/.
 * E1: A* vs UCS vs BFS pada pasangan asal–tujuan acak (optimalitas & efisiensi)
 * E2: brute force semua rute dengan ≤ 2× naik bus; tidak boleh ada yang lebih cepat dari A*
 * E3: contoh lima kasus penilaian mode Tantang AI
 */
const fs = require('fs');
const path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'data', 'data.json'), 'utf8'));
const M = E.buildModel(data);
const out = (name, rows) => {
  const cols = Object.keys(rows[0]);
  const csv = [cols.join(',')].concat(rows.map((r) => cols.map((c) => JSON.stringify(r[c] ?? '')).join(','))).join('\n');
  fs.writeFileSync(path.join(root, 'results', name), csv + '\n');
};
let seed = 42; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const ids = Object.keys(M.halte);
const H = (id) => M.halte[id].name;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const timeIt = (fn) => { const ts = []; let r; for (let k = 0; k < 5; k++) { const t = process.hrtime.bigint(); r = fn(); ts.push(Number(process.hrtime.bigint() - t) / 1e6); } r.ms = median(ts); return r; };

// ---------------- E1
const e1 = []; const pairs = [];
while (pairs.length < 300) {
  const from = ids[Math.floor(rnd() * ids.length)], to = ids[Math.floor(rnd() * ids.length)];
  if (from === to) continue;
  pairs.push({ from, to, T: (6 + Math.floor(rnd() * 13)) * 60 + Math.floor(rnd() * 4) * 15 });
}
for (const p of pairs) {
  const req = { from: p.from, to: p.to, T: p.T };
  const a = timeIt(() => E.search(M, req, 'astar'));
  const u = timeIt(() => E.search(M, req, 'ucs'));
  const b = timeIt(() => E.bfsFewestBoardings(M, req));
  e1.push({
    asal: H(p.from), tujuan: H(p.to), jam: E.fmt(p.T),
    astar_halte_diperiksa: a.expandedCount, ucs_halte_diperiksa: u.expandedCount, bfs_halte_diperiksa: b.expandedCount,
    astar_biaya: +a.objective.toFixed(3), ucs_biaya: +u.objective.toFixed(3),
    astar_menit: +a.totalMin.toFixed(2), bfs_menit: b.found ? +b.totalMin.toFixed(2) : '',
    astar_naik: a.rides, bfs_naik: b.found ? b.rides : '',
    astar_ms: +a.ms.toFixed(3), ucs_ms: +u.ms.toFixed(3), bfs_ms: +b.ms.toFixed(3),
    astar_sama_ucs: Math.abs(a.objective - u.objective) < 1e-6 ? 1 : 0,
  });
}
out('e1_search.csv', e1);
const same = e1.filter((r) => r.astar_sama_ucs).length;
const avg = (k) => (e1.reduce((s, r) => s + (+r[k] || 0), 0) / e1.length);
const bfsFaster = e1.filter((r) => r.bfs_menit !== '' && r.bfs_menit < r.astar_menit - 1e-6).length;
const bfsSlower = e1.filter((r) => r.bfs_menit !== '' && r.bfs_menit > r.astar_menit + 0.5).length;
console.log(`E1: ${e1.length} pasangan. Biaya A* = UCS di ${same}/${e1.length}.`);
console.log(`    Halte diperiksa rata-rata: A* ${avg('astar_halte_diperiksa').toFixed(1)}, UCS ${avg('ucs_halte_diperiksa').toFixed(1)}, BFS ${avg('bfs_halte_diperiksa').toFixed(1)} (A* hemat ${(100 * (1 - avg('astar_halte_diperiksa') / avg('ucs_halte_diperiksa'))).toFixed(0)}%).`);
console.log(`    BFS (naik paling sedikit) lebih lambat > 0,5 menit dari A* di ${bfsSlower}/${e1.length} pasangan; lebih cepat di ${bfsFaster}.`);

// ---------------- E2: brute force ≤ 2 naik bus (tanpa penalti transit, murni waktu)
function allPlans(from, to) {
  const plans = [];
  const down = (ref, h) => { const r = M.routes[ref]; const i = r.stops.indexOf(h); const res = []; for (let j = i + 1; j <= r.stops.length; j++) res.push(r.stops[j % r.stops.length]); return res; };
  const refs = (h) => [...new Set((M.routesAt[h] || []).map((x) => x.ref))];
  for (const r1 of refs(from)) for (const h1 of down(r1, from)) {
    if (h1 === to) { plans.push([{ type: 'ride', ref: r1, from, to }]); continue; }
    const starts = [h1].concat((M.walk[h1] || []).map((w) => w.to));
    for (const s2 of starts) for (const r2 of refs(s2)) { if (r2 === r1 && s2 === h1) continue; if (down(r2, s2).includes(to)) plans.push([{ type: 'ride', ref: r1, from, to: h1 }, { type: 'ride', ref: r2, from: s2, to }]); }
  }
  return plans;
}
const e2 = []; let violations = 0, checked = 0;
for (const p of pairs.slice(0, 150)) {
  const ai = E.search(M, { from: p.from, to: p.to, T: p.T, beta: 0 }, 'astar');
  const plans = allPlans(p.from, p.to);
  let bestBF = Infinity, n = 0;
  for (const pl of plans) {
    const ev = E.evaluatePlan(M, pl, p.T, { beta: 0 });
    if (!ev.valid) continue; n++; checked++;
    bestBF = Math.min(bestBF, ev.totalMin);
    if (ev.totalMin < ai.totalMin - 1e-6) violations++;
    e2.push({ asal: H(p.from), tujuan: H(p.to), jam: E.fmt(p.T), rencana: pl.map((x) => `${x.ref}:${H(x.from)}>${H(x.to)}`).join(' | '), menit: +ev.totalMin.toFixed(2), astar_menit: +ai.totalMin.toFixed(2), selisih_menit: +(ev.totalMin - ai.totalMin).toFixed(2) });
  }
}
out('e2_bruteforce.csv', e2);
console.log(`E2: ${checked} rute alternatif (≤ 2× naik) dari 150 pasangan dievaluasi. Yang lebih cepat dari A*: ${violations}.`);

// ---------------- E3: lima kasus penilaian Tantang AI
const e3 = [];
const take = (kind, row) => { if (!e3.some((r) => r.kasus === kind)) e3.push(Object.assign({ kasus: kind }, row)); };
for (const p of pairs) {
  const req = { from: p.from, to: p.to, T: p.T };
  const ai = E.search(M, Object.assign({ beta: 0 }, req), 'astar');
  for (const pl of allPlans(p.from, p.to).concat([[{ type: 'ride', ref: '2A', from: p.from, to: p.to }]])) {
    const v = E.judge(M, pl, req);
    take(v.kind, { misi: `${H(p.from)} → ${H(p.to)} ${E.fmt(p.T)}`, rute_pemain: pl.map((x) => `${x.ref}:${H(x.from)}>${H(x.to)}`).join(' | '), skor: v.score ?? '', judul: v.title, pesan: v.msg });
  }
  if (e3.length >= 4) break;
}
// kasus "di luar jam operasional" (R1)
{ const p = pairs[0]; const pl = allPlans(p.from, p.to)[0] || [{ type: 'ride', ref: '1A', from: p.from, to: p.to }]; const v = E.judge(M, pl, { from: p.from, to: p.to, T: 21 * 60 }); take(v.kind + '_R1', { misi: `${H(p.from)} → ${H(p.to)} 21.00`, rute_pemain: pl.map((x) => `${x.ref}:${H(x.from)}>${H(x.to)}`).join(' | '), skor: v.score ?? '', judul: v.title, pesan: v.msg }); }
out('e3_tantang.csv', e3);
console.log(`E3: kasus yang muncul: ${e3.map((r) => r.kasus).join(', ')} (kasus "faster" sengaja tidak pernah muncul bila A* benar).`);

fs.writeFileSync(path.join(root, 'results', 'ringkasan.json'), JSON.stringify({
  e1: { pasangan: e1.length, astar_sama_ucs: same, rata_halte: { astar: +avg('astar_halte_diperiksa').toFixed(1), ucs: +avg('ucs_halte_diperiksa').toFixed(1), bfs: +avg('bfs_halte_diperiksa').toFixed(1) }, bfs_lebih_lambat: bfsSlower },
  e2: { rute_dievaluasi: checked, lebih_cepat_dari_astar: violations },
  e3: e3.map((r) => r.kasus),
}, null, 2));
