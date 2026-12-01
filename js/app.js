/* RuteKu — antarmuka (peta, chat, Tantang AI, Cara AI berpikir) */
(function () {
  'use strict';
  const E = window.RuteKu;
  const DATA = window.RUTEKU_DATA;
  const M = E.buildModel(DATA);
  const fmt = E.fmt;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const H = (id) => M.halte[id];
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const badge = (ref) => `<span class="badge" style="background:${M.routes[ref].color}">${ref}</span>`;
  const refsAt = (h) => [...new Set((M.routesAt[h] || []).map((x) => x.ref))];

  // ------------------------------------------------------------ peta
  const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([-7.79, 110.40], 13);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 19, subdomains: 'abcd',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a> · Data jalur: OSM (ODbL)',
  }).addTo(map);

  const routeLayers = {};
  const allLatLngs = [];
  for (const r of Object.values(M.routes)) {
    const pts = r.stops.map((h) => [H(h).lat, H(h).lon]);
    pts.push(pts[0]);
    routeLayers[r.ref] = L.polyline(pts, { color: r.color, weight: 3.5, opacity: 0.5, interactive: false }).addTo(map);
    allLatLngs.push(...pts);
  }
  const halteLayer = L.layerGroup().addTo(map);
  for (const h of Object.values(M.halte)) {
    const refs = refsAt(h.id);
    const mk = L.circleMarker([h.lat, h.lon], { radius: 4.5, color: M.routes[refs[0]].color, weight: 2, fillColor: '#fff', fillOpacity: 1 });
    mk.bindTooltip(h.name, { direction: 'top', offset: [0, -4] });
    mk.on('click', () => openHaltePopup(h, mk));
    mk.addTo(halteLayer);
  }
  map.fitBounds(L.latLngBounds(allLatLngs), { padding: [30, 30] });

  function openHaltePopup(h, mk) {
    const wc = h.wheelchair === 'yes' ? 'Ramah kursi roda' : h.wheelchair === 'no' ? 'Tidak ramah kursi roda' : h.wheelchair === 'limited' ? 'Akses kursi roda terbatas' : 'Akses kursi roda: tidak ada data';
    const html = `<strong>${esc(h.name)}</strong><br>${refsAt(h.id).map(badge).join(' ')}<br><span class="muted small">${wc}</span>
      <div class="popup-actions"><button data-set="from">Dari sini</button><button data-set="to">Ke sini</button></div>`;
    const pop = L.popup({ offset: [0, -2] }).setLatLng([h.lat, h.lon]).setContent(html).openOn(map);
    setTimeout(() => {
      $$('.popup-actions button', pop.getElement()).forEach((b) => b.addEventListener('click', () => {
        if (state.tab === 'tantang') return;
        showPicker(true);
        $(b.dataset.set === 'from' ? '#pFrom' : '#pTo').value = h.name;
        map.closePopup();
        setSheet('peek');
        if ($('#pFrom').value && $('#pTo').value) $('#picker').requestSubmit();
      }));
    }, 0);
  }

  // legenda / toggle jalur
  const legend = $('#legend');
  for (const r of Object.values(M.routes)) {
    const b = document.createElement('button');
    b.className = 'badge'; b.style.background = r.color; b.textContent = r.ref; b.title = r.name + ` (setiap ±${r.interval} menit)`;
    b.setAttribute('aria-pressed', 'true');
    b.addEventListener('click', () => {
      const on = map.hasLayer(routeLayers[r.ref]);
      if (on) map.removeLayer(routeLayers[r.ref]); else routeLayers[r.ref].addTo(map);
      b.classList.toggle('off', on); b.setAttribute('aria-pressed', String(!on));
    });
    legend.appendChild(b);
  }

  // lapisan hasil
  const resultLayer = L.layerGroup().addTo(map);
  const animLayer = L.layerGroup().addTo(map);
  let animTimer = null;
  const pinIcon = (cls) => L.divIcon({ className: '', html: `<div class="pin ${cls}"></div>`, iconSize: [26, 26], iconAnchor: [13, 26] });

  function legPoints(leg) {
    if (leg.type === 'walk') return [[H(leg.from).lat, H(leg.from).lon], [H(leg.to).lat, H(leg.to).lon]];
    const r = M.routes[leg.ref]; const pts = [];
    for (let k = leg.i0; k <= leg.i1; k++) { const h = H(r.stops[k % r.stops.length]); pts.push([h.lat, h.lon]); }
    return pts;
  }
  function drawLegs(legs, layer, opts) {
    const o = opts || {};
    const bounds = [];
    for (const l of legs) {
      const pts = legPoints(l); bounds.push(...pts);
      if (l.type === 'walk') L.polyline(pts, { color: '#555', weight: 4, dashArray: '2 8', opacity: 0.9 }).addTo(layer);
      else {
        if (o.ghost) L.polyline(pts, { color: '#333', weight: 5, opacity: 0.55, dashArray: '10 8' }).addTo(layer);
        else { L.polyline(pts, { color: '#fff', weight: 10, opacity: 0.9 }).addTo(layer); L.polyline(pts, { color: M.routes[l.ref].color, weight: 6, opacity: 1 }).addTo(layer); }
        if (!o.ghost) for (const p of [pts[0], pts[pts.length - 1]]) L.circleMarker(p, { radius: 6, color: M.routes[l.ref].color, weight: 3, fillColor: '#fff', fillOpacity: 1 }).addTo(layer);
      }
    }
    return bounds;
  }
  function fitTo(points) {
    if (!points.length) return;
    const mobile = window.innerWidth < 900;
    const pad = mobile ? { paddingTopLeft: [30, 80], paddingBottomRight: [30, Math.round(window.innerHeight * 0.48)] } : { paddingTopLeft: [440, 90], paddingBottomRight: [40, 40] };
    map.fitBounds(L.latLngBounds(points), Object.assign({ maxZoom: 15 }, pad));
  }
  function showPins(from, to, layer) {
    L.marker([H(from).lat, H(from).lon], { icon: pinIcon('from'), title: 'Asal: ' + H(from).name }).addTo(layer);
    L.marker([H(to).lat, H(to).lon], { icon: pinIcon('to'), title: 'Tujuan: ' + H(to).name }).addTo(layer);
  }

  // animasi: halte yang diperiksa algoritma menyala satu per satu, lalu rute final digambar
  function animateSearch(result, from, to, after) {
    clearTimeout(animTimer); animLayer.clearLayers(); resultLayer.clearLayers();
    showPins(from, to, resultLayer);
    const seen = []; const set = new Set();
    for (const h of result.expanded || []) if (!set.has(h)) { set.add(h); seen.push(h); }
    const delay = Math.max(18, Math.min(70, 2200 / Math.max(1, seen.length)));
    fitTo(seen.map((h) => [H(h).lat, H(h).lon]).concat([[H(from).lat, H(from).lon], [H(to).lat, H(to).lon]]));
    let k = 0;
    const step = () => {
      if (k < seen.length) {
        const h = H(seen[k]);
        L.circleMarker([h.lat, h.lon], { radius: 7, color: '#e56a00', weight: 2, fillColor: '#ffb066', fillOpacity: 0.85 }).addTo(animLayer);
        k++; animTimer = setTimeout(step, delay);
      } else {
        animTimer = setTimeout(() => {
          animLayer.eachLayer((l) => l.setStyle({ opacity: 0.35, fillOpacity: 0.2 }));
          if (result.found) { const pts = drawLegs(result.legs, resultLayer); fitTo(pts); }
          if (after) after();
        }, 250);
      }
    };
    step();
  }

  // ------------------------------------------------------------ sheet & tab
  const sheet = $('#sheet');
  const state = { tab: 'tanya', last: null };
  function setSheet(mode) { sheet.classList.toggle('expanded', mode === 'expanded'); sheet.classList.toggle('collapsed', mode === 'collapsed'); }
  $('#sheetHandle').addEventListener('click', () => {
    if (sheet.classList.contains('expanded')) setSheet('collapsed');
    else if (sheet.classList.contains('collapsed')) setSheet('peek');
    else setSheet('expanded');
  });
  function showTab(name) {
    state.tab = name;
    $$('.tab').forEach((t) => { const on = t.dataset.tab === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); });
    $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + name));
    if (name === 'tantang' && !game.mission) newMission();
    if (name === 'tantang') redrawGame();
    if (name === 'tanya' && state.last) { resultLayer.clearLayers(); animLayer.clearLayers(); showPins(state.last.req.from, state.last.req.to, resultLayer); if (state.last.astar.found) fitTo(drawLegs(state.last.astar.legs, resultLayer)); }
  }
  $$('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
  $('#btnAbout').addEventListener('click', () => $('#about').showModal());

  // ------------------------------------------------------------ TANYA
  const chat = $('#chat');
  function addMsg(html, who) {
    const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = html; chat.appendChild(d);
    chat.scrollTop = who.includes('answer') ? Math.max(0, d.offsetTop - chat.offsetTop - 8) : chat.scrollHeight; return d;
  }
  const dl = $('#halteList');
  Object.values(M.halte).sort((a, b) => a.name.localeCompare(b.name)).forEach((h) => { const o = document.createElement('option'); o.value = h.name; dl.appendChild(o); });
  const byName = {}; Object.values(M.halte).forEach((h) => (byName[h.name.toLowerCase()] = h.id));

  function showPicker(on) { $('#picker').classList.toggle('hidden', !on); $('#btnPick').classList.toggle('active', on); }
  $('#btnPick').addEventListener('click', () => { const on = $('#picker').classList.contains('hidden'); showPicker(on); if (on) setSheet('expanded'); });
  $('#q').addEventListener('focus', () => { if (window.innerWidth < 900) setSheet('expanded'); });
  $$('#suggest .chip').forEach((c) => c.addEventListener('click', () => submitText(c.dataset.q)));
  $('#composer').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#q').value.trim(); if (v) { submitText(v); $('#q').value = ''; } });
  $('#picker').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = byName[$('#pFrom').value.trim().toLowerCase()] || (E.matchPlace(M, $('#pFrom').value).id);
    const t = byName[$('#pTo').value.trim().toLowerCase()] || (E.matchPlace(M, $('#pTo').value).id);
    if (!f || !t) { addMsg('Halte belum dikenali. Pilih dari daftar yang muncul saat mengetik.', 'bot'); return; }
    const [hh, mm] = ($('#pTime').value || '07:00').split(':').map(Number);
    const q = { from: { id: f, score: 1, via: 'dipilih', query: H(f).name }, to: { id: t, score: 1, via: 'dipilih', query: H(t).name }, T: hh * 60 + mm, noTransfer: $('#pNoTransfer').checked, wheelchair: $('#pWheel').checked };
    addMsg(`${esc(H(f).name)} → ${esc(H(t).name)}, ${fmt(q.T)}${q.noTransfer ? ', tanpa transit' : ''}${q.wheelchair ? ', kursi roda' : ''}`, 'user');
    run(q);
  });

  function submitText(text) {
    addMsg(esc(text), 'user');
    const q = E.parseQuestion(M, text, nowMin());
    if (!q.fromText || !q.toText) {
      addMsg('Saya belum menangkap asal dan tujuannya. Coba pola <em>"dari [tempat] ke [tempat] jam [jam]"</em>, atau tekan ikon lokasi untuk memilih halte dari daftar.', 'bot');
      return;
    }
    const missing = [];
    if (!q.from.id) missing.push(['asal', q.fromText, q.from.guess]);
    if (!q.to.id) missing.push(['tujuan', q.toText, q.to.guess]);
    if (missing.length) {
      const parts = missing.map(([k, txt, g]) => `${k} "<strong>${esc(txt)}</strong>"${g ? `. Mungkin maksudnya <strong>${esc(H(g).name)}</strong>?` : ''}`);
      const d = addMsg(`Saya belum yakin dengan ${parts.join('; dan ')}<div class="actions">${missing.filter((m) => m[2]).length === missing.length ? '<button class="chip solid" data-act="accept">Ya, pakai itu</button>' : ''}<button class="chip" data-act="pick">Pilih dari daftar</button></div>`, 'bot');
      const acc = $('[data-act=accept]', d);
      if (acc) acc.addEventListener('click', () => { if (!q.from.id) q.from = { id: q.from.guess, score: q.from.score, via: 'tebakan', query: q.fromText }; if (!q.to.id) q.to = { id: q.to.guess, score: q.to.score, via: 'tebakan', query: q.toText }; run(q); });
      $('[data-act=pick]', d).addEventListener('click', () => { showPicker(true); setSheet('expanded'); });
      return;
    }
    run(q);
  }

  function run(q, opts) {
    let note = '';
    if (q.T == null) {
      const n = nowMin();
      if (n >= 330 && n <= 1230) { q.T = n; note = `Jam tidak disebut, saya pakai jam sekarang (${fmt(n)}).`; }
      else { q.T = 420; note = 'Jam tidak disebut dan sekarang di luar jam operasional, jadi saya pakai 07.00.'; }
    }
    if (q.from.id === q.to.id) { addMsg('Asal dan tujuannya halte yang sama. Coba tujuan lain, ya.', 'bot'); return; }
    const typing = addMsg('<span class="typing"><i></i><i></i><i></i></span>', 'bot');
    setTimeout(() => {
      typing.remove();
      const res = E.ask(M, q); res.q = q; state.last = res;
      const x = E.explain(M, res);
      renderAnswer(res, x, note);
      renderThinking(res);
      animateSearch(res.astar, res.req.from, res.req.to);
      if (window.innerWidth < 900) setSheet('peek');
    }, opts && opts.instant ? 0 : 350);
  }

  function renderAnswer(res, x, note) {
    const A = res.astar;
    let legsHtml = '';
    if (A.found) legsHtml = '<ol class="legs">' + A.legs.map((l, i) => `<li>${l.type === 'walk' ? '<span class="walk">jalan</span>' : badge(l.ref)}<span>${esc(x.steps[i])}</span></li>`).join('') + '</ol>';
    const html = `${note ? `<p class="muted small">${esc(note)}</p>` : ''}
      <h3>${esc(x.headline)}</h3>${legsHtml}
      <div class="why-title">Kenapa rute ini?</div>
      <ul class="why">${x.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      <div class="actions">
        ${A.found ? '<button class="chip" data-act="later">Kalau berangkat 1 jam lagi?</button>' : '<button class="chip" data-act="morning">Coba jam 07.00</button>'}
        ${A.found && A.transfers > 0 && !res.q.noTransfer ? '<button class="chip" data-act="nt">Tanpa transit</button>' : ''}
        <button class="chip" data-act="think">Lihat cara AI berpikir</button>
        ${A.found ? '<button class="chip" data-act="replay">Putar ulang animasi</button>' : ''}
      </div>`;
    const d = addMsg(html, 'bot answer');
    const q = res.q;
    const on = (act, fn) => { const b = $(`[data-act=${act}]`, d); if (b) b.addEventListener('click', fn); };
    on('later', () => { const q2 = Object.assign({}, q, { T: q.T + 60 }); addMsg(`Kalau berangkat ${fmt(q2.T)}?`, 'user'); run(q2); });
    on('morning', () => { const q2 = Object.assign({}, q, { T: 420 }); addMsg('Kalau berangkat 07.00?', 'user'); run(q2); });
    on('nt', () => { const q2 = Object.assign({}, q, { noTransfer: true }); addMsg('Tanpa transit saja.', 'user'); run(q2); });
    on('think', () => { showTab('pikir'); setSheet('expanded'); });
    on('replay', () => animateSearch(res.astar, res.req.from, res.req.to));
  }

  // ------------------------------------------------------------ CARA AI BERPIKIR
  function renderThinking(res) {
    const q = res.q, A = res.astar, U = res.ucs, B = res.bfs;
    const viaTxt = (p) => p.via === 'alias' ? 'kamus alias' : p.via === 'fuzzy' ? 'kemiripan teks' : p.via === 'tebakan' ? 'tebakan, dikonfirmasi' : 'dipilih dari daftar';
    const meter = (s) => `<span class="meter" title="${Math.round(s * 100)}%"><span style="width:${Math.round(s * 100)}%"></span></span>`;
    const ruleItems = res.kb.trace.filter((t) => !t.quiet).map((t) => `<li><span class="rule-id">${t.rule}</span>${esc(t.why)}<br><code>${esc(t.fact)}</code></li>`);
    const r2 = res.kb.trace.filter((t) => t.rule === 'R2');
    const transferHubs = {};
    r2.forEach((t) => { const m = /transit_mungkin\((\d+),/.exec(t.fact); if (m) transferHubs[m[1]] = true; });
    const hubNames = Object.keys(transferHubs).map((h) => H(h).name);
    ruleItems.push(`<li><span class="rule-id">R2</span>Menurunkan ${r2.length} fakta <code>transit_mungkin</code> di ${hubNames.length} halte, misalnya ${esc(hubNames.slice(0, 4).join(', '))}.</li>`);
    const r3 = res.kb.trace.filter((t) => t.rule === 'R3');
    if (r3.length) ruleItems.push(`<li><span class="rule-id">R3</span>${r3.length} halte tidak ramah kursi roda dihindari untuk naik, turun, dan transit.</li>`);
    const row = (name, r, cls) => r.found
      ? `<tr class="${cls || ''}"><td>${name}</td><td class="num">${r.expandedCount}</td><td class="num">${Math.round(r.totalMin)} mnt</td><td class="num">${r.rides}×</td><td class="num">${r.ms != null ? r.ms.toFixed(1) : '–'} ms</td></tr>`
      : `<tr><td>${name}</td><td class="num">${r.expandedCount}</td><td colspan="3">tidak ketemu</td></tr>`;
    const saving = A.found && U.found ? Math.round((1 - A.expandedCount / U.expandedCount) * 100) : 0;
    const firstRows = res.firstOptions.map((o) => `<tr><td>${badge(o.ref)}</td><td class="num">${Math.round(o.totalMin)} mnt</td><td class="num">${o.transfers}×</td></tr>`).join('');
    $('#thinking').innerHTML = `
      <section class="card think-sec">
        <p class="kicker">1 · Yang saya pahami</p>
        <dl class="understood">
          <dt>Asal</dt><dd>${esc(H(res.req.from).name)} ${q.from.query && q.from.via !== 'dipilih' ? `<span class="muted small">dari "${esc(q.from.query)}" · ${viaTxt(q.from)}</span>${meter(q.from.score)}` : ''}</dd>
          <dt>Tujuan</dt><dd>${esc(H(res.req.to).name)} ${q.to.query && q.to.via !== 'dipilih' ? `<span class="muted small">dari "${esc(q.to.query)}" · ${viaTxt(q.to)}</span>${meter(q.to.score)}` : ''}</dd>
          <dt>Berangkat</dt><dd>${fmt(res.T)}</dd>
          <dt>Preferensi</dt><dd>${[q.noTransfer ? 'tanpa transit' : null, q.wheelchair ? 'kursi roda' : null].filter(Boolean).join(', ') || 'tidak ada'}</dd>
        </dl>
      </section>
      <section class="card think-sec">
        <p class="kicker">2 · Aturan yang aktif (forward chaining)</p>
        <ul class="facts">${ruleItems.join('')}</ul>
      </section>
      <section class="card think-sec">
        <p class="kicker">3 · Bagaimana rute dicari</p>
        <p class="small muted">Biaya = menit perjalanan (tunggu + di bus + jalan) + β × naik bus, dengan β = ${res.req.beta} menit. Heuristik A* = jarak garis lurus ÷ kecepatan bus, tidak pernah melebihi waktu sebenarnya (admissible).</p>
        <table class="algo">
          <thead><tr><th>Algoritma</th><th class="num">Halte diperiksa</th><th class="num">Waktu</th><th class="num">Naik</th><th class="num">Hitung</th></tr></thead>
          <tbody>${row('A*', A, 'win')}${row('UCS', U)}${row('BFS', B)}</tbody>
        </table>
        ${A.found && U.found ? `<p class="small">${Math.abs(A.objective - U.objective) < 1e-6 ? '✓ Biaya A* sama dengan UCS, jadi rute A* optimal.' : '⚠ Biaya A* berbeda dengan UCS.'} A* memeriksa ${saving}% lebih sedikit halte. BFS mencari jumlah naik bus paling sedikit, bukan waktu tercepat.</p>` : ''}
        <div class="actions"><button class="chip" data-anim="astar">Animasi A*</button><button class="chip" data-anim="ucs">Animasi UCS</button><button class="chip" data-anim="bfs">Animasi BFS</button></div>
      </section>
      ${firstRows ? `<section class="card think-sec"><p class="kicker">4 · Kalau naik jalur lain dulu</p><table class="algo"><thead><tr><th>Jalur pertama</th><th class="num">Waktu</th><th class="num">Transit</th></tr></thead><tbody>${firstRows}</tbody></table></section>` : ''}
      <p class="small muted">Jadwal adalah perkiraan dari interval OSM. Data © OpenStreetMap contributors.</p>`;
    $$('[data-anim]', $('#thinking')).forEach((b) => b.addEventListener('click', () => {
      const r = { astar: A, ucs: U, bfs: B }[b.dataset.anim];
      if (window.innerWidth < 900) setSheet('collapsed');
      animateSearch(r, res.req.from, res.req.to);
    }));
  }

  // ------------------------------------------------------------ TANTANG AI
  const game = { mission: null, steps: [], verdict: null };
  function newMission() {
    game.mission = E.randomMission(M); game.steps = []; game.verdict = null; redrawGame();
  }
  function curHalte() { return game.steps.length ? game.steps[game.steps.length - 1].to : game.mission.from; }
  function playerLegs() { const ev = E.evaluatePlan(M, game.steps, game.mission.T, { beta: 0 }); return ev.valid ? ev.legs : []; }

  function redrawGame() {
    const m = game.mission; if (!m) return;
    $('#mission').innerHTML = `<p class="kicker">Misi</p>
      <div class="route-line"><span>${esc(H(m.from).name)}</span><span class="arrow">→</span><span>${esc(H(m.to).name)}</span></div>
      <p class="small muted">Berangkat ${fmt(m.T)}. Pilih jalur dan halte turun seperti penumpang sungguhan. Bus yang mengantar, kamu yang memutuskan.</p>
      <div class="actions"><button class="secondary" id="gNew">Misi baru</button></div>`;
    $('#gNew').addEventListener('click', newMission);
    const here = curHalte();
    const done = here === m.to;
    // pilihan jalur: di halte ini + halte berdekatan (jalan kaki)
    const opts = [];
    for (const ref of refsAt(here)) opts.push({ ref, from: here, walk: null });
    for (const w of M.walk[here] || []) for (const ref of refsAt(w.to)) opts.push({ ref, from: w.to, walk: w.m });
    const stepsHtml = game.steps.map((s, i) => `<li>${badge(s.ref)}<span>${esc(H(s.from).name)} → ${esc(H(s.to).name)}</span></li>`).join('');
    $('#builder').innerHTML = `<p class="kicker">Rute kamu</p>
      <ul class="steps">${stepsHtml || '<li class="muted">Belum ada langkah.</li>'}</ul>
      ${done ? `<p class="small"><strong>Kamu sudah sampai di tujuan.</strong> Nilai rutemu?</p>` : `
        <p class="small muted">Posisi sekarang: <strong>${esc(H(here).name)}</strong></p>
        <label class="sr-only" for="gRoute">Naik jalur</label>
        <select id="gRoute">${opts.map((o, i) => `<option value="${i}">Naik Jalur ${o.ref}${o.walk ? ` di ${esc(H(o.from).name)} (jalan ${o.walk} m)` : ''}</option>`).join('')}</select>
        <label class="sr-only" for="gStop">Turun di</label>
        <select id="gStop"></select>`}
      <div class="row-btn">
        ${done ? '' : '<button class="primary" id="gAdd">Tambah langkah</button>'}
        ${game.steps.length ? '<button class="secondary" id="gUndo">Batalkan langkah</button>' : ''}
        ${game.steps.length ? `<button class="${done ? 'primary' : 'secondary'}" id="gJudge">Nilai rute saya</button>` : ''}
      </div>`;
    const fillStops = () => {
      const o = opts[+$('#gRoute').value]; const r = M.routes[o.ref]; const i = r.stops.indexOf(o.from);
      const list = [];
      for (let j = i + 1; j <= r.stops.length; j++) { const h = r.stops[j % r.stops.length]; list.push({ h, n: j - i }); }
      $('#gStop').innerHTML = list.map((x) => `<option value="${x.h}"${x.h === m.to ? ' selected' : ''}>Turun di ${esc(H(x.h).name)} (${x.n} halte)${x.h === m.to ? ' ★ tujuan' : ''}</option>`).join('');
    };
    if (!done && opts.length) { fillStops(); $('#gRoute').addEventListener('change', fillStops); }
    if ($('#gAdd')) $('#gAdd').addEventListener('click', () => { const o = opts[+$('#gRoute').value]; game.steps.push({ type: 'ride', ref: o.ref, from: o.from, to: $('#gStop').value }); game.verdict = null; redrawGame(); });
    if ($('#gUndo')) $('#gUndo').addEventListener('click', () => { game.steps.pop(); game.verdict = null; redrawGame(); });
    if ($('#gJudge')) $('#gJudge').addEventListener('click', () => { game.verdict = E.judge(M, game.steps, { from: m.from, to: m.to, T: m.T }); redrawGame(); if (window.innerWidth < 900) setSheet('expanded'); });
    renderVerdict();
    // peta
    resultLayer.clearLayers(); animLayer.clearLayers();
    showPins(m.from, m.to, resultLayer);
    const pts = [[H(m.from).lat, H(m.from).lon], [H(m.to).lat, H(m.to).lon]];
    if (game.verdict && game.verdict.ai && game.verdict.ai.found) pts.push(...drawLegs(game.verdict.ai.legs, resultLayer));
    pts.push(...drawLegs(playerLegs(), resultLayer, { ghost: !!game.verdict }));
    fitTo(pts);
  }

  function renderVerdict() {
    const v = game.verdict; const box = $('#verdict');
    if (!v) { box.innerHTML = ''; return; }
    const cls = v.kind === 'invalid' ? 'bad' : (v.score >= 90 ? 'good' : v.score >= 70 ? 'mid' : 'bad');
    const aiSteps = v.ai && v.ai.found ? E.describeLegs(M, v.ai.legs) : [];
    box.innerHTML = `<div class="verdict ${cls}">
      <h3>${esc(v.title)}</h3>
      ${v.score != null ? `<div class="score"><b>${v.score}</b><div class="bar"><span style="width:${v.score}%"></span></div><span class="small">${esc(v.label || '')}</span></div>` : ''}
      <p>${esc(v.msg)}</p>
      ${aiSteps.length ? `<div class="why-title">Rute saya (${Math.round(v.ai.totalMin)} menit)</div><ol class="legs">${v.ai.legs.map((l, i) => `<li>${l.type === 'walk' ? '<span class="walk">jalan</span>' : badge(l.ref)}<span>${esc(aiSteps[i])}</span></li>`).join('')}</ol>` : ''}
      <p class="small muted">Di peta: garis berwarna = rute AI, garis putus-putus gelap = rutemu.</p>
      <div class="actions"><button class="secondary" id="gAgain">Coba lagi misi ini</button><button class="primary" id="gNext">Misi berikutnya</button></div>
    </div>`;
    $('#gAgain').addEventListener('click', () => { game.steps = []; game.verdict = null; redrawGame(); });
    $('#gNext').addEventListener('click', newMission);
  }

  // dukungan "Tambahkan ke layar utama"
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
