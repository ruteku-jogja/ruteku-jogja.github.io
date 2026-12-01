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
  // warna teks di atas warna jalur: gelap untuk warna pucat (mis. 4B #C1D5A5), putih untuk warna pekat
  const inkOn = (hex) => {
    const n = parseInt(hex.slice(1), 16); const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? '#14211f' : '#fff';
  };
  const badge = (ref) => `<span class="badge" style="background:${M.routes[ref].color};color:${inkOn(M.routes[ref].color)}">${ref}</span>`;
  const byRef = (a, b) => a.localeCompare(b, undefined, { numeric: true }); // 1A, 1B, 2A, …, 8, 10, 15
  const refsAt = (h) => [...new Set((M.routesAt[h] || []).map((x) => x.ref))].sort(byRef);
  const isMobile = () => window.innerWidth < 900;
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const fmtDist = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ROUTE_REFS = Object.keys(M.routes).sort(byRef);
  const SHAPES = {}; DATA.routes.forEach((r) => { if (r.shape) SHAPES[r.ref] = r; });
  // localStorage bisa dilarang (mode privat); aplikasi tetap jalan tanpa penyimpanan
  const store = {
    get(k, d) { try { const v = localStorage.getItem('ruteku-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('ruteku-' + k, JSON.stringify(v)); } catch (e) { /* abaikan */ } },
  };

  // ------------------------------------------------------------ toast
  const toastEl = $('#toast'); let toastTimer = null;
  function toast(msg, ms) {
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms || 3200);
  }

  // ------------------------------------------------------------ peta (MapLibre + OpenFreeMap, peta vektor tanpa API key)
  const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches; };
  const styleUrl = () => `https://tiles.openfreemap.org/styles/${isDark() ? 'dark' : 'positron'}`;
  const ll = (h) => [h.lon, h.lat]; // MapLibre memakai urutan [lon, lat]
  const sheet = $('#sheet');
  const state = { tab: 'tanya', last: null, sheet: 'peek', hidden: new Set(store.get('hidden', [])), hasResult: false };
  let map = null;
  try {
    map = new maplibregl.Map({
      container: 'map', style: styleUrl(), center: [110.39, -7.79], zoom: 12, minZoom: 9, maxZoom: 18,
      attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Data jalur: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OSM (ODbL)</a>' }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  } catch (e) {
    $('#map').classList.add('map-failed');
    $('#map').innerHTML = '<p>Peta tidak bisa ditampilkan di perangkat ini (WebGL tidak tersedia). Pencarian rute tetap jalan.</p>';
  }
  let tileErrorShown = false;
  if (map) map.on('error', (e) => {
    if (tileErrorShown || !e || !e.error) return;
    tileErrorShown = true;
    toast('Peta latar belum termuat (cek koneksi internet). Pencarian rute tetap jalan.', 6000);
  });

  // data lapisan disimpan di sini, supaya bisa dipasang ulang saat tema peta (style) berganti
  const SRC = {};
  const fc = (features) => ({ type: 'FeatureCollection', features });
  const line = (coords, props) => ({ type: 'Feature', properties: props || {}, geometry: { type: 'LineString', coordinates: coords } });
  const point = (coord, props) => ({ type: 'Feature', properties: props || {}, geometry: { type: 'Point', coordinates: coord } });
  function setSrc(name, features) {
    SRC[name] = fc(features);
    const s = map && map.getSource(name);
    if (s) s.setData(SRC[name]);
  }

  // garis jalur mengikuti jalan (geometri OSM, lihat tools/fetch_shapes.py); cadangan: garis lurus antar-halte
  function routeCoords(ref) {
    const s = SHAPES[ref];
    if (s) return s.shape.map(([la, lo]) => [lo, la]);
    const r = M.routes[ref]; const pts = r.stops.map((h) => ll(H(h))); pts.push(pts[0]); return pts;
  }
  function legCoords(leg) {
    if (leg.type === 'walk') return [ll(H(leg.from)), ll(H(leg.to))];
    const s = SHAPES[leg.ref]; const r = M.routes[leg.ref]; const n = r.stops.length;
    if (s) {
      const a = s.cut[leg.i0 % n], b = leg.i1 >= n ? s.shape.length - 1 : s.cut[leg.i1];
      if (b > a) return s.shape.slice(a, b + 1).map(([la, lo]) => [lo, la]);
    }
    const pts = []; for (let k = leg.i0; k <= leg.i1; k++) pts.push(ll(H(r.stops[k % n]))); return pts;
  }

  setSrc('routes', ROUTE_REFS.map((ref) => line(routeCoords(ref), { ref, color: M.routes[ref].color })));
  setSrc('halte', Object.values(M.halte).filter((h) => refsAt(h.id).length).map((h) => {
    const refs = refsAt(h.id);
    return point(ll(h), { id: h.id, name: h.name, hub: refs.length >= 2, color: M.routes[refs[0]].color });
  }));
  ['anim', 'result', 'resultPts', 'me'].forEach((k) => setSrc(k, []));
  const allLatLngs = []; ROUTE_REFS.forEach((ref) => routeCoords(ref).forEach(([lo, la]) => allLatLngs.push([la, lo])));

  const hiddenFilter = () => ['!', ['in', ['get', 'ref'], ['literal', [...state.hidden]]]];
  function addOverlay() {
    for (const [k, v] of Object.entries(SRC)) if (!map.getSource(k)) map.addSource(k, { type: 'geojson', data: v });
    const dark = isDark();
    const surface = dark ? '#142221' : '#ffffff', hubFill = dark ? '#e6efed' : '#14211f';
    const search = cssVar('--search') || '#7c3aed', searchSoft = cssVar('--search-soft') || '#c4b5fd';
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 10, a, 13, b, 16, c];
    const layers = [
      { id: 'routes', type: 'line', source: 'routes', filter: hiddenFilter(), layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': z(1.4, 3, 5), 'line-opacity': state.hasResult ? 0.22 : 0.75 } },
      { id: 'result-walk', type: 'line', source: 'result', filter: ['==', ['get', 'kind'], 'walk'], layout: { 'line-cap': 'round' }, paint: { 'line-color': dark ? '#cfd8d6' : '#4a5a57', 'line-width': 4, 'line-dasharray': [0.1, 2] } },
      { id: 'result-ghost', type: 'line', source: 'result', filter: ['==', ['get', 'kind'], 'ghost'], layout: { 'line-join': 'round' }, paint: { 'line-color': dark ? '#e6efed' : '#333333', 'line-width': 4, 'line-opacity': 0.6, 'line-dasharray': [2, 1.5] } },
      { id: 'result-casing', type: 'line', source: 'result', filter: ['==', ['get', 'kind'], 'ride'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': surface, 'line-width': z(7, 10, 13) } },
      { id: 'result-line', type: 'line', source: 'result', filter: ['==', ['get', 'kind'], 'ride'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': z(4, 6, 8) } },
      { id: 'me-line', type: 'line', source: 'me', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#2563eb', 'line-width': 3, 'line-dasharray': [0.5, 2] } },
      { id: 'halte', type: 'circle', source: 'halte', paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, ['case', ['get', 'hub'], 2, 1.4], 13, ['case', ['get', 'hub'], 4.2, 3.4], 16, ['case', ['get', 'hub'], 8, 6.5]],
        'circle-color': ['case', ['get', 'hub'], hubFill, surface],
        'circle-stroke-color': ['case', ['get', 'hub'], surface, ['get', 'color']],
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 14, 2.5],
        'circle-opacity': state.hasResult ? 0.35 : 1, 'circle-stroke-opacity': state.hasResult ? 0.35 : 1 } },
      { id: 'halte-label', type: 'symbol', source: 'halte', minzoom: 14.5, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9 }, paint: { 'text-color': dark ? '#e6efed' : '#14211f', 'text-halo-color': surface, 'text-halo-width': 1.6 } },
      { id: 'anim', type: 'circle', source: 'anim', paint: { 'circle-radius': ['case', ['get', 'dim'], 2.5, 7], 'circle-color': ['case', ['get', 'dim'], search, searchSoft], 'circle-stroke-color': search, 'circle-stroke-width': ['case', ['get', 'dim'], 0, 2], 'circle-opacity': ['case', ['get', 'dim'], 0.25, 0.9] } },
      { id: 'result-pts', type: 'circle', source: 'resultPts', paint: { 'circle-radius': 6, 'circle-color': surface, 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 3 } },
    ];
    for (const l of layers) if (!map.getLayer(l.id)) map.addLayer(l);
  }
  if (map) map.on('style.load', addOverlay);
  function applyTheme() { if (map) map.setStyle(styleUrl(), { diff: false }); }
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!document.documentElement.dataset.theme) applyTheme(); });

  // ketuk halte: cari halte terdekat dalam radius ±18 px (area sentuh lebih besar dari titiknya)
  function hitHalte(p) {
    if (!map.getLayer('halte')) return null;
    const fs = map.queryRenderedFeatures([[p.x - 18, p.y - 18], [p.x + 18, p.y + 18]], { layers: ['halte'] });
    let best = null;
    for (const f of fs) { const q = map.project(f.geometry.coordinates); const d = Math.hypot(q.x - p.x, q.y - p.y); if (!best || d < best.d) best = { f, d }; }
    return best && best.f;
  }
  const popup = map && new maplibregl.Popup({ maxWidth: '320px', offset: 12, focusAfterOpen: false });
  const tip = map && new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'tip' });
  if (map) {
    map.on('click', (e) => { const f = hitHalte(e.point); if (f) openHaltePopup(H(f.properties.id)); });
    if (window.matchMedia('(hover: hover)').matches) map.on('mousemove', (e) => {
      const f = hitHalte(e.point);
      map.getCanvas().style.cursor = f ? 'pointer' : '';
      if (!f) { tip.remove(); return; }
      const refs = refsAt(f.properties.id);
      tip.setLngLat(f.geometry.coordinates).setHTML(`${esc(f.properties.name)}${refs.length >= 2 ? ` <span class="muted">· transit ${refs.join('/')}</span>` : ''}`).addTo(map);
    });
  }

  // bus berikutnya per jalur dari model interval (perkiraan)
  function nextBuses(hid, T) {
    return refsAt(hid).map((ref) => {
      const times = [];
      for (const { i } of M.routesAt[hid].filter((x) => x.ref === ref)) {
        let t = T;
        for (let k = 0; k < 3; k++) { const w = E.waitAt(M, ref, i, t); if (w === null) break; times.push(t + w); t += w + 0.5; }
      }
      times.sort((a, b) => a - b);
      return { ref, times: times.filter((x, k) => k === 0 || x - times[k - 1] >= 1).slice(0, 3) };
    }).sort((a, b) => (a.times[0] || 1e9) - (b.times[0] || 1e9));
  }

  function openHaltePopup(h) {
    if (!map) return;
    tip.remove();
    const wc = h.wheelchair === 'yes' ? 'Ramah kursi roda' : h.wheelchair === 'no' ? 'Tidak ramah kursi roda' : h.wheelchair === 'limited' ? 'Akses kursi roda terbatas' : 'Akses kursi roda: tidak ada data';
    const T = nowMin();
    const refs = refsAt(h.id);
    const rows = nextBuses(h.id, T).map(({ ref, times }) => `<div>${badge(ref)}${times.length
      ? times.map((t, k) => (k === 0 ? `<span class="soon">${fmt(t)} (${Math.round(t - T)} mnt)</span>` : `<span class="muted">${fmt(t)}</span>`)).join(' · ')
      : `<span class="muted">Sudah tutup hari ini (${fmt(M.routes[ref].open)}–${fmt(M.routes[ref].close)})</span>`}</div>`).join('');
    const html = `<p class="pop-title">${esc(h.name)}${refs.length >= 2 ? '<span class="pop-tag">Transit</span>' : ''}</p>
      <span class="muted small">${wc}</span>
      <p class="kicker" style="margin-top:10px">Bus berikutnya (perkiraan)</p>
      <div class="pop-next">${rows}</div>
      ${state.tab === 'tantang' ? '' : '<div class="popup-actions"><button data-set="from">Dari sini</button><button data-set="to">Ke sini</button></div>'}`;
    popup.setLngLat(ll(h)).setHTML(html).addTo(map);
    // pastikan popup tidak tertutup panel
    const p = map.project(ll(h)), pad = mapPadding();
    if (p.y < pad.top + 220 || p.y > map.getContainer().clientHeight - pad.bottom || p.x < pad.left || p.x > map.getContainer().clientWidth - pad.right) {
      map.easeTo({ center: ll(h), padding: Object.assign({}, pad, { top: pad.top + 200 }), duration: reduceMotion() ? 0 : 400 });
    }
    $$('.popup-actions button', popup.getElement()).forEach((b) => b.addEventListener('click', () => {
      showPicker(true);
      $(b.dataset.set === 'from' ? '#pFrom' : '#pTo').value = h.name;
      popup.remove();
      if ($('#pFrom').value && $('#pTo').value) { setSheet('peek'); $('#picker').requestSubmit(); }
      else {
        const other = b.dataset.set === 'from' ? 'tujuan' : 'asal';
        toast(`${h.name} dipilih. Sekarang ketuk halte ${other} di peta, atau ketik namanya.`, 4200);
        setSheet('peek');
      }
    }));
  }

  // ------------------------------------------------------------ daftar jalur (tampil/sembunyi)
  const routesBtn = $('#btnRoutes'), routesPanel = $('#routesPanel');
  const shortName = (r) => r.name.replace(/^Trans\s?jogja\s+[^:]+:\s*/i, '');
  function renderRoutesPanel() {
    $('#routesCount').textContent = `${ROUTE_REFS.length - state.hidden.size}/${ROUTE_REFS.length}`;
    $('#routesList').innerHTML = ROUTE_REFS.map((ref) => { const r = M.routes[ref]; return `<li><label class="route-row">
      <input type="checkbox" value="${ref}" ${state.hidden.has(ref) ? '' : 'checked'}>
      ${badge(ref)}<span class="route-name">${esc(shortName(r))}<small>tiap ±${r.interval} menit · ${fmt(r.open)}–${fmt(r.close)}</small></span></label></li>`; }).join('');
    $$('#routesList input').forEach((c) => c.addEventListener('change', () => { if (c.checked) state.hidden.delete(c.value); else state.hidden.add(c.value); applyHidden(); }));
  }
  function applyHidden() {
    store.set('hidden', [...state.hidden]);
    if (map && map.getLayer('routes')) map.setFilter('routes', hiddenFilter());
    $('#routesCount').textContent = `${ROUTE_REFS.length - state.hidden.size}/${ROUTE_REFS.length}`;
  }
  function toggleRoutesPanel(on) {
    routesPanel.classList.toggle('hidden', !on); routesBtn.setAttribute('aria-expanded', String(on));
    if (on) { const c = $('#routesList input'); if (c) c.focus(); }
  }
  routesBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleRoutesPanel(routesPanel.classList.contains('hidden')); });
  $('#routesAll').addEventListener('click', () => { state.hidden.clear(); renderRoutesPanel(); applyHidden(); });
  $('#routesNone').addEventListener('click', () => { ROUTE_REFS.forEach((r) => state.hidden.add(r)); renderRoutesPanel(); applyHidden(); });
  document.addEventListener('click', (e) => { if (!routesPanel.classList.contains('hidden') && !routesPanel.contains(e.target) && e.target !== routesBtn) toggleRoutesPanel(false); });
  renderRoutesPanel();

  // ------------------------------------------------------------ lapisan hasil
  let animTimer = null;
  let pinMarkers = [];
  function pinEl(cls, title) { const d = document.createElement('div'); d.className = 'pin ' + cls; d.title = title; return d; }
  function clearResult() {
    clearTimeout(animTimer);
    setSrc('anim', []); setSrc('result', []); setSrc('resultPts', []);
    pinMarkers.forEach((m) => m.remove()); pinMarkers = [];
    setResultMode(false);
  }
  function setResultMode(on) {
    state.hasResult = on;
    if (!map || !map.getLayer('routes')) return;
    map.setPaintProperty('routes', 'line-opacity', on ? 0.22 : 0.75);
    map.setPaintProperty('halte', 'circle-opacity', on ? 0.35 : 1);
    map.setPaintProperty('halte', 'circle-stroke-opacity', on ? 0.35 : 1);
  }
  function showPins(from, to) {
    pinMarkers.forEach((m) => m.remove()); pinMarkers = [];
    if (!map) return;
    pinMarkers.push(new maplibregl.Marker({ element: pinEl('from', 'Asal: ' + H(from).name), anchor: 'bottom' }).setLngLat(ll(H(from))).addTo(map));
    pinMarkers.push(new maplibregl.Marker({ element: pinEl('to', 'Tujuan: ' + H(to).name), anchor: 'bottom' }).setLngLat(ll(H(to))).addTo(map));
  }
  // groups: [{ legs, ghost }] → gambar semua sekaligus; kembalikan titik [lat, lon] untuk memusatkan peta
  function drawLegs(groups) {
    const lines = [], pts = [], bounds = [];
    for (const { legs, ghost } of groups) for (const l of legs) {
      const c = legCoords(l); c.forEach(([lo, la]) => bounds.push([la, lo]));
      if (l.type === 'walk') lines.push(line(c, { kind: 'walk' }));
      else if (ghost) lines.push(line(c, { kind: 'ghost' }));
      else {
        const color = M.routes[l.ref].color;
        lines.push(line(c, { kind: 'ride', color }));
        pts.push(point(c[0], { color }), point(c[c.length - 1], { color }));
      }
    }
    setSrc('result', lines); setSrc('resultPts', pts);
    setResultMode(true);
    return bounds;
  }
  // tinggi panel bawah (HP) sesuai mode, untuk memberi ruang saat memusatkan peta
  function sheetPx(mode) {
    const m = mode || state.sheet; const vh = window.innerHeight;
    return m === 'expanded' ? vh - 70 : m === 'collapsed' ? 124 : Math.round(vh * 0.46);
  }
  function mapPadding(mode) {
    if (isMobile()) {
      const h = window.innerHeight; const bottom = Math.min(sheetPx(mode) + 20, h - 160);
      return { top: 110, bottom, left: 30, right: 30 }; // atas: ruang untuk bilah judul + ujung pin
    }
    return { top: 120, bottom: 40, left: Math.round(sheet.getBoundingClientRect().right) + 30, right: 70 };
  }
  function fitTo(points, mode) {
    if (!map || !points.length) return;
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [la, lo] of points) { a = Math.min(a, lo); b = Math.min(b, la); c = Math.max(c, lo); d = Math.max(d, la); }
    map.fitBounds([[a, b], [c, d]], { padding: mapPadding(mode), maxZoom: 15, duration: reduceMotion() ? 0 : 700 });
  }

  // animasi: halte yang diperiksa algoritma menyala satu per satu, lalu rute final digambar
  function animateSearch(result, from, to, after) {
    clearResult();
    showPins(from, to);
    const seen = []; const set = new Set();
    for (const h of result.expanded || []) if (!set.has(h)) { set.add(h); seen.push(h); }
    const reduce = reduceMotion();
    const delay = reduce ? 0 : Math.max(12, Math.min(60, 2400 / Math.max(1, seen.length)));
    fitTo(seen.map((h) => [H(h).lat, H(h).lon]).concat([[H(from).lat, H(from).lon], [H(to).lat, H(to).lon]]), 'peek');
    setResultMode(true);
    const feats = [];
    let k = 0;
    const finish = () => {
      setSrc('anim', feats.map((f) => point(f.geometry.coordinates, { dim: true })));
      if (result.found) fitTo(drawLegs([{ legs: result.legs }]), 'peek');
      if (after) after();
    };
    const step = () => {
      // beberapa halte per bingkai supaya pencarian besar (13 jalur) tetap selesai ±2,5 detik
      const batch = delay ? Math.max(1, Math.round(seen.length / 120)) : seen.length;
      for (let j = 0; j < batch && k < seen.length; j++, k++) feats.push(point(ll(H(seen[k])), { dim: false }));
      setSrc('anim', feats);
      if (k < seen.length) animTimer = setTimeout(step, delay);
      else animTimer = setTimeout(finish, reduce ? 0 : 250);
    };
    step();
  }

  // ------------------------------------------------------------ lokasi saya
  let meMarker = null;
  function locate(done) {
    if (!navigator.geolocation) { toast('Browser ini belum mendukung lokasi. Pilih halte dari daftar, ya.'); return; }
    const btns = [$('#btnGps'), $('#btnLocateMap')];
    btns.forEach((b) => b.classList.add('busy'));
    toast('Mencari lokasimu…', 8000);
    navigator.geolocation.getCurrentPosition((p) => {
      btns.forEach((b) => b.classList.remove('busy'));
      toastEl.classList.remove('show');
      const me = { lat: p.coords.latitude, lon: p.coords.longitude };
      let best = null;
      for (const h of Object.values(M.halte)) {
        if (!refsAt(h.id).length) continue;
        const d = E.haversine(me, h);
        if (!best || d < best.d) best = { h, d };
      }
      if (map) {
        if (meMarker) meMarker.remove();
        const el = document.createElement('div'); el.className = 'me-dot'; el.title = 'Lokasi kamu';
        meMarker = new maplibregl.Marker({ element: el }).setLngLat(ll(me)).addTo(map);
        setSrc('me', [line([ll(me), ll(best.h)])]);
      }
      done(me, best.h, best.d);
    }, (err) => {
      btns.forEach((b) => b.classList.remove('busy'));
      toast(err.code === 1
        ? 'Izin lokasi belum diberikan. Izinkan di pengaturan browser, atau pilih halte dari daftar.'
        : 'Lokasi belum berhasil didapat. Coba lagi di tempat terbuka, atau pilih halte dari daftar.', 5000);
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }
  $('#btnGps').addEventListener('click', () => locate((me, h, d) => {
    showTab('tanya');
    showPicker(true);
    $('#pFrom').value = h.name;
    const walkMin = Math.ceil((d * 1.2) / (M.o.walkKmh * 1000 / 60));
    const far = d > 3000;
    addMsg(`<p>Halte terdekat dari lokasimu: <strong>${esc(h.name)}</strong> (${fmtDist(d)}${far ? '' : `, jalan ±${walkMin} menit`}).</p>
      <p class="muted small">${far ? `Lokasimu cukup jauh dari ${ROUTE_REFS.length} jalur yang tersedia. Halte ini tetap saya isi sebagai asal. ` : ''}Sudah saya isi sebagai asal. Sekarang pilih tujuan.</p>`, 'bot');
    fitTo([[me.lat, me.lon], [h.lat, h.lon]]);
    setTimeout(() => $('#pTo').focus(), 50);
  }));
  $('#btnLocateMap').addEventListener('click', () => locate((me, h) => {
    fitTo([[me.lat, me.lon], [h.lat, h.lon]]);
    setTimeout(() => openHaltePopup(h), 750);
  }));

  // ------------------------------------------------------------ sheet & tab
  function setSheet(mode) {
    state.sheet = mode;
    sheet.classList.toggle('expanded', mode === 'expanded'); sheet.classList.toggle('collapsed', mode === 'collapsed');
    document.body.classList.toggle('sheet-expanded', mode === 'expanded'); document.body.classList.toggle('sheet-collapsed', mode === 'collapsed');
  }
  const cycleSheet = (dir) => {
    const order = ['collapsed', 'peek', 'expanded'];
    const k = order.indexOf(state.sheet);
    if (dir) setSheet(order[Math.max(0, Math.min(2, k + dir))]);
    else setSheet(state.sheet === 'expanded' ? 'collapsed' : state.sheet === 'collapsed' ? 'peek' : 'expanded');
  };
  // seret pegangan panel ke atas/bawah (HP); ketuk = ganti ukuran
  const grip = $('#sheetHandle');
  let drag = null;
  grip.addEventListener('pointerdown', (e) => {
    drag = { y: e.clientY, h: sheet.getBoundingClientRect().height, t: e.timeStamp, moved: false };
    try { grip.setPointerCapture(e.pointerId); } catch (err) { /* pointer sintetis */ }
  });
  grip.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = drag.y - e.clientY;
    if (!drag.moved && Math.abs(dy) < 6) return;
    drag.moved = true; sheet.classList.add('dragging');
    sheet.style.height = Math.max(90, Math.min(window.innerHeight - 70, drag.h + dy)) + 'px';
  });
  const endDrag = (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    sheet.classList.remove('dragging');
    if (!d.moved) { if (e.type === 'pointerup') cycleSheet(); return; }
    const h = sheet.getBoundingClientRect().height;
    const v = (d.y - e.clientY) / Math.max(1, e.timeStamp - d.t); // px/ms, positif = ke atas
    sheet.style.height = '';
    if (Math.abs(v) > 0.5) { cycleSheet(v > 0 ? 1 : -1); return; }
    const opts = ['collapsed', 'peek', 'expanded'];
    setSheet(opts.reduce((a, b) => (Math.abs(sheetPx(b) - h) < Math.abs(sheetPx(a) - h) ? b : a)));
  };
  grip.addEventListener('pointerup', endDrag);
  grip.addEventListener('pointercancel', endDrag);
  grip.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cycleSheet(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cycleSheet(1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); cycleSheet(-1); }
  });

  function showTab(name) {
    const changed = state.tab !== name;
    state.tab = name;
    $$('.tab').forEach((t) => { const on = t.dataset.tab === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; });
    $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + name));
    if (name === 'tantang' && !game.mission) newMission();
    if (name === 'tantang') redrawGame();
    if (name === 'tanya' && changed) {
      clearResult();
      if (state.last) { showPins(state.last.req.from, state.last.req.to); if (state.last.astar.found) fitTo(drawLegs([{ legs: state.last.astar.legs }])); }
    }
  }
  const tabs = $$('.tab');
  tabs.forEach((t, k) => {
    t.addEventListener('click', () => showTab(t.dataset.tab));
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      const n = tabs[(k + d + tabs.length) % tabs.length]; n.focus(); showTab(n.dataset.tab);
    });
  });
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto]');
    if (g) { showTab(g.dataset.goto); setTimeout(() => $('#q').focus(), 0); }
  });

  // tentang + tema
  $('#btnAbout').addEventListener('click', () => $('#about').showModal());
  let theme = 'auto';
  try { theme = localStorage.getItem('ruteku-theme') || 'auto'; } catch (e) { /* abaikan */ }
  const themeRadio = $(`input[name=theme][value=${theme}]`);
  if (themeRadio) themeRadio.checked = true;
  $$('input[name=theme]').forEach((r) => r.addEventListener('change', () => {
    const wasDark = isDark();
    if (r.value === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = r.value;
    try { if (r.value === 'auto') localStorage.removeItem('ruteku-theme'); else localStorage.setItem('ruteku-theme', r.value); } catch (e) { /* abaikan */ }
    if (isDark() !== wasDark) applyTheme();
  }));

  // pintasan keyboard: "/" untuk mengetik, Esc untuk menutup form halte / daftar jalur
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox';
    if (e.key === '/' && !typing && !$('#about').open) { e.preventDefault(); showTab('tanya'); $('#q').focus(); }
    else if (e.key === 'Escape' && !routesPanel.classList.contains('hidden')) { toggleRoutesPanel(false); routesBtn.focus(); }
    else if (e.key === 'Escape' && !$('#picker').classList.contains('hidden') && !$('#about').open) showPicker(false);
  });

  // ------------------------------------------------------------ TANYA
  const chat = $('#chat');
  const welcome = $('#welcome');
  $('#coverage').textContent = `Mencakup ${ROUTE_REFS.length} jalur Trans Jogja (${ROUTE_REFS.join(', ')}). Jadwal adalah perkiraan dari interval bus.`;
  function addMsg(html, who) {
    if (!welcome.classList.contains('hidden')) {
      welcome.classList.add('hidden');
      const bar = document.createElement('div'); bar.className = 'chat-bar';
      bar.innerHTML = '<span class="muted small">Percakapan</span><button type="button" class="link-btn" id="btnClear">Mulai baru</button>';
      chat.prepend(bar);
      $('#btnClear', bar).addEventListener('click', clearChat);
    }
    const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = html; chat.appendChild(d);
    chat.scrollTop = who.includes('answer') ? Math.max(0, d.offsetTop - chat.offsetTop - 36) : chat.scrollHeight; return d;
  }
  function clearChat() {
    $$('.msg, .chat-bar', chat).forEach((x) => x.remove());
    welcome.classList.remove('hidden');
    state.last = null;
    clearResult();
    $('#thinking').innerHTML = thinkingEmpty;
    fitTo(allLatLngs);
    $('#q').focus();
  }
  const thinkingEmpty = $('#thinking').innerHTML;

  const byName = {};
  Object.values(M.halte).filter((h) => refsAt(h.id).length).forEach((h) => {
    // nama sama bisa muncul di dua sisi jalan: pakai halte yang dilewati jalur terbanyak
    const k = h.name.toLowerCase();
    if (!byName[k] || refsAt(h.id).length > refsAt(byName[k]).length) byName[k] = h.id;
  });
  const halteSorted = Object.values(byName).map(H).sort((a, b) => a.name.localeCompare(b.name));

  // daftar saran halte buatan sendiri (bukan <datalist>): nama halte jelas terbaca,
  // jalur tampil sebagai badge kecil, dan pencarian hanya mencocokkan nama halte / nama tempat
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const combo = document.createElement('ul');
  combo.className = 'combo hidden'; combo.id = 'halteCombo'; combo.setAttribute('role', 'listbox');
  document.body.appendChild(combo);
  let comboInput = null, comboItems = [], comboActive = -1;
  function comboSuggest(text) {
    const q = norm(text);
    if (!q) return halteSorted.slice(0, 40);
    const words = q.split(' ');
    const scored = [];
    for (const h of halteSorted) {
      const n = norm(h.name);
      if (!words.every((w) => n.includes(w))) continue;
      scored.push({ h, s: n.startsWith(q) ? 0 : n.split(' ').some((w) => w.startsWith(words[0])) ? 1 : 2 });
    }
    scored.sort((a, b) => a.s - b.s || a.h.name.localeCompare(b.h.name));
    const out = scored.slice(0, 40).map((x) => x.h);
    // nama tempat (mis. "UGM", "bandara") lewat kamus alias mesin AI
    if (q.length >= 3) {
      const m = E.matchPlace(M, text);
      if (m && m.id && refsAt(m.id).length) {
        const h = H(byName[H(m.id).name.toLowerCase()] || m.id);
        if (!out.includes(h)) out.unshift(h);
      }
    }
    return out;
  }
  function comboPlace() {
    const r = comboInput.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
    const up = below < 180 && above > below;
    combo.style.left = r.left + 'px'; combo.style.width = r.width + 'px';
    combo.style.maxHeight = Math.min(300, up ? above : below) + 'px';
    combo.style.top = up ? '' : (r.bottom + 4) + 'px';
    combo.style.bottom = up ? (window.innerHeight - r.top + 4) + 'px' : '';
  }
  function comboOpen(input) {
    comboInput = input;
    comboItems = comboSuggest(input.value); comboActive = -1;
    combo.innerHTML = comboItems.length
      ? comboItems.map((h, i) => `<li role="option" id="combo-${i}" data-i="${i}"><span class="combo-name">${esc(h.name)}</span><span class="combo-refs">${refsAt(h.id).map(badge).join('')}</span></li>`).join('')
      : '<li class="combo-empty">Halte tidak ditemukan. Coba kata lain, mis. "UGM" atau "Malioboro".</li>';
    combo.classList.remove('hidden');
    input.setAttribute('aria-expanded', 'true');
    comboPlace();
  }
  function comboClose() {
    combo.classList.add('hidden');
    if (comboInput) { comboInput.setAttribute('aria-expanded', 'false'); comboInput.removeAttribute('aria-activedescendant'); }
    comboInput = null; comboActive = -1;
  }
  function comboMove(d) {
    if (!comboItems.length) return;
    comboActive = (comboActive + d + comboItems.length) % comboItems.length;
    $$('li', combo).forEach((li, i) => li.classList.toggle('active', i === comboActive));
    const li = $('#combo-' + comboActive); li.scrollIntoView({ block: 'nearest' });
    comboInput.setAttribute('aria-activedescendant', li.id);
  }
  function comboPick(i) {
    const input = comboInput, h = comboItems[i];
    if (!input || !h) return;
    input.value = h.name;
    comboClose();
    if (input.id === 'pFrom' && !$('#pTo').value) $('#pTo').focus();
  }
  combo.addEventListener('mousedown', (e) => e.preventDefault()); // jangan sampai input kehilangan fokus
  combo.addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) comboPick(+li.dataset.i); });
  for (const input of [$('#pFrom'), $('#pTo')]) {
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', 'halteCombo'); input.setAttribute('aria-expanded', 'false');
    input.addEventListener('focus', () => comboOpen(input));
    input.addEventListener('input', () => comboOpen(input));
    input.addEventListener('blur', () => setTimeout(() => { if (comboInput === input) comboClose(); }, 120));
    input.addEventListener('keydown', (e) => {
      const open = comboInput === input;
      if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) comboOpen(input); comboMove(1); }
      else if (e.key === 'ArrowUp' && open) { e.preventDefault(); comboMove(-1); }
      else if (e.key === 'Enter' && open && comboActive >= 0) { e.preventDefault(); comboPick(comboActive); }
      else if (e.key === 'Escape' && open) { e.stopPropagation(); comboClose(); }
    });
  }
  window.addEventListener('resize', () => { if (comboInput) comboPlace(); });
  document.addEventListener('scroll', () => { if (comboInput) comboPlace(); }, true);

  let pickerTimeSet = false;
  function showPicker(on) {
    $('#picker').classList.toggle('hidden', !on);
    $('#btnPick').classList.toggle('active', on); $('#btnPick').setAttribute('aria-expanded', String(on));
    // isi jam berangkat dengan jam sekarang (bila masih jam operasional) saat pertama dibuka
    if (on && !pickerTimeSet) {
      pickerTimeSet = true;
      const n = nowMin();
      if (n >= 330 && n <= 1230) $('#pTime').value = fmt(n).replace('.', ':');
    }
  }
  $$('input[name=pMode]').forEach((r) => r.addEventListener('change', () => {
    const arrive = $('input[name=pMode]:checked').value === 'arrive';
    $('#pTimeLabel').textContent = arrive ? 'Tiba paling lambat' : 'Jam berangkat';
    if (arrive) { const [hh, mm] = $('#pTime').value.split(':').map(Number); const t = Math.min(1230, hh * 60 + mm + 60); $('#pTime').value = fmt(t).replace('.', ':'); }
  }));
  $('#btnPick').addEventListener('click', () => { const on = $('#picker').classList.contains('hidden'); showPicker(on); if (on) { if (isMobile()) setSheet('expanded'); $('#pFrom').focus(); } });
  $('#pClose').addEventListener('click', () => showPicker(false));
  $('#pSwap').addEventListener('click', () => { const a = $('#pFrom').value; $('#pFrom').value = $('#pTo').value; $('#pTo').value = a; });
  $('#q').addEventListener('focus', () => { if (isMobile() && state.sheet !== 'expanded') setSheet('expanded'); });
  $$('#suggest .example').forEach((c) => c.addEventListener('click', () => submitText(c.dataset.q)));
  $('#composer').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#q').value.trim(); if (v) { submitText(v); $('#q').value = ''; $('#q').blur(); } });
  $('#picker').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = byName[$('#pFrom').value.trim().toLowerCase()] || (E.matchPlace(M, $('#pFrom').value).id);
    const t = byName[$('#pTo').value.trim().toLowerCase()] || (E.matchPlace(M, $('#pTo').value).id);
    if (!f || !t) {
      toast(`Halte ${!f ? 'asal' : 'tujuan'} belum dikenali. Pilih dari daftar yang muncul saat mengetik.`, 4000);
      $(!f ? '#pFrom' : '#pTo').focus();
      return;
    }
    const [hh, mm] = ($('#pTime').value || '07:00').split(':').map(Number);
    const arrive = $('input[name=pMode]:checked').value === 'arrive';
    const q = { from: { id: f, score: 1, via: 'dipilih', query: H(f).name }, to: { id: t, score: 1, via: 'dipilih', query: H(t).name }, T: arrive ? null : hh * 60 + mm, arriveBy: arrive ? hh * 60 + mm : null, noTransfer: $('#pNoTransfer').checked, wheelchair: $('#pWheel').checked };
    addMsg(`${esc(H(f).name)} → ${esc(H(t).name)}, ${arrive ? `tiba sebelum ${fmt(q.arriveBy)}` : fmt(q.T)}${q.noTransfer ? ', tanpa transit' : ''}${q.wheelchair ? ', kursi roda' : ''}`, 'user');
    showPicker(false);
    run(q);
  });

  function submitText(text) {
    addMsg(esc(text), 'user');
    const q = E.parseQuestion(M, text, nowMin());
    if (!q.fromText || !q.toText) {
      const d = addMsg('<p>Saya belum menangkap asal dan tujuannya. Coba pola <em>"dari [tempat] ke [tempat] jam [jam]"</em> atau <em>"… harus sampai jam 8"</em>, atau pilih halte dari daftar.</p><div class="actions"><button class="chip" data-act="pick">Pilih halte dari daftar</button><button class="chip" data-act="gps">Dari lokasi saya</button></div>', 'bot');
      $('[data-act=pick]', d).addEventListener('click', () => { showPicker(true); setSheet('expanded'); $('#pFrom').focus(); });
      $('[data-act=gps]', d).addEventListener('click', () => $('#btnGps').click());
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
      $('[data-act=pick]', d).addEventListener('click', () => {
        showPicker(true); setSheet('expanded');
        if (q.from.id) $('#pFrom').value = H(q.from.id).name;
        if (q.to.id) $('#pTo').value = H(q.to.id).name;
        $(q.from.id ? '#pTo' : '#pFrom').focus();
      });
      return;
    }
    run(q);
  }

  function run(q, opts) {
    let note = '';
    if (q.T == null && q.arriveBy == null) {
      const n = nowMin();
      if (n >= 330 && n <= 1230) { q.T = n; note = `Jam tidak disebut, saya pakai jam sekarang (${fmt(n)}).`; }
      else { q.T = 420; note = 'Jam tidak disebut dan sekarang di luar jam operasional, jadi saya pakai 07.00.'; }
    }
    if (q.from.id === q.to.id) { addMsg('Asal dan tujuannya halte yang sama. Coba tujuan lain, ya.', 'bot'); return; }
    const typing = addMsg('<span class="typing" aria-label="Sedang mencari rute"><i></i><i></i><i></i></span>', 'bot');
    setTimeout(() => {
      typing.remove();
      const prev = state.last;
      const res = E.ask(M, q); res.q = q; state.last = res;
      const x = E.explain(M, res);
      // jam berangkat dan batas tiba sama-sama disebut: periksa apakah rutenya tepat waktu
      if (q.T != null && q.arriveBy != null && res.astar.found) {
        const late = res.astar.arrive - q.arriveBy;
        note = late <= 0 ? `Tiba ±${fmt(res.astar.arrive)}, masih sebelum batas ${fmt(q.arriveBy)}.` : `Perkiraan tiba ${fmt(res.astar.arrive)}, ${Math.round(late)} menit setelah batas ${fmt(q.arriveBy)}. Coba hapus jam berangkat supaya saya carikan jam berangkat paling lambat.`;
      }
      // pertanyaan lanjutan dengan rute yang sama cukup ditampilkan ringkas
      const same = prev && prev.astar.found && res.astar.found && prev.req.from === res.req.from && prev.req.to === res.req.to && JSON.stringify(prev.astar.plan) === JSON.stringify(res.astar.plan) && prev.arriveBy == null && res.arriveBy == null;
      renderAnswer(res, x, note, same ? prev : null);
      renderThinking(res);
      if (isMobile()) setSheet('peek');
      animateSearch(res.astar, res.req.from, res.req.to);
    }, opts && opts.instant ? 0 : 350);
  }

  // garis waktu: halte (jam di kiri) diselingi segmen bus/jalan kaki berwarna jalur
  function timelineHtml(legs, T0) {
    const rows = [];
    const stop = (hid, t, sub, cls, color) => `<li class="tl tl-stop ${cls}"${color ? ` style="--c:${color}"` : ''}><time>${fmt(t)}</time><span class="rail"></span><div class="body"><strong>${esc(H(hid).name)}</strong>${sub ? `<small>${sub}</small>` : ''}</div></li>`;
    legs.forEach((l, k) => {
      const prev = legs[k - 1];
      const w = l.type === 'ride' ? Math.round(l.wait) : 0;
      const waitTxt = w >= 1 ? `tunggu bus ±${w} menit` : 'bus langsung datang';
      let sub;
      if (k === 0) sub = l.type === 'ride' ? `Berangkat ${fmt(T0)}, ${waitTxt}` : 'Berangkat, jalan kaki dulu';
      else if (l.type === 'ride') sub = prev.type === 'ride' ? `Transit: tiba ${fmt(prev.arrive)}, ${waitTxt}` : `Tiba ${fmt(prev.arrive)}, ${waitTxt}`;
      else sub = prev.type === 'walk' ? `Tiba ${fmt(prev.arrive)}, lanjut jalan kaki` : `Turun ${fmt(prev.arrive)}, lalu jalan kaki`;
      rows.push(stop(l.from, l.depart, sub, k === 0 ? 'start' : 'transfer', l.type === 'ride' && k > 0 ? M.routes[l.ref].color : null));
      rows.push(l.type === 'ride'
        ? `<li class="tl tl-seg" style="--c:${M.routes[l.ref].color}"><span></span><span class="rail"></span><div class="body">${badge(l.ref)}<span>Naik Jalur ${l.ref} · ${l.stops} halte · ${Math.round(l.rideMin)} menit</span></div></li>`
        : `<li class="tl tl-seg walk"><span></span><span class="rail"></span><div class="body"><span>Jalan kaki ${l.m} m · ±${Math.ceil(l.min)} menit</span></div></li>`);
    });
    const last = legs[legs.length - 1];
    rows.push(stop(last.to, last.arrive, 'Tiba di tujuan', 'end'));
    return `<ol class="timeline" aria-label="Langkah perjalanan">${rows.join('')}</ol>`;
  }
  // komposisi waktu: di bus / menunggu / jalan kaki
  function splitHtml(legs, total) {
    const s = { ride: 0, wait: 0, walk: 0 };
    legs.forEach((l) => { if (l.type === 'ride') { s.ride += l.rideMin; s.wait += l.wait; } else s.walk += l.min; });
    const parts = [['ride', 'Di bus'], ['wait', 'Menunggu'], ['walk', 'Jalan kaki']].filter(([k]) => Math.round(s[k]) >= 1);
    return `<div class="split" role="img" aria-label="${parts.map(([k, n]) => `${n} ${Math.round(s[k])} menit`).join(', ')}">${parts.map(([k]) => `<span class="s-${k}" style="flex:${s[k] / total}"></span>`).join('')}</div>
      <div class="split-key">${parts.map(([k, n]) => `<span><i class="s-${k}"></i>${n} ${Math.round(s[k])} mnt</span>`).join('')}</div>`;
  }

  function renderAnswer(res, x, note, prev) {
    const A = res.astar;
    const q = res.q;
    const by = res.arriveBy != null;
    const transferPill = A.found ? `<span class="pill${A.transfers ? ' warn' : ''}">${A.transfers === 0 ? 'Tanpa transit' : `${A.transfers}× transit`}</span>` : '';
    let summary = '';
    if (A.found && by && !res.arriveByFail) summary = `<div class="summary">
        <div class="big"><b>${fmt(res.T)}</b><span>berangkat</span></div>
        <div class="meta"><strong>Tiba ±${fmt(A.arrive)}</strong><span class="muted small">batas ${fmt(res.arriveBy)} · ${Math.round(A.totalMin)} menit</span>${transferPill}</div>
      </div>`;
    else if (A.found) summary = `<div class="summary">
        <div class="big"><b>${Math.round(A.totalMin)}</b><span>menit</span></div>
        <div class="meta"><strong>Tiba ±${fmt(A.arrive)}</strong>${transferPill}</div>
      </div>`;
    if (by && res.arriveByFail) note = x.headline;
    const actions = `<div class="actions">
        ${prev ? '<button class="chip solid" data-act="steps" aria-expanded="false">Lihat langkah</button>' : ''}
        ${A.found ? (by ? '<button class="chip" data-act="earlier">Tiba 30 menit lebih awal?</button>' : '<button class="chip" data-act="later">Berangkat 1 jam lagi?</button>') : '<button class="chip" data-act="morning">Coba jam 07.00</button>'}
        ${A.found && A.transfers > 0 && !q.noTransfer ? '<button class="chip" data-act="nt">Tanpa transit</button>' : ''}
        <button class="chip" data-act="think">Lihat cara AI berpikir</button>
        ${A.found ? '<button class="chip" data-act="replay">Putar ulang animasi</button>' : ''}
      </div>`;
    const noteHtml = note ? `<p class="note${by && res.arriveByFail ? ' warn' : ''}">${esc(note)}</p>` : '';
    let html;
    if (prev) {
      html = `${noteHtml}${summary}
        <p class="small muted">Rutenya sama seperti tadi; hanya jamnya yang bergeser (sebelumnya tiba ±${fmt(prev.astar.arrive)}, ${Math.round(prev.astar.totalMin)} menit).</p>
        <h3 class="sr-only">${esc(x.headline)}</h3>
        <div class="steps-wrap hidden">${timelineHtml(A.legs, res.T)}</div>${actions}`;
    } else {
      html = `${noteHtml}
        ${A.found ? `${summary}${splitHtml(A.legs, A.totalMin)}<h3 class="sr-only">${esc(x.headline)}</h3>${timelineHtml(A.legs, res.T)}` : `<h3>${esc(x.headline)}</h3>`}
        <div class="why-title">${A.found ? 'Kenapa rute ini?' : 'Kenapa?'}</div>
        <ul class="why">${x.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
        ${actions}`;
    }
    const d = addMsg(html, 'bot answer' + (prev ? ' compact' : ''));
    const on = (act, fn) => { const b = $(`[data-act=${act}]`, d); if (b) b.addEventListener('click', fn); };
    on('steps', () => { const w = $('.steps-wrap', d); const hidden = w.classList.toggle('hidden'); const b = $('[data-act=steps]', d); b.textContent = hidden ? 'Lihat langkah' : 'Sembunyikan langkah'; b.setAttribute('aria-expanded', String(!hidden)); });
    on('later', () => { const q2 = Object.assign({}, q, { T: res.T + 60, arriveBy: null }); addMsg(`Kalau berangkat ${fmt(q2.T)}?`, 'user'); run(q2); });
    on('earlier', () => { const q2 = Object.assign({}, q, { T: null, arriveBy: res.arriveBy - 30 }); addMsg(`Kalau harus tiba ${fmt(q2.arriveBy)}?`, 'user'); run(q2); });
    on('morning', () => { const q2 = Object.assign({}, q, { T: 420, arriveBy: null }); addMsg('Kalau berangkat 07.00?', 'user'); run(q2); });
    on('nt', () => { const q2 = Object.assign({}, q, { noTransfer: true }); if (by) q2.T = null; addMsg('Tanpa transit saja.', 'user'); run(q2); });
    on('think', () => { showTab('pikir'); setSheet('expanded'); $('#panel-pikir').scrollTop = 0; });
    on('replay', () => { if (isMobile()) setSheet('peek'); animateSearch(res.astar, res.req.from, res.req.to); });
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
    const maxExp = Math.max(A.expandedCount, U.expandedCount, B.expandedCount, 1);
    const bars = [['A*', A], ['UCS', U], ['BFS', B]].map(([n, r], k) => `<div class="b${k === 0 ? ' win' : ''}"><span>${n}</span><span class="track"><span class="fill" style="width:${Math.max(2, Math.round(r.expandedCount / maxExp * 100))}%"></span></span><span class="n">${r.expandedCount}</span></div>`).join('');
    const firstRows = res.firstOptions.slice().sort((a, b) => a.totalMin - b.totalMin).map((o) => `<tr><td>${badge(o.ref)}</td><td class="num">${Math.round(o.totalMin)} mnt</td><td class="num">${o.transfers}×</td></tr>`).join('');
    const W = res.without, X = res.missed;
    const cf = [];
    if (W) cf.push(`<li><strong>Tanpa Jalur ${W.ref}</strong> (jalur yang paling lama dinaiki): ${W.found ? `${Math.round(W.totalMin)} menit lewat ${W.refs.map((r) => 'Jalur ' + r).join(' + ')}` : 'tidak ada rute lain'}.</li>`);
    if (X && X.found) cf.push(`<li><strong>Tertinggal bus Jalur ${X.ref}</strong> pukul ${fmt(X.depart)}: tiba ±${fmt(X.arrive)} (${Math.round(X.arrive - A.arrive)} menit lebih lambat).</li>`);
    $('#thinking').innerHTML = `
      <section class="card think-sec">
        <p class="kicker">1 · Yang saya pahami</p>
        <dl class="understood">
          <dt>Asal</dt><dd>${esc(H(res.req.from).name)} ${q.from.query && q.from.via !== 'dipilih' ? `<span class="muted small">dari "${esc(q.from.query)}" · ${viaTxt(q.from)}</span>${meter(q.from.score)}` : ''}</dd>
          <dt>Tujuan</dt><dd>${esc(H(res.req.to).name)} ${q.to.query && q.to.via !== 'dipilih' ? `<span class="muted small">dari "${esc(q.to.query)}" · ${viaTxt(q.to)}</span>${meter(q.to.score)}` : ''}</dd>
          ${res.arriveBy != null ? `<dt>Batas tiba</dt><dd>${fmt(res.arriveBy)}</dd>` : ''}
          <dt>Berangkat</dt><dd>${fmt(res.T)}${res.arriveBy != null && !res.arriveByFail ? ' <span class="muted small">paling lambat, hasil binary search</span>' : ''}</dd>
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
        ${res.arriveBy != null ? `<p class="small muted">Untuk "harus sampai jam ${fmt(res.arriveBy)}", A* dijalankan berulang dengan jam berangkat berbeda (binary search) sampai ketemu jam berangkat paling lambat yang masih tepat waktu.</p>` : ''}
        <p class="small" style="margin:10px 0 2px"><strong>Halte yang diperiksa</strong> <span class="muted">(lebih pendek = lebih hemat)</span></p>
        <div class="bars">${bars}</div>
        <table class="algo">
          <thead><tr><th>Algoritma</th><th class="num">Diperiksa</th><th class="num">Waktu</th><th class="num">Naik</th><th class="num">Hitung</th></tr></thead>
          <tbody>${row('A*', A, 'win')}${row('UCS', U)}${row('BFS', B)}</tbody>
        </table>
        ${A.found && U.found ? `<p class="small">${Math.abs(A.objective - U.objective) < 1e-6 ? '✓ Biaya A* sama dengan UCS, jadi rute A* optimal.' : '⚠ Biaya A* berbeda dengan UCS.'} A* memeriksa ${saving}% lebih sedikit halte. BFS mencari jumlah naik bus paling sedikit, bukan waktu tercepat.</p>` : ''}
        <div class="actions"><button class="chip" data-anim="astar">▶ Animasi A*</button><button class="chip" data-anim="ucs">▶ Animasi UCS</button><button class="chip" data-anim="bfs">▶ Animasi BFS</button></div>
        <div class="legend-key"><span><i style="background:var(--search)"></i>halte yang diperiksa</span><span><i style="background:var(--good)"></i>asal</span><span><i style="background:var(--bad)"></i>tujuan</span></div>
      </section>
      ${firstRows ? `<section class="card think-sec"><p class="kicker">4 · Kalau naik jalur lain dulu</p><table class="algo"><thead><tr><th>Jalur pertama</th><th class="num">Waktu</th><th class="num">Transit</th></tr></thead><tbody>${firstRows}</tbody></table></section>` : ''}
      ${cf.length ? `<section class="card think-sec"><p class="kicker">5 · Bagaimana kalau… (kontrafaktual)</p><ul class="facts">${cf.join('')}</ul><p class="small muted">Dihitung ulang dengan A* setelah satu kondisi diubah, supaya alasan di kartu jawaban berdasar angka, bukan karangan.</p></section>` : ''}
      <p class="small muted">Jadwal adalah perkiraan dari interval OSM. Data © OpenStreetMap contributors.</p>`;
    $$('[data-anim]', $('#thinking')).forEach((b) => b.addEventListener('click', () => {
      const r = { astar: A, ucs: U, bfs: B }[b.dataset.anim];
      if (isMobile()) setSheet('collapsed');
      animateSearch(r, res.req.from, res.req.to);
    }));
  }

  // ------------------------------------------------------------ TANTANG AI
  const game = { mission: null, steps: [], verdict: null, counted: false };
  const stats = store.get('stats', { played: 0, perfect: 0 });
  function newMission() {
    game.mission = E.randomMission(M); game.steps = []; game.verdict = null; game.counted = false; redrawGame();
  }
  function curHalte() { return game.steps.length ? game.steps[game.steps.length - 1].to : game.mission.from; }
  function playerLegs() { const ev = E.evaluatePlan(M, game.steps, game.mission.T, { beta: 0 }); return ev.valid ? ev.legs : []; }

  function redrawGame() {
    const m = game.mission; if (!m) return;
    $('#mission').innerHTML = `<div class="mission-head"><p class="kicker">Misi</p>
        <div class="stats" aria-label="Statistik permainan"><span>Dimainkan <b>${stats.played}</b></span><span>Sempurna <b>${stats.perfect}</b></span></div></div>
      <div class="route-line"><i class="a"></i><span>${esc(H(m.from).name)}</span><i class="b"></i><span>${esc(H(m.to).name)}</span></div>
      <p class="small muted">Berangkat <strong>${fmt(m.T)}</strong>. Pilih jalur dan halte turun seperti penumpang sungguhan. Bus yang mengantar, kamu yang memutuskan.</p>
      <div class="actions"><button class="secondary" id="gNew">Misi baru</button></div>`;
    $('#gNew').addEventListener('click', newMission);
    const here = curHalte();
    const done = here === m.to;
    // pilihan jalur: di halte ini + halte berdekatan (jalan kaki)
    const opts = [];
    for (const ref of refsAt(here)) opts.push({ ref, from: here, walk: null });
    for (const w of M.walk[here] || []) for (const ref of refsAt(w.to)) opts.push({ ref, from: w.to, walk: w.m });
    const stepsHtml = game.steps.map((s) => `<li>${badge(s.ref)}<span>${esc(H(s.from).name)} → ${esc(H(s.to).name)}</span></li>`).join('');
    $('#builder').innerHTML = `<p class="kicker">Rute kamu</p>
      <ul class="steps">${stepsHtml || '<li class="muted">Belum ada langkah. Pilih jalur pertama di bawah.</li>'}</ul>
      ${done ? `<p class="here"><strong>Kamu sudah sampai di tujuan.</strong></p>` : `
        <p class="here">Posisi sekarang: <strong>${esc(H(here).name)}</strong></p>
        <label class="lbl" for="gRoute">Naik jalur</label>
        <select id="gRoute">${opts.map((o, i) => `<option value="${i}">Jalur ${o.ref}${o.walk ? ` di ${esc(H(o.from).name)} (jalan ${o.walk} m)` : ''}</option>`).join('')}</select>
        <label class="lbl" for="gStop">Turun di</label>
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
      $('#gStop').innerHTML = list.map((x) => `<option value="${x.h}"${x.h === m.to ? ' selected' : ''}>${x.h === m.to ? '★ ' : ''}${esc(H(x.h).name)} (${x.n} halte)${x.h === m.to ? ' · tujuan' : ''}</option>`).join('');
    };
    if (!done && opts.length) { fillStops(); $('#gRoute').addEventListener('change', fillStops); }
    if ($('#gAdd')) $('#gAdd').addEventListener('click', () => { const o = opts[+$('#gRoute').value]; game.steps.push({ type: 'ride', ref: o.ref, from: o.from, to: $('#gStop').value }); game.verdict = null; redrawGame(); });
    if ($('#gUndo')) $('#gUndo').addEventListener('click', () => { game.steps.pop(); game.verdict = null; redrawGame(); });
    if ($('#gJudge')) $('#gJudge').addEventListener('click', () => {
      game.verdict = E.judge(M, game.steps, { from: m.from, to: m.to, T: m.T });
      if (game.verdict.score != null && !game.counted) {
        game.counted = true; stats.played++; if (game.verdict.score >= 100) stats.perfect++; store.set('stats', stats);
      }
      redrawGame();
      if (isMobile()) setSheet('expanded');
      setTimeout(() => $('#verdict').scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    });
    renderVerdict();
    // peta
    clearResult();
    showPins(m.from, m.to);
    const groups = [];
    if (game.verdict && game.verdict.ai && game.verdict.ai.found) groups.push({ legs: game.verdict.ai.legs });
    groups.push({ legs: playerLegs(), ghost: !!game.verdict });
    const pts = [[H(m.from).lat, H(m.from).lon], [H(m.to).lat, H(m.to).lon]].concat(drawLegs(groups));
    fitTo(pts);
  }

  function renderVerdict() {
    const v = game.verdict; const box = $('#verdict');
    if (!v) { box.innerHTML = ''; return; }
    const cls = v.kind === 'invalid' ? 'bad' : (v.score >= 90 ? 'good' : v.score >= 70 ? 'mid' : 'bad');
    box.innerHTML = `<div class="verdict ${cls}">
      <h3>${esc(v.title)}</h3>
      ${v.score != null ? `<div class="score"><div class="ring" style="--p:${v.score}" role="img" aria-label="Skor ${v.score} dari 100"><b>${v.score}</b></div><div><div class="label">${esc(v.label || '')}</div><div class="small muted">skor = waktu AI ÷ waktumu × 100</div></div></div>` : ''}
      <p>${esc(v.msg)}</p>
      ${v.ai && v.ai.found ? `<div class="why-title">Rute saya (${Math.round(v.ai.totalMin)} menit)</div>${timelineHtml(v.ai.legs, game.mission.T)}` : ''}
      <p class="small muted">Di peta: garis berwarna = rute AI, garis putus-putus gelap = rutemu.</p>
      <div class="actions"><button class="secondary" id="gAgain">Coba lagi misi ini</button><button class="primary" id="gNext">Misi berikutnya</button></div>
    </div>`;
    $('#gAgain').addEventListener('click', () => { game.steps = []; game.verdict = null; redrawGame(); });
    $('#gNext').addEventListener('click', newMission);
  }

  if (isMobile()) setSheet('peek');
  if (map) map.once('load', () => {
    fitTo(allLatLngs);
    // atribusi ringkas: tampil sebagai tombol (i), tidak menutupi peta di HP
    const at = $('.maplibregl-ctrl-attrib'); if (at && isMobile()) at.classList.remove('maplibregl-compact-show');
  });

  // dukungan "Tambahkan ke layar utama" (service worker hanya jalan di https atau localhost)
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || local)) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
