// map.js — «Карта»: where to ride from Barcelona by train, and what is already ridden. The ground is under fog, rides open it.
// Apart from the rest on purpose; to remove it: delete this file, map/, the <script> line in index.html, the name in sw.js
// ASSETS, the `.map-` block in style.css, and the TrainMap?. hooks in app.js/food.js.
// For every member; the routes are around Barcelona and lie in the database (training_map, members only), not in this public
// repository. Rides come from the person's own Garmin (`train`, actions activities and tracks) and stay in this browser, in
// the same IndexedDB as the year film. Trains come from `train-trains`. Roads, tiles and the spare timetable lie in map/.
// All of it is made by apps/routes in the notes repository.
(() => {
  if (!window.TrainApp) return;
  const A = window.TrainApp, {L: t, esc, cloud, toast, icon} = A, $ = s => document.querySelector(s);
  const on = () => !!cloud.me?.member;
  const fn = async (name, body) => {
    const {data, error} = await cloud.client.functions.invoke(name, {body});
    if (error) { let b = null; try { b = await error.context?.json?.(); } catch {} return {error: b?.error || 'unavailable'}; }
    return data || {error: 'unavailable'};
  };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }, read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

  /* ---------- words and numbers ---------- */
  const loc = () => A.lang() === 'ru' ? 'ru-RU' : 'en-GB';
  const num = x => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x)).toLocaleString(loc());
  const pl = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? b : c;
  const hm = m => `${Math.floor(m / 60) % 24}:${String(Math.round(m) % 60).padStart(2, '0')}`;
  const dur = m => m < 60 ? `${Math.round(m)} ${t('мин', 'min')}` : `${Math.floor(m / 60)}:${String(Math.round(m) % 60).padStart(2, '0')}`;
  const KM = () => t('км', 'km'), cap = s => s[0].toUpperCase() + s.slice(1);
  const dmy = d => d.toLocaleDateString(loc(), {day: 'numeric', month: 'long'}), noon = iso => new Date(iso + 'T12:00');

  /* ---------- state ---------- */
  const S = {kind: 'g', st: 'all', day: 'sat', go: 525, far: '999', sort: 'near', fog: 1, ...read('train.map', {})};
  const keep = () => save('train.map', {...S, ...trip?.was}); // a trip moves the day and the hour for its own time only
  let R = [], W = null, T = null, places = [], rides = [], G = null, days = [], opened = read('train.map.open', null);
  let live = read('train.map.live', {}), sel = null, station = null, com = null, listAt = 0, listN = 24;
  let trip = null, base = null, stage = 'new', trainsBusy = false, trainsNote = '', ridesNote = '', ridesBusy = false, counting = false;
  const marks = () => A.state.map?.marks || {};

  // The coming Saturday and Sunday, today included, and for a trip also today and tomorrow; asked anew every time, the app can stay open for days.
  function weekend() {
    const now = new Date(), w = now.getDay(), at = n => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n, 12); return {d, iso: A.ymd(d), k: A.ymd(d).replaceAll('-', '')}; };
    return {sat: at((6 - w + 7) % 7), sun: at((7 - w) % 7), d0: at(0), d1: at(1), w};
  }
  const D = (k = S.day) => weekend()[k];
  function sunset(d) {
    const y = d.getFullYear(), n = Math.floor((d - new Date(y, 0, 0)) / 864e5), B = 2 * Math.PI * (n - 81) / 364, eq = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    const de = 23.45 * Math.PI / 180 * Math.sin(B), la = 41.5 * Math.PI / 180, half = Math.acos((Math.sin(-.01454) - Math.sin(la) * Math.sin(de)) / (Math.cos(la) * Math.cos(de))) * 720 / Math.PI;
    const last = m => { const e = new Date(Date.UTC(y, m + 1, 0, 1)); e.setUTCDate(e.getUTCDate() - e.getUTCDay()); return e; };
    return 720 - eq - 8.4 + (d >= last(2) && d < last(9) ? 120 : 60) + half;
  }

  /* ---------- geometry ---------- */
  const KX = 83300, KY = 111200; // metres in a degree at 41.6°
  const stopOf = r => r.po == null && r.pb == null ? 1.15 : 1.35; // riding time with stops: a day out by train takes more of them than a loop from home
  const dec = (s, n) => { const o = [], a = Array(n).fill(0); let i = 0; while (i < s.length) { for (let k = 0; k < n; k++) { let b, r = 0, h = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << h; h += 5; } while (b > 31); a[k] += r & 1 ? ~(r >> 1) : r >> 1; } o.push(n > 1 ? [a[0] / 1e5, a[1] / 1e5] : a[0]); } return o; };
  const dist = (a, b) => Math.hypot((a[0] - b[0]) * KY, (a[1] - b[1]) * KX) / 1e3;
  const walk = (P, step, f) => { for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], d = dist(a, b), n = Math.ceil(d / step) || 1; for (let q = 0; q < n; q++) { const u = (q + .5) / n; f(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, d / n, i); } } };
  const merc = P => { const o = new Float64Array(P.length * 2); P.forEach((p, i) => { const r = p[0] * Math.PI / 180; o[2 * i] = (p[1] + 180) / 360; o[2 * i + 1] = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; }); return o; };
  const box = m => { let a = 9, b = 9, c = -9, d = -9; for (let i = 0; i < m.length; i += 2) { a = Math.min(a, m[i]); c = Math.max(c, m[i]); b = Math.min(b, m[i + 1]); d = Math.max(d, m[i + 1]); } return [a, b, c, d]; };
  // Ridden lines in a 250 m grid: near(lat, lon, metres) answers whether a ride passed by.
  const grid = () => {
    const H = new Map(), k = (x, y) => Math.floor(x / 250) * 1e5 + Math.floor(y / 250);
    return {
      add(P) { for (let i = 1; i < P.length; i++) { const s = [P[i - 1][1] * KX, P[i - 1][0] * KY, P[i][1] * KX, P[i][0] * KY], n = Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / 120) || 1; let l = null; for (let q = 0; q <= n; q++) { const c = k(s[0] + (s[2] - s[0]) * q / n, s[1] + (s[3] - s[1]) * q / n); if (c !== l) { const a = H.get(c); a ? a.push(s) : H.set(c, [s]); l = c; } } } },
      near(la, lo, m) { const x = lo * KX, y = la * KY, c = k(x, y); for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const s of H.get(c + u * 1e5 + v) || []) { const dx = s[2] - s[0], dy = s[3] - s[1], l = dx * dx + dy * dy, w = l ? Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / l)) : 0; if (Math.hypot(x - s[0] - w * dx, y - s[1] - w * dy) < m) return true; } return false; },
    };
  };
  const inside = (r, y, x) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][0] > y) !== (r[j][0] > y) && x < (r[j][1] - r[i][1]) * (y - r[i][0]) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; };

  /* ---------- what the rides have opened ---------- */
  function rebuild() { // in order of date: each ride opens what the earlier ones had not
    G = grid(); days = []; const by = new Map(); for (const r of rides) by.get(r.d)?.push(r) || by.set(r.d, [r]);
    for (const d of [...by.keys()].sort()) { const list = by.get(d); let nw = 0; for (const r of list) walk(r.P, .15, (a, o, l) => { if (!G.near(a, o, 100)) nw += l; }); for (const r of list) G.add(r.P); days.push({d, nw, name: list[0].name, n: list.length}); }
    for (const r of R) measure(r); base = findBase();
    for (const s of W?.st || []) s.on = G.near(s.la, s.lo, 400);
    if (V) { V.fog.redraw(); V.rides(); }
    if (tripEl) tripDraw();
  }
  function measure(r) { // `on`: which pieces of a route are ridden; `neu`: km that are not
    const e = []; walk(r.ll, .08, (a, o, l, i) => { (e[i] ??= [0, 0])[0] += l; if (G.near(a, o, 140)) e[i][1] += l; }); let op = 0, all = 0;
    r.on = r.ll.map((_, i) => { const q = e[i]; if (!q) return 0; op += q[1]; all += q[0]; return q[1] * 2 > q[0] ? 1 : 0; }); r.on[0] = r.on[1] || 0; r.cov = Math.round(op / all * 100); r.neu = r.km * (1 - op / all);
  }
  const nets = {}, net = k => nets[k] ??= J(`net/${k}.json`).then(o => Object.entries(o).flatMap(([c, a]) => a.map(s => { const P = dec(s, 2), m = merc(P); return {c, P, m, b: box(m)}; }))).catch(e => { delete nets[k]; throw e; });
  const sigOf = () => `${rides.length}:${rides.at(-1)?.id || ''}`;
  async function count() { // km of open gravel by comarca: every gravel road of the squares the rides touch
    const sig = sigOf(); if (!W || !rides.length || counting || opened?.sig === sig) return; counting = true;
    try {
      const ks = new Set(), km = {}; for (const r of rides) for (let i = 0; i < r.m.length; i += 2) { const k = `${Math.floor(r.m[i] * 1024)}_${Math.floor(r.m[i + 1] * 1024)}`; if (W.net.includes(k)) ks.add(k); }
      for (const k of ks) { for (const l of await net(k)) walk(l.P, .06, (a, o, d) => { if (G.near(a, o, 100)) km[l.c] = (km[l.c] || 0) + d; }); await new Promise(f => setTimeout(f, 0)); }
      opened = {sig, km}; save('train.map.open', opened);
    } catch (e) { console.warn('map count', e); } finally { counting = false; }
    if (A.view.v === 'map') A.render();
  }
  const kmOf = c => opened?.km[c.i] || 0;

  /* ---------- rides from Garmin, kept on the device ---------- */
  const idb = () => new Promise((ok, no) => { const r = indexedDB.open('train-recap', 1); r.onupgradeneeded = () => r.result.createObjectStore('tracks'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  async function store(mode, f) { try { const d = await idb(); return await new Promise((ok, no) => { const x = d.transaction('tracks', mode), q = f(x.objectStore('tracks')); x.oncomplete = () => { d.close(); ok(q?.result); }; x.onerror = x.onabort = () => { d.close(); no(x.error); }; }); } catch { return null; } }
  const INDOOR = /virtual|indoor/, WAIT = [3, 10, 30, 60], pause = s => new Promise(f => setTimeout(f, s * 1000));
  const HERE = [40.4, 43, -.3, 3.8]; // the map's own ground; rides elsewhere stay out
  async function show(list, have) {
    rides = list.filter(a => have[a.id]?.line).map(a => { const P = dec(have[a.id].line, 2), m = merc(P); return {id: a.id, d: a.d, name: a.name, P, m, b: box(m)}; }).filter(r => r.P.some(p => p[0] > HERE[0] && p[0] < HERE[1] && p[1] > HERE[2] && p[1] < HERE[3])).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.id - b.id);
    rebuild();
  }
  async function loadRides(loud) {
    if (ridesBusy || !cloud.user || !cloud.me?.garmin?.linked) { if (loud && !ridesBusy) { ridesNote = t('Garmin не подключён. Подключи его в настройках.', 'Garmin isn’t linked. Link it in Settings.'); A.render(); } return; }
    ridesBusy = true; const uid = cloud.user.id, key = id => `${uid}:${id}`, say = s => { ridesNote = s; const e = $('#mapRides'); if (e) { e.textContent = s; e.hidden = false; } };
    const kept = async list => { const o = {}; await store('readonly', s => { for (const a of list) { const q = s.get(key(a.id)); q.onsuccess = () => { if (q.result) o[a.id] = q.result; }; } }); return o; };
    try {
      const old = await store('readonly', s => s.get(key('map-list')));
      if (old?.list?.length && !rides.length) { await show(old.list, await kept(old.list)); if (A.view.v === 'map') A.render(); }
      if (!loud && old && Date.now() - old.at < 18e5) { count(); return; }
      say(t('Смотрю, что нового в Garmin…', 'Checking Garmin for new rides…'));
      let d; for (let i = 0; ; i++) { d = await fn('train', {action: 'activities', from: `${new Date().getFullYear() - 2}-01-01`, to: A.todayStr()}); if (!['garmin_unavailable', 'unavailable'].includes(d.error) || i > 1) break; await pause(WAIT[i]); }
      if (d.error || d.linked === false) throw new Error(d.error || 'garmin_unavailable');
      const list = (d.activities || []).filter(a => a.sport === 'bike' && a.km >= 1 && !INDOOR.test(a.type || '')).map(a => ({id: a.id, d: a.start.slice(0, 10), name: a.name})), have = await kept(list), before = rides.length;
      let todo = list.filter(a => !have[a.id]).map(a => a.id), idle = 0; const tries = {};
      while (todo.length) {
        const parts = [], again = [], had = Object.keys(have).length; let refused = false; for (let i = 0; i < todo.length; i += 6) parts.push(todo.slice(i, i + 6));
        await Promise.all([0, 1].map(async () => { while (parts.length && !refused) {
          say(t(`Треки из Garmin · ${Object.keys(have).length} / ${list.length}`, `Tracks from Garmin · ${Object.keys(have).length} / ${list.length}`));
          const ids = parts.shift(), r = await fn('train', {action: 'tracks', ids}), got = r.tracks || [], ok = got.filter(x => !x.error), busy = !!r.error || got.some(x => x.error === 'busy'); if (busy) refused = true;
          for (const x of ok) have[x.id] = x.none ? {none: true} : {line: x.line, ele: x.ele};
          if (ok.length) await store('readwrite', s => { for (const x of ok) s.put(have[x.id], key(x.id)); });
          for (const id of ids) if (!have[id] && (busy || (tries[id] = (tries[id] || 0) + 1) < 3)) again.push(id);
        } }));
        todo = [...again, ...parts.flat()]; if (!todo.length) break;
        idle = Object.keys(have).length > had ? 0 : idle + 1; if (idle > 2) break; // what has loaded is shown; the rest next time
        say(t('Garmin просит паузу, продолжу сам', 'Garmin asked for a pause, carrying on soon')); await pause(WAIT[idle]);
      }
      if (cloud.user?.id !== uid) return;
      if (!todo.length) await store('readwrite', s => { s.put({at: Date.now(), list}, key('map-list')); });
      await show(list, have); const nw = rides.length - before;
      ridesNote = todo.length ? t(`Не загрузилось поездок: ${todo.length}. Нажми ещё раз позже.`, `Rides not loaded: ${todo.length}. Try again later.`) : loud ? nw > 0 ? t(`Добавил ${nw} ${pl(nw, 'поездку', 'поездки', 'поездок')}.`, `Added ${nw} ${nw === 1 ? 'ride' : 'rides'}.`) : t('Новых поездок нет.', 'No new rides.') : '';
    } catch (e) { console.warn('map rides', e); ridesNote = e.message === 'key_rejected' ? t('Garmin не принял ключ. Обнови его в настройках.', 'Garmin rejected the key. Renew it in Settings.') : t('Garmin не ответил. Показываю то, что уже загружено.', 'Garmin didn’t answer. Showing what has loaded before.'); }
    finally { ridesBusy = false; if (A.view.v === 'map') A.render(); count(); }
  }

  /* ---------- trains: today's answer, then the packed timetable, then the closest similar day ---------- */
  const pk = i => `${T.pairs[i].o}|${T.pairs[i].d}`;
  function packedRows(i, day) {
    const {k, iso} = D(day), a = T.days[k]?.[i]; if (a != null) return T.pats[a];
    const w = noon(iso).getDay(), q = Object.keys(T.days).filter(d => T.days[d][i] != null && noon(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`).getDay() === w).sort((x, y) => Math.abs(x - k) - Math.abs(y - k))[0];
    return q ? T.pats[T.days[q][i]] : [];
  }
  const rows = (i, day = S.day) => i == null ? null : live.days?.[D(day).iso]?.rows[pk(i)] || packedRows(i, day);
  const exact = () => T.pairs.every((p, i) => T.days[D().k]?.[i] != null);
  // Renfe turns away whoever asks too much, so the whole day is read only by the button, and only for the routes of the shown
  // kind (gravel or road), at most 90 directions. By itself the app asks for the notices once an hour and for the two
  // directions of an opened route.
  let quietTill = 0, checkFail = false;
  const checked = (k, day = S.day) => live.days?.[D(day).iso]?.ok?.[k] || 0, legs = r => [r.po, r.pb].filter(i => i != null && !T.pairs[i].f);
  async function loadTrains(loud, r) {
    if (trainsBusy || !T || !cloud.user) return; const day = S.day, {iso} = D(day);
    const kd = S.kind === 'r' ? 'r' : 'g', shown = new Set(loud ? R.filter(x => x.k === kd).flatMap(legs) : []), last = p => checked(pk(p.i));
    const ps = T.pairs.map((p, i) => ({...p, i})).filter(p => !p.f && p.a && p.b && (shown.has(p.i) || r && Date.now() > quietTill && legs(r).includes(p.i) && Date.now() - checked(pk(p.i)) > 432e5)).sort((x, y) => last(x) - last(y)).slice(0, 90);
    if (!ps.length && Date.now() - (live.noticed || 0) < 36e5) return;
    trainsBusy = loud ? 'all' : 'some'; trainsNote = ''; checkFail = false; trainsRow();
    const a = await fn('train-trains', {action: 'timetable', date: iso, pairs: ps.map(p => ({k: pk(p.i), a: p.a, b: p.b, r: p.r || 0, c: p.c ? 1 : 0}))});
    if (a.alerts) { live.alerts = a.alerts; live.noticed = Date.now(); }
    if (a.rows) {
      const out = {}, ok = {}; let kept = (a.failed || []).length;
      for (const p of ps) {
        const k = pk(p.i), L0 = a.rows[k]; if (!L0) continue; const old = packedRows(p.i, day);
        if (!L0.length && old.length > 3) { kept++; continue; } // no trains at all where there are always many: keep the spare timetable
        ok[k] = Date.now(); out[k] = L0.map(x => x[2] ? x : [x[0], x[1], old.find(y => y[0] === x[0] || y[1] === x[1])?.[2] || p.l.find(l => /^R1\d/.test(l)) || 'Regional']);
      }
      const today = A.todayStr(), was = live.days?.[iso] || {};
      live = {...live, days: {...Object.fromEntries(Object.entries(live.days || {}).filter(([d]) => d >= today)), [iso]: {seen: loud ? {...was.seen, [kd]: a.at} : was.seen, rows: {...was.rows, ...out}, ok: {...was.ok, ...ok}}}};
      if (kept && loud) trainsNote = t(`Направлений без ответа: ${kept}, для них прежнее расписание`, `Directions with no answer: ${kept}, the earlier timetable stays`); checkFail = !!kept && !loud;
    } else {
      if (a.error === 'renfe_refused') quietTill = Date.now() + 18e5;
      if (loud) trainsNote = {renfe_changed: t('Renfe ответил в незнакомом виде, оставил прежнее расписание', 'Renfe answered in an unknown form, the earlier timetable stays'), renfe_refused: t('Renfe просит подождать. Попробуй через полчаса, пока прежнее расписание', 'Renfe asks to wait. Try in half an hour; the earlier timetable stays')}[a.error] || t('Renfe не ответил, показываю прежнее расписание', 'Renfe didn’t answer, showing the earlier timetable'); else checkFail = !!ps.length;
    }
    save('train.map.live', live); trainsBusy = false; if (A.view.v === 'map') A.render();
    if (sel && sel !== r && !checkFail) loadTrains(false, sel); // a route opened meanwhile
  }
  const clock = x => { const d = new Date(x); return `${A.ymd(d) === A.todayStr() ? t('сегодня', 'today') : dmy(d)} ${t('в', 'at')} ${d.toLocaleTimeString(loc(), {hour: '2-digit', minute: '2-digit'})}`; };
  const packedNote = () => exact() ? t(`По расписанию от ${dmy(noon(T.at))}`, `From the timetable of ${dmy(noon(T.at))}`) : t('На этот день расписания нет, показан похожий', 'No timetable for this day yet, showing a similar one');
  function checkNote(r) { // under the plan of a route
    const ks = legs(r).map(pk); if (!ks.length) return ''; const at = Math.min(...ks.map(k => checked(k)));
    return trainsBusy ? t('Сверяю поезда с Renfe…', 'Checking the trains with Renfe…') : at ? t(`Поезда сверены с Renfe ${clock(at)}`, `Trains checked with Renfe ${clock(at)}`) : packedNote() + (checkFail || Date.now() < quietTill ? t('. Renfe сейчас не ответил, проверь перед выездом', '. Renfe didn’t answer just now, check before you go') : '');
  }

  // What the dirt is like, by the map: r.q = [good, may shake, stones or ruts, unknown], km.
  const SOIL = [() => t('ровный', 'smooth'), () => t('может трясти', 'may shake'), () => t('камни или колея', 'stones or ruts'), () => t('качество неизвестно', 'quality unknown')]; // their colours are .s0 to .s3 in style.css
  const shake = r => { const [g, m, x, u] = r.q || [0, 0, 0, 0], s = g + m + x + u; return s < 1 ? 0 : (m * .4 + x * 2 + u * .3) / s; };
  const soil = r => { // one or two words for a card
    const [g, m, x, u] = r.q || [], s = g + m + x + u; if (!(s >= 1)) return '';
    return x >= 2 && x / s >= .08 ? t('есть камни', 'some stones') : u / s >= .4 ? t('качество неясно', 'quality unclear') : (m + x) / s >= .4 ? t('местами трясёт', 'shaky in places') : (g / s >= .6) ? t('в основном ровный', 'mostly smooth') : t('разный', 'mixed');
  };
  const dirtMeta = r => r.k !== 'g' ? '' : t(`грунт ${r.un}%`, `${r.un}% gravel`) + (soil(r) ? `, ${soil(r)}` : '');
  const soilHTML = r => {
    if (!r.q || r.q.reduce((a, b) => a + b, 0) < 1) return ''; const sum = r.q.reduce((a, b) => a + b, 0);
    return `<div class="section-title">${t('Грунт', 'Gravel')}, ${num(sum)} ${KM()}</div><div class="map-soil" aria-hidden="true">${r.q.map((x, i) => x / sum >= .01 ? `<i class="s${i}" style="flex:${x}"></i>` : '').join('')}</div><p class="map-key">${r.q.map((x, i) => x >= .1 ? `<span><i class="s${i}"></i>${SOIL[i]()} ${num(x)} ${KM()}</span>` : '').join('')}</p>`;
  };

  // What the data says in words: towns on the way, then what is good to know before choosing it.
  const viaText = r => r.via?.length ? `${t('Через', 'Via')} ${r.via.join(', ')}.` : '';
  const worth = r => [
    r.dead ? t(`${num(r.dead)} км туда и обратно по одной дороге.`, `${num(r.dead)} km out and back on the same road.`) : '',
    r.foot ? t(`Около ${r.foot} м придётся пройти пешком.`, `About ${r.foot} m on foot.`) : '',
    r.big >= (r.k === 'g' ? 10 : 45) ? t(`${r.big}% пути идёт по крупным дорогам.`, `${r.big}% of the way is on main roads.`) : '',
  ].filter(Boolean);

  /* ---------- a route on the chosen day ---------- */
  const from = r => r.at ? t(`Метро ${r.at}`, `${r.at} metro`) : ''; // where the routes without a train there begin
  const state = r => marks()[r.id]?.s || (r.cov >= 60 ? 'been' : r.cov < 20 ? 'new' : 'part'), want = r => !!marks()[r.id]?.want;
  const med = r => { if (r.po == null) return 0; const a = rows(r.po).map(x => x[1] - x[0]).sort((a, b) => a - b); return a[a.length >> 1] ?? 999; };
  function plan(r, go = S.go) {
    const p = {}; let at = go;
    if (r.po != null) { const c = rows(r.po).find(x => x[0] >= at); if (!c) return null; p.dep = c; at = c[1] + 10; }
    p.start = at; p.fin = at + r.mv * stopOf(r);
    if (r.pb != null) { const c = rows(r.pb).find(x => x[0] >= p.fin + 8); p.home = c ? c[1] : null; p.ret = c; } else p.home = p.fin;
    return p;
  }
  function shown() { // the loops from town lie on top of each other, so the overview has them only by the filter
    const k = S.kind === 'r' ? 'r' : 'g', a = R.filter(r => r.k === k && (S.far === '0' ? r.po == null : !r.id.startsWith('c-') && med(r) <= +S.far) && (!station || r.s === station) && (S.st === 'all' || (S.st === 'want' ? want(r) : S.st === 'new' ? state(r) !== 'been' : state(r) === 'been')));
    const key = {near: r => med(r) * 1000 + r.km, neu: r => -r.neu, home: r => plan(r)?.home ?? 9999, short: r => r.km, long: r => -r.km, dirt: r => -r.un, flat: shake}[S.sort] || (r => med(r));
    return a.map(r => [key(r), r]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }

  /* ---------- the screen ---------- */
  const seg = (a, list, cur, label) => `<div class="seg" role="group" aria-label="${label}">${list.map(([v, n]) => `<button data-a="${a}" data-v="${v}" aria-pressed="${cur === v}">${n}</button>`).join('')}</div>`;
  const gear = () => `<button class="nav-btn icon-btn" data-a="settings" aria-label="${t('Настройки', 'Settings')}">${icon('gear', 22)}</button>`;
  const head = back => `<header class="nav"><div class="nav-row">${back ? `<button class="nav-btn" data-a="map-back">${icon('left')}${back}</button>` : window.TrainFood?.tabs('map') || ''}${gear()}</div></header>`;
  const kinds = () => seg('map-kind', [['g', t('Гравий', 'Gravel')], ['r', t('Шоссе', 'Road')], ['x', t('Открытия', 'Opened')]], S.kind, t('Раздел', 'Section'));
  const slot = () => `<div class="map-box"><div id="mapSlot" class="map-slot"></div><button class="chip map-fog" data-a="map-fog" aria-pressed="${!!S.fog}">${t('Туман', 'Fog')}</button></div><p class="map-key" id="mapKey">${legend()}</p>`;
  function legend() {
    const i = (c, n) => `<span><i style="background:${c}"></i>${n}</span>`, near = V?.map.getZoom() >= 10.5 ? i('var(--map-track)', t('грунт рядом', 'gravel nearby')) : '';
    return i('var(--map-done)', t('открыто', 'ridden')) + (sel?.k === 'g' ? i('var(--map-new)', t('грунт', 'gravel')) + i('var(--map-road)', t('асфальт', 'paved')) : S.kind === 'x' && !sel ? '' : i('var(--map-new)', t('новое', 'new'))) + near;
  }
  function trainsStatus() {
    const at = live.days?.[D().iso]?.seen?.[S.kind === 'r' ? 'r' : 'g'];
    return trainsBusy === 'all' ? t('Спрашиваю Renfe, подожди немного…', 'Asking Renfe, one moment…') : trainsNote || (at ? t(`Обновлены ${clock(at)}`, `Updated ${clock(at)}`) : packedNote());
  }
  const trainsHTML = () => {
    const all = live.alerts || [], ls = [...new Set(all.flatMap(a => a.l.length > 9 ? [t('вся сеть', 'all lines')] : a.l))].sort((a, b) => a.localeCompare(b, 'en', {numeric: true}));
    return `<div class="row"><span class="t"><b>${t('Поезда Rodalies', 'Rodalies trains')}</b><span role="status">${esc(trainsStatus())}</span></span><button class="btn quiet sm" data-a="map-trains" ${trainsBusy === 'all' ? 'disabled' : ''}>${t('Обновить', 'Refresh')}</button></div>
      ${ls.length ? `<details class="map-alerts"><summary>${t('Renfe предупреждает', 'Renfe notices')}: ${esc(ls.join(', '))}</summary>${all.map(a => `<p lang="es"><b>${a.l.length > 9 ? t('Вся сеть', 'All lines') : esc(a.l.join(', '))}</b> ${esc(a.t)}</p>`).join('')}</details>` : ''}`;
  };
  function trainsRow() { const e = $('#mapTrains'), c = $('#mapCheck'); if (e) e.innerHTML = trainsHTML(); if (c && sel) c.textContent = checkNote(sel); }
  function row(r) {
    const p = plan(r), been = state(r) === 'been', sub = [r.po != null ? dur(med(r)) : t('из города', 'from town'), `${Math.round(r.km)} ${KM()}`, `+${r.up} ${t('м', 'm')}`, dirtMeta(r)].filter(Boolean).join(' · ');
    return `<button class="row map-row" data-a="map-open" data-id="${r.id}"><span class="t"><b>${esc(r.t)}</b><span>${sub}</span></span><span class="v"><b class="${been ? 'muted' : 'map-new'}">${been ? t('были', 'ridden') : `+${num(r.neu)} ${KM()}`}</b><span>${want(r) ? t('хотим · ', 'wish · ') : ''}${p?.home ? `${t('дома', 'home')} ${hm(p.home)}` : t('нет поезда', 'no train')}</span></span></button>`;
  }
  const listHTML = () => {
    const a = shown();
    return a.length ? `<div class="map-count"><span class="muted">${a.length} ${t(pl(a.length, 'маршрут', 'маршрута', 'маршрутов'), a.length === 1 ? 'route' : 'routes')}${station ? ` ${t('от', 'from')} ${esc(station)} <button class="nav-btn link" data-a="map-clear">${t('сбросить', 'clear')}</button>` : ''}</span><button class="btn quiet sm" data-a="map-pick">${t('Выбери за меня', 'Pick for me')}</button></div><div class="list">${a.map(row).join('')}</div>`
      : `<p class="empty">${t('Под эти условия ничего нет.', 'Nothing matches.')} <button class="nav-btn link strong" data-a="map-clear">${t('Сбросить фильтры', 'Clear filters')}</button></p>`;
  };
  const opt = (v, n, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${n}</option>`;
  function browse() {
    const w = weekend(), d = w[S.day], n = (k, a) => `${a} ${w[k].d.getDate()}`;
    return `${head()}<div class="title"><h1>${esc(dmy(d.d))}<span class="sub">${esc(cap(d.d.toLocaleDateString(loc(), {weekday: 'long'})))}${d.iso === A.todayStr() ? t(', сегодня', ', today') : ''}</span></h1></div>
      <div class="map-cols"><div class="map-side"><button class="btn primary trip-go" data-a="map-trip">${t('Подобрать под время', 'Find a ride that fits')}</button>${kinds()}${slot()}<p class="hint map-note" id="mapRides" role="status"${ridesNote ? '' : ' hidden'}>${esc(ridesNote)}</p></div><div class="map-main">
      <div class="map-when">${seg('map-day', [['sat', n('sat', t('Сб', 'Sat'))], ['sun', n('sun', t('Вс', 'Sun'))]].sort((a, b) => w[a[0]].iso < w[b[0]].iso ? -1 : 1), S.day, t('День', 'Day'))}
        <label>${t('На станции в', 'At the station at')} <b class="num" id="mapGo">${hm(S.go)}</b><input type="range" data-map="go" min="390" max="720" step="15" value="${S.go}"></label></div>
      <div class="chips-row wrap" role="group" aria-label="${t('Где были', 'Where ridden')}">${[['all', t('Все', 'All')], ['new', t('Не были', 'New')], ['been', t('Были', 'Ridden')], ['want', t('Хотим', 'Wish list')]].map(([v, x]) => `<button class="chip" data-a="map-st" data-v="${v}" aria-pressed="${S.st === v}">${x}</button>`).join('')}</div>
      <div class="pair map-pair"><label class="field">${t('Дорога до старта', 'Travel time')}<select data-map="far">${[['999', t('Любая', 'Any')], ['0', t('Старт в городе', 'Starts in town')], ['35', t('До 35 минут', 'Up to 35 min')], ['60', t('До часа', 'Up to an hour')], ['90', t('До 1:30', 'Up to 1:30')]].map(x => opt(...x, S.far)).join('')}</select></label>
        <label class="field">${t('Сначала', 'First')}<select data-map="sort">${[['near', t('Ближние', 'Nearest')], ['neu', t('Больше новых дорог', 'Most new roads')], ['home', t('Рано дома', 'Home early')], ['short', t('Короткие', 'Shortest')], ['long', t('Длинные', 'Longest')], ['dirt', t('Больше грунта', 'Most gravel')], ...(S.kind === 'g' ? [['flat', t('Ровный грунт', 'Smooth gravel')]] : [])].map(x => opt(...x, S.sort)).join('')}</select></label></div>
      <div class="list" id="mapTrains">${trainsHTML()}</div><div id="mapList">${listHTML()}</div>${source()}</div></div>`;
  }
  const source = () => `<details class="set-more map-src"><summary>${t('Откуда данные и что проверить', 'Where this comes from')}</summary><p class="hint">${t('Маршруты построены по готовым: популярным у других велосипедистов или официально размеченным. На странице маршрута есть ссылка на исходный. Подъезд от станции или метро достроен по OpenStreetMap и вживую не проверен: перед выездом пролистай GPX. Твои поездки берутся из Garmin и остаются на этом устройстве. По ним же приложение понимает, откуда ты обычно выезжаешь, и считает дорогу до старта. Дорога считается открытой, если трек прошёл в пределах 100 метров. Грунтовые дороги взяты в 12 км от станций, их качество в карте часто не указано.', 'Routes follow ready-made ones, popular with other riders or officially signed; each page links to the original. The way from the station or the metro is added on OpenStreetMap and not ridden yet: look through the GPX before you go. Your rides come from Garmin and stay on this device. They also tell the app where you usually set out from, to count the way to the start. A road counts as ridden when a track passed within 100 metres. Gravel roads are taken within 12 km of the stations; their state is often unknown.')}</p><p class="hint">${t('Поезда берутся из расписания Renfe. Два поезда маршрута сверяются, когда ты его открываешь, все сразу обновляет кнопка. FGC загружен на весь 2027 год. Велосипед в поездах бесплатный, но в полный могут не пустить. В автобус вместо R3 берут до пяти велосипедов.', 'Trains come from Renfe’s timetable; the two trains of a route are checked when you open it, all of them by the button. FGC is loaded for all of 2027. Bikes travel free, but a full train may refuse one. The R3 replacement bus takes up to five bikes.')}</p><p class="hint">${t('Время в седле: на гравии 21 км/ч по ровному и час на каждые 2500 м набора, на шоссе 27,5 км/ч и час на 2200 м. На остановки добавлена треть, а на маршрутах без поезда 15%.', 'Riding time: gravel at 21 km/h on the flat plus an hour per 2,500 m of climbing, road at 27.5 km/h plus an hour per 2,200 m. A third more is added for stops, 15% on routes without a train.')}</p></details>`;

  const busBit = () => !live.alerts || live.alerts.some(a => a.l.includes('R3') && /carretera/i.test(a.t));
  function route() {
    const r = sel, p = trip && trek(r) || plan(r), s = state(r), d = D(), sun = sunset(d.d), ob = busBit() && r.o === 'Fabra i Puig', bb = busBit() && r.d === 'Fabra i Puig', out = r.po != null ? T.pairs[r.po] : null;
    const li = (a, b, c) => `<li><span>${a}</span><span>${b}${c ? `<small>${c}</small>` : ''}</span></li>`, Q = [];
    if (p) { if (p.fin > sun) Q.push(t(`Финиш в темноте: закат в ${hm(sun)}. Выезжай раньше или бери свет.`, `You finish in the dark: sunset is at ${hm(sun)}. Leave earlier or take lights.`)); if (r.pb != null && !p.home) Q.push(t('После финиша обратного поезда уже нет.', 'No train back after the finish.')); } else Q.push(t('После этого времени поезда нет, сдвинь выход раньше.', 'No train after this time, set out earlier.'));
    if (ob || bb) Q.push(t('На R3 часть пути едет автобус, до пяти велосипедов на рейс.', 'Part of the R3 is a bus, up to five bikes each.')); Q.push(...worth(r)); if (!r.q && r.rough >= 4) { const k = Math.max(1, Math.round(r.km * r.rough / 100)); Q.push(t(`Около ${k} км грубой дороги: камни или колея.`, `About ${k} km of rough track: stones or ruts.`)); }
    const ln = new Set([p?.dep?.[2], p?.ret?.[2], ob || bb ? 'R3' : null].filter(Boolean)), al = (live.alerts || []).filter(a => a.l.some(x => ln.has(x))), cur = marks()[r.id]?.s;
    return `${head(trip ? t('К вариантам', 'Back to the options') : t('Все маршруты', 'All routes'))}<div class="map-cols"><div class="map-side">${slot()}</div><div class="map-main">
      <section class="hero bike"><div class="hero-when"><span>${cap(d.d.toLocaleDateString(loc(), {weekday: 'long', day: 'numeric', month: 'long'}))}</span><span>${out ? t(`${dur(med(r))} до старта`, `${dur(med(r))} to the start`) : r.at ? esc(t(`старт от метро ${r.at}`, `from ${r.at} metro`)) : t('старт в городе', 'starts in town')}</span></div>
        <h2 class="hero-title sm-title">${esc(r.t)}</h2><div class="hero-meta">${[`${Math.round(r.km)} ${KM()}`, `+${r.up} ${t('м', 'm')}`, dirtMeta(r), t(`${dur(r.mv)} в седле`, `${dur(r.mv)} riding`)].filter(Boolean).join(' · ')}</div>
        <p class="hero-why">${r.neu >= 1 ? t(`Откроет ${num(r.neu)} км новых дорог.`, `Opens ${num(r.neu)} km of new roads.`) : t('Все дороги здесь уже открыты.', 'Every road here is already ridden.')}</p>
        <div class="hero-acts"><button class="btn primary sm" data-a="map-gpx">${t('Скачать GPX', 'Get the GPX')}</button><button class="btn quiet sm" data-a="map-want" aria-pressed="${want(r)}">${want(r) ? t('Хотим ✓', 'On the wish list ✓') : t('Хотим', 'Wish list')}</button></div></section>
      ${r.via?.length ? `<p class="map-what">${esc(viaText(r))}</p>` : ''}
      ${p ? `<ul class="evlist map-plan">${p.door ? li(hm(p.out), t('Из дома', 'Leave home')) : ''}${p.dep ? li(hm(p.dep[0]), esc(r.o), ob ? t('автобус R3', 'R3 bus') + (out.d === 'Vic' || out.d === 'Centelles' ? '' : t(', потом поезд из Vic', ', then the train from Vic')) : `${t('поезд', 'train')} ${esc(p.dep[2] || '')}`) + li(hm(p.dep[1]), `${esc(r.s)}, ${t('старт', 'start')}`) : li(hm(p.start), r.at ? `${esc(from(r))}, ${t('старт', 'start')}` : t('Старт из города', 'Start from town'))}${li(hm(p.fin), r.b || r.at ? `${esc(r.b || from(r))}, ${t('финиш', 'finish')}` : t('Финиш в городе', 'Finish in town'), t(`${dur(r.mv)} в седле и ${dur(r.mv * (stopOf(r) - 1))} на остановки`, `${dur(r.mv)} riding and ${dur(r.mv * (stopOf(r) - 1))} of stops`))}${p.ret ? li(hm(p.ret[0]), bb ? t('R3 домой, поезд и автобус', 'R3 home, train and bus') : t(`Поезд ${esc(p.ret[2] || '')} домой`, `${esc(p.ret[2] || '')} train home`)) + li(hm(p.ret[1]), esc(r.d)) : ''}${p.door ? li(hm(p.door), t('Дома', 'Home')) : ''}</ul>${legs(r).length ? `<p class="hint map-note" id="mapCheck" role="status">${esc(checkNote(r))}</p>` : ''}` : ''}
      ${Q.length ? `<ul class="verdicts">${Q.map(x => `<li class="warn">${esc(x)}</li>`).join('')}</ul>` : ''}${al.map(a => `<details class="map-alerts"><summary>${t('Renfe о', 'Renfe on')} ${esc(a.l.filter(x => ln.has(x)).join(', '))}</summary><p lang="es">${esc(a.t)}</p></details>`).join('')}
      ${soilHTML(r)}<div class="section-title">${t('Профиль', 'Profile')}</div><svg id="mapProf" class="map-prof" role="img" aria-label="${t(`Профиль высот, до ${r.top} м`, `Elevation, up to ${r.top} m`)}"></svg><div class="xaxis"><span id="mapAt">${t(`до ${r.top} м`, `up to ${r.top} m`)}</span><span>${Math.round(r.km)} ${KM()}</span></div>
      <div class="section-title">${t('Были здесь?', 'Ridden it?')}</div>${seg('map-mark', [['been', t('Были', 'Yes')], ['new', t('Не были', 'No')]], s === 'part' ? '' : s, t('Отметка', 'Mark'))}<p class="hint">${cur ? t('Отмечено тобой. Нажми ещё раз, чтобы считать по трекам.', 'Marked by you. Tap again to go by the tracks.') : t(`По трекам пройдено ${r.cov}%.`, `By the tracks, ${r.cov}% is ridden.`)}</p>
      ${r.url ? `<a class="nudge" href="${esc(r.url)}" target="_blank" rel="noopener"><span>${r.src === 'o' ? t('Официальная страница маршрута', 'The route’s official page') : r.src === 'w' ? t('Размеченный маршрут на карте', 'The signed route on a map') : t('Исходный маршрут с фотографиями', 'The original route with photos')}</span><span class="nudge-go">↗</span></a>` : ''}</div></div>`;
  }

  const MS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000], next = k => MS.find(m => m > k);
  function openedScreen() {
    const C = W.com, sum = C.reduce((a, c) => a + kmOf(c), 0), tot = C.reduce((a, c) => a + c.km, 0), n = C.filter(c => kmOf(c) >= 1).length, st = W.st.filter(s => s.on).length, wait = counting || ridesBusy && !opened || (rides.length && !opened), none = !rides.length && !wait;
    if (com) {
      const c = com, k = kmOf(c), rs = R.filter(r => r.com.includes(c.i)).sort((a, b) => b.neu - a.neu), ss = W.st.filter(s => c.ll.some(x => inside(x, s.la, s.lo))).sort((a, b) => a.t - b.t);
      return `${head(t('Все комарки', 'All comarques'))}<div class="title"><h1>${esc(c.n)}<span class="sub">${k >= 1 ? t(`Открыто ${num(k)} км грунта из ${num(c.km)}`, `${num(k)} km of gravel ridden out of ${num(c.km)}`) : t(`Здесь ещё не катались · грунта ${num(c.km)} км`, `Not ridden yet · ${num(c.km)} km of gravel`)}</span></h1></div>
        <div class="map-cols"><div class="map-side">${slot()}</div><div class="map-main">${ss.length ? `<p class="map-what">${t('Станции', 'Stations')}: ${ss.slice(0, 8).map(s => `${esc(s.n)} ${dur(s.t)}`).join(', ')}.</p>` : ''}<div class="section-title">${rs.length ? t('Маршруты здесь', 'Routes here') : t('Маршрута сюда пока нет', 'No route here yet')}</div>${rs.length ? `<div class="list">${rs.map(row).join('')}</div>` : ''}</div></div>`;
    }
    const bar = c => { const k = kmOf(c), m = Math.min(next(k) || c.km, c.km), rs = R.filter(r => r.com.includes(c.i)).length; return `<button class="row map-com" data-a="map-com" data-i="${c.i}"><span class="t"><b>${esc(c.n)}</b>${k >= 1 ? `<i class="map-bar"><i style="width:${Math.min(100, k / m * 100).toFixed(0)}%"></i></i>` : ''}<span>${k >= 1 ? t(`до ${num(m)} км ещё ${num(m - k)}`, `${num(m - k)} to go to ${num(m)} km`) : t(`грунта ${num(c.km)} км`, `${num(c.km)} km of gravel`)}${rs ? ` · ${rs} ${t(pl(rs, 'маршрут', 'маршрута', 'маршрутов'), rs === 1 ? 'route' : 'routes')}` : ''}</span></span><span class="v"><b class="${k >= 1 ? 'map-new' : 'muted'}">${k >= 1 ? `${num(k)} ${KM()}` : t('не были', 'new')}</b></span></button>`; };
    return `${head()}<div class="title"><h1>${none ? t('Открытия', 'Opened') : wait ? '…' : `${num(sum)} ${KM()}`}<span class="sub">${none ? t('Появятся, когда загрузятся поездки из Garmin', 'Here once your rides load from Garmin') : wait ? t('Считаю открытые дороги', 'Counting the roads you’ve opened') : t(`грунта открыто из ${num(tot)} рядом со станциями`, `of gravel ridden out of ${num(tot)} near the stations`)}</span></h1></div>
      <div class="map-cols"><div class="map-side">${kinds()}${slot()}</div><div class="map-main">
      <div class="pg-tiles"><div><b class="num">${n}<i class="pg-of">/${C.length}</i></b><span>${t('комарок', 'comarques')}</span></div><div><b class="num">${st}<i class="pg-of">/${W.st.length}</i></b><span>${t('станций', 'stations')}</span></div><div><b class="num">${rides.length}</b><span>${t(pl(rides.length, 'поездка', 'поездки', 'поездок'), 'rides')}</span></div></div>
      <div class="list"><div class="row"><span class="t"><b>${t('Поездки из Garmin', 'Rides from Garmin')}</b><span id="mapRides" role="status">${esc(ridesNote || (days.length ? t(`Последняя ${dmy(noon(days.at(-1).d))}`, `Last one ${dmy(noon(days.at(-1).d))}`) : t('Пока ничего не загружено', 'Nothing loaded yet')))}</span></span><button class="btn quiet sm" data-a="map-rides" ${ridesBusy ? 'disabled' : ''}>${t('Обновить', 'Refresh')}</button></div>
      ${days.slice(-5).reverse().map(d => `<div class="row"><span class="t"><b>${esc(dmy(noon(d.d)))}</b><span>${esc(d.name || '')}</span></span><span class="v"><b class="${d.nw >= 1 ? 'map-new' : 'muted'}">+${num(d.nw)} ${KM()}</b><span>${t('новых дорог', 'of new roads')}</span></span></div>`).join('')}</div>
      <div class="section-title">${t('Комарки', 'Comarques')}</div><div class="list">${[...C].sort((a, b) => kmOf(b) - kmOf(a) || b.km - a.km).map(bar).join('')}</div>${source()}</div></div>`;
  }
  function screen() {
    if (!on()) { A.view.v = 'week'; return ''; }
    const body = stage !== 'ready' ? `${head()}<div class="title"><h1>${t('Карта', 'Map')}<span class="sub">${stage === 'error' ? t('Карта не загрузилась. Проверь сеть.', 'The map didn’t load. Check the connection.') : t('Загружаю маршруты…', 'Loading the routes…')}</span></h1></div>${stage === 'error' ? `<button class="btn quiet" data-a="map-retry">${t('Попробовать ещё раз', 'Try again')}</button>` : ''}` : sel ? route() : S.kind === 'x' ? openedScreen() : browse();
    return `<main class="screen map-screen">${body}</main>`;
  }

  /* ---------- loading ---------- */
  const J = f => fetch('map/' + f).then(r => { if (!r.ok) throw new Error(f); return r.json(); });
  const tag = (el, at) => new Promise((ok, no) => { const e = Object.assign(document.createElement(el), at); e.onload = ok; e.onerror = () => { e.remove(); no(new Error('offline')); }; el === 'link' ? document.head.prepend(e) : document.head.appendChild(e); }); // the library's styles go before ours
  // The routes come from the database; a copy stays on the device for a day without a network. A set that needs new stations
  // goes under the other name (routes, routes2), so that an app not yet updated keeps the set its timetable knows.
  async function routes() {
    const key = `${cloud.user?.id}:map-routes`, old = await store('readonly', s => s.get(key)), q = c => cloud.client.from('training_map').select(c).eq('name', 'routes2').abortSignal(AbortSignal.timeout(old ? 5000 : 30000)).single();
    try {
      if (old) { const {data} = await q('updated_at'); if (!data || data.updated_at === old.at) return old.list; }
      const {data, error} = await q('data,updated_at'); if (error || !data?.data?.length) throw error || new Error('no routes');
      await store('readwrite', s => s.put({at: data.updated_at, list: data.data}, key)); return data.data;
    } catch (e) { if (old) return old.list; throw e; }
  }
  async function load() {
    stage = 'load';
    try {
      const [a, w, tt, pp] = await Promise.all([routes(), J('world.json'), J('trains.json'), J('places.json'), window.L?.map ? 0 : tag('script', {src: 'map/leaflet.js?v=93'}), tag('link', {rel: 'stylesheet', href: 'map/leaflet.css?v=93'})]);
      W = w; T = tt; places = pp; for (const c of W.com) c.ll = c.p.map(s => dec(s, 2));
      R = a.map(r => { r.ll = dec(r.line, 2); r.ev = dec(r.el, 1); let d = 0; r.dd = r.ll.map((c, i) => { if (i) d += dist(r.ll[i - 1], c); return d; }); const f = r.km / d; r.dd = r.dd.map(x => x * f); return r; });
      const w0 = weekend().w; if (w0 === 6 || w0 === 0) S.day = w0 ? 'sat' : 'sun'; else if (S.day !== 'sun') S.day = 'sat';
      V = build(); stage = 'ready'; rebuild();
    } catch (e) { console.warn('map', e); stage = 'error'; }
    if (A.view.v === 'map') A.render();
    if (stage === 'ready') { V.fit(); loadRides(); loadTrains(); }
  }
  // render() writes the screen anew each time; the map itself is one element that moves into its place.
  function mount() {
    if (stage === 'new') return load();
    const s = $('#mapSlot'); if (stage !== 'ready' || !s) return;
    s.appendChild(V.node); V.map.invalidateSize({animate: false}); V.paint(); if (sel) prof();
    if (S.kind === 'x') count();
  }

  /* ---------- the map ---------- */
  let V = null;
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  function parts(v, P, f) { let i = 1; while (i < P.length) { let j = i; while (j + 1 < P.length && v[j + 1] === v[i]) j++; f(P.slice(i - 1, j + 1), v[i]); i = j + 1; } }
  const tones = r => { const v = []; let i = 0, u = r.u0; for (const n of r.ur) { for (let k = 0; k < n; k++) v[i++] = u || r.k === 'r' ? 1 : 0; u = 1 - u; } return r.ll.map((_, i) => r.on[i] ? 2 : v[i]); }; // 2 ridden, 1 new, 0 paved
  function build() {
    const L = window.L, node = document.createElement('div'); node.className = 'map-node'; node.style.cssText = 'position:absolute;inset:0'; ($('#mapSlot') || document.body).appendChild(node);
    const map = L.map(node, {zoomControl: false, fadeAnimation: false, minZoom: 7.5, maxZoom: 15, zoomSnap: .5, maxBounds: [[40.5, -.1], [42.8, 3.6]]}).setView([41.6, 2.05], 8.5);
    L.control.zoom({position: 'topright', zoomInTitle: t('Ближе', 'Zoom in'), zoomOutTitle: t('Дальше', 'Zoom out')}).addTo(map); map.attributionControl.setPrefix('').addAttribution('© OpenStreetMap, OpenMapTiles, OpenFreeMap, BRouter, Mapzen');
    const BL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', BB = [[40.6, .2], [42.55, 3.335]];
    // The pictures are 1024 px for 512 on the page. Where a screen has three dots to a pixel, the next level is shown at half the size.
    const up = devicePixelRatio > 2 ? 1 : 0, size = {tileSize: 512 >> up, maxZoom: 15, bounds: BB};
    const Tl = L.TileLayer.extend({getTileUrl(c) { return !this.options.have || this.options.have.has(`${c.x}_${c.y}`) ? `map/tiles/${c.z + up}_${c.x}_${c.y}.webp` : BL; }});
    new Tl('', {...size, minZoom: 7, minNativeZoom: 8 - up, maxNativeZoom: 11 - up}).addTo(map); for (const z of [12, 13]) new Tl('', {...size, minZoom: z - up, maxNativeZoom: z - up, have: new Set(W['z' + z])}).addTo(map); // closer pictures, only around the routes
    [['fog', 405], ['net', 407], ['case', 408], ['heat', 410], ['com', 415], ['rt', 420], ['sel', 430], ['town', 440]].forEach(([n, z]) => { const p = map.createPane(n); p.style.zIndex = z; if (['fog', 'net', 'case', 'heat'].includes(n)) p.style.pointerEvents = 'none'; });
    // Leaflet draws lines at 2 dots to a pixel at most; this is its own _update with the screen's real number.
    const Fine = L.Canvas.extend({_update() {
      if (this._map._animatingZoom && this._bounds) return; L.Renderer.prototype._update.call(this);
      const b = this._bounds, c = this._container, s = b.getSize(), m = Math.min(3, Math.max(1, devicePixelRatio || 1)); L.DomUtil.setPosition(c, b.min);
      c.width = m * s.x; c.height = m * s.y; c.style.width = s.x + 'px'; c.style.height = s.y + 'px'; this._ctx.scale(m, m); this._ctx.translate(-b.min.x, -b.min.y); this.fire('update');
    }}), Cv = n => new Fine({pane: n, padding: .3, tolerance: n === 'rt' ? 10 : 0}), kr = Cv('case'), hr = Cv('heat'), rr = Cv('rt'), sr = Cv('sel'), cmr = L.svg({pane: 'com'}), lay = () => L.layerGroup().addTo(map), heatG = lay(), rtG = lay(), selG = lay(), pillG = lay(), townG = lay(), comG = lay();
    const cx = document.createElement('canvas').getContext('2d'), FONT = '"Golos",sans-serif';
    // Squares painted by hand; coordinates are mercator × 256 × 2^zoom. `res` below 1: a coarse picture stretched, which is what fog needs.
    const Sq = L.GridLayer.extend({createTile(c, done) {
      const s = this.getTileSize().x, q = this.options.res || Math.min(2, devicePixelRatio || 1), e = L.DomUtil.create('canvas', 'leaflet-tile'); e.width = e.height = s * q; const g = e.getContext('2d'); g.scale(q, q); g.lineJoin = g.lineCap = 'round';
      const k = 256 * 2 ** c.z, ox = c.x * s, oy = c.y * s, see = (b, p) => b[2] * k - ox > -p && b[0] * k - ox < s + p && b[3] * k - oy > -p && b[1] * k - oy < s + p;
      const line = (m, st = 0) => { let X, Y; for (let i = 0; i < m.length; i += 2) { const x = m[i] * k - ox, y = m[i + 1] * k - oy; if (!i) g.moveTo(X = x, Y = y); else if (i === m.length - 2 || Math.abs(x - X) + Math.abs(y - Y) >= st) g.lineTo(X = x, Y = y); } };
      this.options.paint({g, s, see, line, c, e, done}); return e;
    }});
    const mpx = z => 156543 * Math.cos(41.6 * Math.PI / 180) / 2 ** z;
    const fog = new Sq({pane: 'fog', res: .25, tileSize: 512, minZoom: 7, maxZoom: 15, bounds: [[40.4, -.3], [43, 3.8]], paint({g, s, see, line, c, e, done}) {
      g.fillStyle = css('--map-veil') || '#8d9490'; g.fillRect(0, 0, s, s); const w = Math.max(9, 1100 / mpx(c.z)), P = w * 2, near = rides.filter(r => see(r.b, P)); g.globalCompositeOperation = 'destination-out';
      for (const f of [2, 1.85, 1.7, 1.55, 1.4, 1.25, 1.1, .95]) { g.lineWidth = w * f; g.strokeStyle = `rgba(0,0,0,${f < 1 ? 1 : .26})`; g.beginPath(); for (const r of near) line(r.m, w / 4); g.stroke(); }
      if (sel) { sel.m ??= merc(sel.ll); sel.mb ??= box(sel.m); if (see(sel.mb, P)) { g.strokeStyle = 'rgba(0,0,0,.16)'; for (let f = 1.7; f > .8; f -= .15) { g.lineWidth = w * f; g.beginPath(); line(sel.m, w / 4); g.stroke(); } } }
      setTimeout(() => done(null, e), 0);
    }});
    new Sq({pane: 'net', tileSize: 512, minZoom: 10.5, maxZoom: 15, paint({g, see, line, c, e, done}) {
      const u = 512 / (256 * 2 ** c.z) * 1024, a = c.x * u, b = c.y * u, ks = []; for (let x = Math.floor(a - .25); x <= Math.floor(a + u + .25); x++) for (let y = Math.floor(b - .25); y <= Math.floor(b + u + .25); y++) if (W.net.includes(`${x}_${y}`)) ks.push(`${x}_${y}`);
      Promise.all(ks.map(net)).then(all => { g.lineWidth = c.z > 12 ? 2 : c.z > 11 ? 1.5 : 1; g.strokeStyle = css('--map-track'); g.globalAlpha = c.z > 11 ? .7 : .5; g.beginPath(); for (const one of all) for (const l of one) if (see(l.b, 4)) line(l.m); g.stroke(); done(null, e); }).catch(() => done(null, e));
    }}).addTo(map);
    const still = () => window.matchMedia?.('(prefers-reduced-motion:reduce)').matches, bounds = r => L.latLngBounds(r.ll);
    function fit(r = sel) {
      if (com) return map.fitBounds(L.latLngBounds(com.ll.flat()), {padding: [16, 16]}); if (!r && S.kind === 'x') return map.fitBounds([[40.85, .5], [42.45, 3.2]]);
      let a = r ? [r] : shown(); if (!r && a.length > 8) { const q = a.filter(x => med(x) <= (innerWidth < 760 ? 60 : 100)); if (q.length) a = q; }
      if (a.length) map.fitBounds(a.map(bounds).reduce((x, y) => x.extend(y)), {paddingTopLeft: [34, 62], paddingBottomRight: [34, 30], animate: !still()});
    }
    function paintRides() { heatG.clearLayers(); const c = css('--map-done'); for (const r of rides) { L.polyline(r.P, {renderer: hr, pane: 'heat', color: c, weight: 2.5, opacity: .95, interactive: false}).addTo(heatG); } }
    const labels = () => pillG.getLayers().map(m => m.getElement()?.firstChild).filter(Boolean);
    function thin() { const k = [node.querySelector('.leaflet-control-zoom'), $('.map-fog')].filter(Boolean).map(e => e.getBoundingClientRect()); for (const m of pillG.getLayers().sort((a, b) => b.options.zIndexOffset - a.options.zIndexOffset)) { const e = m.getElement()?.firstChild; if (!e) continue; e.style.display = ''; const b = e.getBoundingClientRect(); if (!sel && k.some(q => b.left < q.right + 3 && b.right + 3 > q.left && b.top < q.bottom + 2 && b.bottom + 2 > q.top)) e.style.display = 'none'; else k.push(b); } }
    function towns() {
      townG.clearLayers(); const z = map.getZoom(); if (S.kind === 'x' && !sel && z < 10.5) return; const min = z < 9 ? 60000 : z < 10 ? 25000 : z < 11 ? 7000 : z < 12 ? 1500 : 150, b = map.getBounds(), bx = []; let n = 0;
      for (const m of pillG.getLayers()) { const e = m.getElement()?.firstChild; if (!e || e.style.display === 'none') continue; const q = map.latLngToContainerPoint(m.getLatLng()), w = e.offsetWidth; bx.push([q.x - w / 2, q.y - 38, q.x + w / 2, q.y]); }
      for (const [name, la, lo, p] of places) { if (p < min || n > 45) break; if (!b.contains([la, lo])) continue; const B = p >= 60000; cx.font = `500 ${B ? 15 : 13}px ${FONT}`; const w = cx.measureText(name).width / 2 + 5, q = map.latLngToContainerPoint([la, lo]), k = [q.x - w, q.y - 10, q.x + w, q.y + 10]; if (bx.some(c => k[0] < c[2] && k[2] > c[0] && k[1] < c[3] && k[3] > c[1])) continue; bx.push(k); n++; L.marker([la, lo], {pane: 'town', interactive: false, keyboard: false, icon: L.divIcon({className: '', iconSize: [0, 0], html: `<div class="map-town${B ? ' b' : ''}">${esc(name)}</div>`})}).addTo(townG); }
    }
    function world() {
      comG.clearLayers(); if (S.kind !== 'x' || sel) return; const z = map.getZoom(), ink = css('--ink'), bx = [];
      for (const c of [...W.com].sort((a, b) => kmOf(b) - kmOf(a) || b.km - a.km)) {
        const a = com === c; L.polygon(c.ll, {renderer: cmr, pane: 'com', color: ink, weight: a ? 2 : .75, opacity: a ? 1 : .35, fillColor: css('--map-done'), fillOpacity: a ? .08 : .001}).on('click', e => { L.DomEvent.stop(e); pickCom(c); }).addTo(comG);
        if (z >= 10.5) continue; const p = L.latLngBounds(c.ll.reduce((x, y) => y.length > x.length ? y : x)).getCenter(), k = kmOf(c); cx.font = `500 13px ${FONT}`; const q = map.latLngToLayerPoint(p), w = cx.measureText(c.n).width / 2 + 4, h = k >= 1 ? 17 : 9, r = [q.x - w, q.y - h, q.x + w, q.y + h]; if (bx.some(v => r[0] < v[2] && r[2] > v[0] && r[1] < v[3] && r[3] > v[1])) continue; bx.push(r);
        L.marker(p, {pane: 'town', interactive: false, keyboard: false, icon: L.divIcon({className: '', iconSize: [0, 0], html: `<div class="map-town">${esc(c.n)}${k >= 1 ? `<b>${num(k)} ${KM()}</b>` : ''}</div>`})}).addTo(comG);
      }
      for (const s of W.st) L.circleMarker([s.la, s.lo], {renderer: sr, pane: 'sel', radius: z < 8.5 ? 2.5 : z < 9.5 ? 3.5 : 6, color: s.on ? css('--bg') : ink, weight: 1.25, fillColor: s.on ? css('--map-done') : css('--bg'), fillOpacity: 1}).bindTooltip(`${esc(s.n)}, ${dur(s.t)}`).on('click', e => { L.DomEvent.stop(e); stop(s); }).addTo(comG);
    }
    function stop(s) {
      const rs = R.filter(r => dist(r.ll[0], [s.la, s.lo]) < 1).slice(0, 5), e = document.createElement('div'); e.className = 'map-pop';
      e.innerHTML = `<b>${esc(s.n)}</b><span>${dur(s.t)} ${t('из Барселоны', 'from Barcelona')}${s.l ? ` · ${esc(s.l)}` : ''}</span><span>${t(`Грунта в 10 км: ${num(s.km)} км`, `Gravel within 10 km: ${num(s.km)} km`)}</span><span>${s.on ? t('Здесь уже были', 'You’ve been here') : t('Здесь ещё не были', 'Not been here yet')}</span>${rs.map(r => `<button data-id="${r.id}">${esc(r.t)} ›</button>`).join('')}`;
      for (const b of e.querySelectorAll('button')) b.onclick = () => { map.closePopup(); openRoute(R.find(r => r.id === b.dataset.id)); }; L.popup({maxWidth: 260, closeButton: false}).setLatLng([s.la, s.lo]).setContent(e).openOn(map);
    }
    function paint() {
      rtG.clearLayers(); pillG.clearLayers(); selG.clearLayers(); node.classList.toggle('one', !!sel); S.fog ? fog.addTo(map) : fog.remove(); const ink = css('--ink'), bg = css('--bg'), bike = css('--map-done'), fresh = css('--map-new'), road = css('--map-road');
      if (S.kind !== 'x' || sel) {
        const list = shown();
        for (const r of list) { if (r === sel) continue; const o = {renderer: rr, pane: 'rt', opacity: sel ? .25 : 1};
          if (!sel) L.polyline(r.ll, {renderer: kr, pane: 'case', interactive: false, color: bg, weight: 6, opacity: .9}).addTo(rtG);
          parts(r.on, r.ll, (a, v) => L.polyline(a, {...o, interactive: false, color: v ? bike : fresh, weight: 2.75}).addTo(rtG));
          L.polyline(r.ll, {...o, opacity: 0, weight: 12}).on('click', e => { L.DomEvent.stop(e); openRoute(r); }).bindTooltip(esc(r.t), {sticky: true}).addTo(rtG); }
        const by = {}; for (const r of sel ? [sel] : list) if (r.s) (by[r.s] ??= []).push(r);
        for (const [n, a] of Object.entries(by)) L.marker(a[0].ll[0], {icon: L.divIcon({className: '', iconSize: [0, 0], html: `<div class="map-pill${station === n ? ' on' : ''}">${esc(n)} <span>${dur(med(a[0]))}</span></div>`}), keyboard: true, title: t(`Маршруты от ${n}`, `Routes from ${n}`), zIndexOffset: -Math.round(med(a[0]))}).on('click', () => { if (sel) return; station = station === n ? null : n; A.render(); fit(); }).addTo(pillG);
      }
      if (sel) {
        const r = sel;
        L.polyline(r.ll, {renderer: kr, pane: 'case', color: bg, weight: 9, interactive: false}).addTo(selG); parts(tones(r), r.ll, (a, c) => L.polyline(a, {renderer: sr, pane: 'sel', color: c === 2 ? bike : c ? fresh : road, weight: 4, interactive: false}).addTo(selG));
        const end = (c, f) => L.circleMarker(c, {renderer: sr, pane: 'sel', radius: 6, color: ink, weight: 2.5, fillColor: f, fillOpacity: 1, interactive: false}).addTo(selG); end(r.ll[0], bg); end(r.ll.at(-1), ink);
      }
      world(); thin(); towns(); const k = $('#mapKey'); if (k) k.innerHTML = legend();
    }
    let zx = 0, dot = null; map.on('zoomend moveend', () => { const z = map.getZoom(); if (zx !== z) { zx = z; world(); const k = $('#mapKey'); if (k) k.innerHTML = legend(); } thin(); towns(); });
    map.on('click', () => { if (station && !sel) { station = null; A.render(); } });
    const again = () => { if (A.view.v !== 'map') return; fog.redraw(); paintRides(); paint(); }; window.matchMedia?.('(prefers-color-scheme:dark)').addEventListener?.('change', () => setTimeout(again, 50));
    window.addEventListener('resize', () => { if (A.view.v === 'map') { map.invalidateSize(); if (sel) prof(); } }); document.fonts?.ready.then(() => { if (A.view.v === 'map') { thin(); towns(); } });
    return {map, node, fog, fit, paint, rides: paintRides, dot(c) { dot?.remove(); dot = c ? L.circleMarker(c, {renderer: sr, pane: 'sel', radius: 6, color: css('--bg'), weight: 3, fillColor: css('--ink'), fillOpacity: 1, interactive: false}).addTo(map) : null; }};
  }
  function prof() {
    const r = sel, v = $('#mapProf'); if (!r || !v) return; const w = v.clientWidth || 340, h = 120, lo = Math.min(...r.ev), hi = Math.max(...r.ev, lo + 150), x = d => d / r.dd.at(-1) * w, y = e => h - 2 - (e - lo) / (hi - lo) * (h - 8); let o = '', i = 0, u = r.u0;
    for (const n of r.ur) { const a = Math.max(0, i - 1), b = i + n - 1; if (b > a) { let p = `M${x(r.dd[a]).toFixed(1)} ${h}`; for (let k = a; k <= b; k++) p += `L${x(r.dd[k]).toFixed(1)} ${y(r.ev[k]).toFixed(1)}`; o += `<path d="${p}L${x(r.dd[b]).toFixed(1)} ${h}Z" class="${u || r.k === 'r' ? 'g' : 'a'}"/>`; } i += n; u = 1 - u; }
    v.innerHTML = o + `<line y2="${h}" visibility="hidden"/>`; const c = v.querySelector('line'), at = $('#mapAt'), was = at.textContent;
    v.onpointermove = e => { const d = Math.max(0, Math.min(1, e.offsetX / w)) * r.dd.at(-1); let k = r.dd.findIndex(q => q >= d); if (k < 0) k = r.dd.length - 1; c.setAttribute('x1', x(d)); c.setAttribute('x2', x(d)); c.setAttribute('visibility', 'visible'); at.textContent = `${d.toFixed(0)} ${KM()} · ${r.ev[k]} ${t('м', 'm')}`; V.dot(r.ll[k]); };
    v.onpointerleave = () => { c.setAttribute('visibility', 'hidden'); at.textContent = was; V.dot(null); };
  }

  /* ---------- a trip by the clock: what kind, how long, by train or from the door; then the routes, a screen each ---------- */
  const DAY = 960, Q = {kind: 'g', min: 180, way: 'home', len: 'any', dep: 540, ...read('train.trip', {})};
  const LEN = {any: [0, 1e4], s: [0, 40], m: [40, 70], l: [70, 1e4]}, fits = r => { const [a, b] = LEN[Q.len] || LEN.any; return r.km >= a && r.km < b; };
  const BCN = {'Arc de Triomf': [41.3919, 2.1806], 'Pg. de Gràcia': [41.3921, 2.1653], 'Pl. Catalunya': [41.3856, 2.1687], 'Pl. Espanya': [41.3747, 2.1485]}; // the rest are in world.json
  const spot = n => { const s = W.st.find(x => x.n === n); return s ? [s.la, s.lo] : BCN[n]; };
  let tripEl = null;
  // Where the last rides set out from and end, if it is one place in or near the city. Worked out here each time; never stored or sent.
  function findBase(list = rides) {
    const P = list.slice(-40).flatMap(r => [r.P[0], r.P.at(-1)]).filter(p => dist(p, [41.39, 2.16]) < 15); let top = [];
    for (const p of P) { const near = P.filter(q => dist(p, q) < .3); if (near.length > top.length) top = near; }
    return top.length < 6 ? null : [0, 1].map(i => top.reduce((a, p) => a + p[i], 0) / top.length);
  }
  const way = p => base && p ? Math.max(3, Math.round(dist(base, p) * 1.35 * 4)) : 10; // minutes through the streets at 15 km/h
  function trek(r, at = trip.dep) { // a route from door to door; null when no train fits
    const a = r.po != null ? way(spot(r.o)) + 5 : way(r.ll[0]), p = plan(r, at + a); if (!p || p.home == null) return null;
    p.go = at + a; p.out = p.dep ? p.dep[0] - a : at; p.door = p.home + way(r.pb != null ? spot(r.d) : r.ll.at(-1)); p.min = p.door - p.out; return p;
  }
  // Those that fill the time without going over come first. When there are fewer than three, the nearest others are added.
  function sift(a, min, all) { // all: the length is asked for, so a short day is fine too
    const lo = all ? 0 : Math.min(min * .55, 240), hi = min >= DAY ? DAY : min + 10, sc = x => x.m / hi + .6 * x.fresh + (x.want ? .3 : 0) - (x.dark ? .6 : 0) - .5 * (x.shake || 0) + .5 * (x.dirt || 0);
    const fit = a.filter(x => x.m >= lo && x.m <= hi).sort((x, y) => sc(y) - sc(x)), long = a.filter(x => x.m > hi).sort((x, y) => x.m - y.m), short = a.filter(x => x.m < lo).sort((x, y) => y.m - x.m);
    if (fit.length > 2) return {fit, more: []}; const more = [...long.filter(x => x.m <= min * 1.4), ...short].slice(0, 5 - fit.length);
    for (const x of long) if (fit.length + more.length < 3 && !more.includes(x)) more.push(x); return {fit, more};
  }
  // Where a route goes: the comarca of its station, or for a loop from the city the side its farthest point is on (one of eight).
  function side(r) {
    if (r.side) return r.side; if (r.s) return r.side = 'c' + r.com[0]; let d = 0, f = r.ll[0]; for (const p of r.ll) { const q = dist(p, r.ll[0]); if (q > d) { d = q; f = p; } }
    return r.side = 'd' + Math.round(Math.atan2((f[1] - r.ll[0][1]) * .75, f[0] - r.ll[0][0]) / Math.PI * 4);
  }
  // Different places first: every next route to a side or from a station already in the list waits a little longer.
  function mix(fit) {
    const left = fit.map((x, i) => ({x, v: -i / fit.length * 1.2, a: side(x.r), b: 's' + x.r.s})), n = {}, out = [];
    while (left.length) { let k = 0, top = -1e9; left.forEach((q, i) => { const v = q.v - .35 * (n[q.a] || 0) - (q.x.r.s ? .25 * (n[q.b] || 0) : 0); if (v > top) { top = v; k = i; } }); const [q] = left.splice(k, 1); n[q.a] = (n[q.a] || 0) + 1; n[q.b] = (n[q.b] || 0) + 1; out.push(q.x); }
    return out;
  }
  const suits = () => { const home = r => r.po == null && r.pb == null; return R.filter(r => (Q.kind === 'a' || r.k === Q.kind) && fits(r) && (Q.way === 'any' || (Q.way === 'home') === home(r))); };
  function found() {
    const sun = sunset(D().d), o = sift(suits().map(r => { const p = trek(r); return p && {r, p, m: p.min, fresh: r.neu / r.km, want: want(r), dark: p.fin > sun, shake: shake(r), dirt: r.k === 'g' ? r.un / 100 : 0}; }).filter(Boolean), Q.min, Q.len !== 'any');
    return {fit: mix(o.fit), more: o.more};
  }
  const tripDays = () => { const w = weekend(), seen = new Set(), late = new Date().getHours() > 18; return [['d0', t('Сегодня', 'Today')], ['d1', t('Завтра', 'Tomorrow')], ['sat', `${t('Сб', 'Sat')} ${w.sat.d.getDate()}`], ['sun', `${t('Вс', 'Sun')} ${w.sun.d.getDate()}`]].filter(([k]) => { const i = w[k].iso, was = seen.has(i); seen.add(i); return !was && !(late && k === 'd0'); }); };
  const earliest = () => { const n = new Date(); return trip.day === 'd0' ? Math.ceil((n.getHours() * 60 + n.getMinutes() + 10) / 15) * 15 : 360; };
  const hrs = m => m >= DAY ? t('весь день', 'all day') : `${m / 60} ${t('ч', 'h')}`, ways = () => [['home', t('Из дома', 'From home')], ['train', t('На поезде', 'By train')], ['any', t('Неважно', 'Either')]];
  const cross = () => `<button class="nav-btn icon-btn" data-a="map-trip-x" aria-label="${t('Закрыть', 'Close')}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  function askHTML() {
    const lab = (n, x) => `<div class="trip-q"><h2>${n}</h2>${x}</div>`, at = Math.max(Q.dep, earliest());
    return `<div class="trip-top"><h1>${t('Подобрать маршрут', 'Find a ride')}</h1>${cross()}</div><div class="trip-body">
      ${lab(t('Когда', 'When'), seg('map-trip-day', tripDays(), trip.day, t('Когда', 'When')))}
      ${lab(t('Маршрут', 'Route'), seg('map-trip-kind', [['g', t('Гравий', 'Gravel')], ['r', t('Шоссе', 'Road')], ['a', t('Любой', 'Either')]], Q.kind, t('Маршрут', 'Route')))}
      ${lab(t('Сколько есть времени', 'Time you have'), `<div class="trip-min" role="group" aria-label="${t('Сколько есть времени', 'Time you have')}">${[120, 180, 240, 300, 360, 480, 600, DAY].map(m => `<button class="chip" data-a="map-trip-min" data-v="${m}" aria-pressed="${Q.min === m}">${m < DAY ? hrs(m) : t('День', 'Day')}</button>`).join('')}</div>`)}
      ${lab(t('Длина, км', 'Length, km'), seg('map-trip-len', [['any', t('Любая', 'Any')], ['s', t('до 40', 'to 40')], ['m', '40–70'], ['l', '70+']], Q.len, t('Длина, км', 'Length, km')))}
      ${lab(t('Как едем', 'Getting there'), seg('map-trip-way', ways(), Q.way, t('Как едем', 'Getting there')))}
      <label class="trip-q trip-dep"><h2>${t('Выезд из дома в', 'Leaving home at')} <b class="num" id="tripDep">${hm(at)}</b></h2><input type="range" data-map="dep" min="${Math.min(1200, earliest())}" max="1200" step="15" value="${at}"></label></div>
      <div class="trip-foot"><p class="hint" id="tripHint" role="status"></p><button class="btn primary" id="tripShow" data-a="map-trip-show"></button></div>`;
  }
  function answer() { // how many routes there are for the answers so far
    trip.dep = Math.max(Q.dep, earliest()); const {fit, more} = found(), n = fit.length + more.length, over = more.filter(x => x.m > Q.min + 10), b = $('#tripShow'); if (!b) return;
    b.disabled = !n; b.textContent = n ? t(`Показать ${n} ${pl(n, 'маршрут', 'маршрута', 'маршрутов')}`, `Show ${n} ${n === 1 ? 'route' : 'routes'}`) : t('Маршрутов нет', 'No routes');
    $('#tripHint').textContent = !suits().length ? t('Таких маршрутов нет. Поменяй длину.', 'No such routes. Try another length.') : !n ? t('На это время поездов туда и обратно уже нет. Выезжай раньше.', 'No trains there and back at this time. Leave earlier.')
      : fit.length > 10 ? t('Сначала лучшие из разных мест.', 'The best of different places come first.')
      : !fit.length ? over.length ? t(`За это время не успеть. Самый короткий займёт ${dur(Math.min(...over.map(x => x.m)))}.`, `Not enough time. The shortest takes ${dur(Math.min(...over.map(x => x.m)))}.`) : t(`Все короче. Самый длинный займёт ${dur(Math.max(...more.map(x => x.m)))}.`, `All are shorter. The longest takes ${dur(Math.max(...more.map(x => x.m)))}.`)
      : over.length ? t(`${pl(fit.length, 'Уложится', 'Уложатся', 'Уложатся')} ${fit.length}, ещё ${over.length} дольше.`, `${fit.length} ${fit.length === 1 ? 'fits' : 'fit'}, ${over.length} more ${over.length === 1 ? 'takes' : 'take'} longer.`) : t('Время считаю от двери до двери.', 'Time is counted door to door.');
    return [...fit, ...more];
  }
  function cardHTML({r, p}, i) {
    const sun = sunset(D().d), over = Q.min < DAY && p.min > Q.min + 10 ? p.min - Q.min : 0, w = D().d.getDay(), rush = (a, x, y) => a && a[0] >= x && a[0] < y, warn = [];
    if (over) warn.push(t(`На ${dur(over)} дольше, чем есть`, `${dur(over)} over your time`)); if (p.fin > sun) warn.push(t(`Финиш в темноте, закат в ${hm(sun)}`, `Finish in the dark, sunset at ${hm(sun)}`));
    if (busBit() && (r.o === 'Fabra i Puig' || r.d === 'Fabra i Puig')) warn.push(t('Часть пути на автобусе R3', 'Part of the way on the R3 bus')); else if (w % 6 && (rush(p.dep, 420, 570) || rush(p.ret, 1020, 1170))) warn.push(t('Час пик: в полный поезд могут не пустить', 'Rush hour: a full train may refuse bikes'));
    const how = p.dep ? t(`Выезд в ${hm(p.out)}, поезд ${esc(p.dep[2] || '')} в ${hm(p.dep[0])} от ${esc(r.o)}.`, `Leave at ${hm(p.out)}, ${esc(p.dep[2] || '')} train at ${hm(p.dep[0])} from ${esc(r.o)}.`) : p.ret ? t(`Выезд в ${hm(p.out)}, обратно поезд ${esc(p.ret[2] || '')} в ${hm(p.ret[0])} от ${esc(r.b)}.`, `Leave at ${hm(p.out)}, ${esc(p.ret[2] || '')} train back at ${hm(p.ret[0])} from ${esc(r.b)}.`) : t(`Выезд в ${hm(p.out)}.`, `Leave at ${hm(p.out)}.`);
    return `<section class="trip-card" aria-label="${esc(r.t)}"><div class="trip-map"></div><div class="trip-info hero bike"><div class="hero-when"><span>${t(`${dur(p.min)} от двери до двери`, `${dur(p.min)} door to door`)}</span><span>${t('дома в', 'home at')} ${hm(p.door)}</span></div>
      <h2 class="hero-title sm-title">${esc(r.t)}</h2><div class="hero-meta">${[`${Math.round(r.km)} ${KM()}`, `+${r.up} ${t('м', 'm')}`, dirtMeta(r)].filter(Boolean).join(' · ')}</div>
      <p class="hero-why">${how}${rides.length ? ' ' + (r.neu >= 1 ? t(`Откроет ${num(r.neu)} км новых дорог.`, `Opens ${num(r.neu)} km of new roads.`) : t('Все дороги здесь уже открыты.', 'Every road here is already ridden.')) : ''}</p>${warn.map(x => `<p class="hero-why warn">${x}</p>`).join('')}
      <div class="hero-acts"><button class="btn primary" data-a="map-trip-pick" data-v="${i}">${t('Выбрать', 'Choose')}</button></div></div></section>`;
  }
  function deckHTML() {
    const go = (v, n, i) => `<button class="nav-btn icon-btn trip-arrow" data-a="map-trip-go" data-v="${v}" aria-label="${n}">${icon(i, 24)}</button>`;
    return `<div class="trip-top"><button class="nav-btn trip-back" data-a="map-trip-ask">${icon('left')}<span>${[tripDays().find(d => w1(d[0]))?.[1] || dmy(D().d), hrs(Q.min), ...(Q.len === 'any' ? [] : [{s: t('до 40 км', 'to 40 km'), m: `40–70 ${KM()}`, l: `70+ ${KM()}`}[Q.len]]), ways().find(x => x[0] === Q.way)[1].toLowerCase()].join(', ')}</span></button>${go(-1, t('Предыдущий', 'Previous'), 'left')}<span class="num muted" id="tripN" role="status"></span>${go(1, t('Следующий', 'Next'), 'right')}${cross()}</div>
      <div class="trip-bar" aria-hidden="true">${trip.list.slice(0, 12).map(() => '<i></i>').join('')}</div><div class="trip-deck" id="tripDeck" tabindex="0" aria-label="${t('Маршруты, листай вбок', 'Routes, swipe sideways')}">${trip.list.map(cardHTML).join('')}</div>`;
  }
  const w1 = k => weekend()[k].iso === D().iso;
  // A still picture of a route: the same tiles and colours as the live map, without the library, so that a swipe stays light.
  function still(e, r) {
    const w = e.clientWidth, h = e.clientHeight, key = `${w}x${h}`; if (!w || !h || e.dataset.k === key) return; e.dataset.k = key;
    r.m ??= merc(r.ll); r.mb ??= box(r.m); const [a, b, c, d] = r.mb, k = Math.min((w - 76) / (c - a), (h - 104) / (d - b), 256 * 2 ** 14), ox = (a + c) / 2 * k - w / 2, oy = (b + d) / 2 * k - h / 2 - 6;
    const lim = merc([[42.55, .2], [40.6, 3.335]]), have = {12: new Set(W.z12), 13: new Set(W.z13)}; // level LZ: 2^(LZ-1) tiles of 1024 dots across the world; 12 and 13 exist only around the routes
    const pics = z => { const s = k / 2 ** (z - 1), n = 2 ** (z - 1), E = (v, x, y) => Math.max(Math.floor(x * n), Math.min(Math.floor(y * n), Math.floor(v / s))); let o = '', all = true; for (let x = E(ox, lim[0], lim[2]); x <= E(ox + w, lim[0], lim[2]); x++) for (let y = E(oy, lim[1], lim[3]); y <= E(oy + h, lim[1], lim[3]); y++) { if (z > 11 && !have[z].has(`${x}_${y}`)) { all = false; continue; } const l = Math.round(x * s - ox), u = Math.round(y * s - oy); o += `<img src="map/tiles/${z}_${x}_${y}.webp" alt="" decoding="async" style="left:${l}px;top:${u}px;width:${Math.round((x + 1) * s - ox) - l}px;height:${Math.round((y + 1) * s - oy) - u}px">`; } return [o, all]; };
    let lv = Math.max(8, Math.min(13, Math.ceil(Math.log2(k * Math.min(3, devicePixelRatio || 1) / 1280)) + 1)), ground = ''; for (; ; lv--) { const [o, all] = pics(lv); ground = o + ground; if (all || lv < 12) break; }
    const path = (m, i0 = 0, i1 = m.length / 2 - 1) => { let X, Y, o = ''; for (let i = i0; i <= i1; i++) { const x = m[2 * i] * k - ox, y = m[2 * i + 1] * k - oy; if (i > i0 && i < i1 && Math.abs(x - X) + Math.abs(y - Y) < 1.5) continue; o += `${i > i0 ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; X = x; Y = y; } return o; };
    const seen = rides.filter(q => q.b[2] * k > ox && q.b[0] * k < ox + w && q.b[3] * k > oy && q.b[1] * k < oy + h), line = ['', '', '']; parts(tones(r), r.ll.map((_, i) => i), (ids, v) => { line[v] += path(r.m, ids[0], ids.at(-1)); });
    const at = (la, lo) => { const m = merc([[la, lo]]); return [m[0] * k - ox, m[1] * k - oy]; }, bx = [], hit = q => bx.some(c => q[0] < c[2] && q[2] > c[0] && q[1] < c[3] && q[3] > c[1]); let pins = '', names = '';
    const pin = (n, p) => { if (!n) return; const [x, y] = at(...p), u = n.length * 4 + 10, l = Math.max(u + 6, Math.min(w - u - 6, x)), q = [l - u, y - 40, l + u, y - 6]; if (hit(q)) return; bx.push(q); pins += `<div class="map-pill${l === x ? '' : ' off'}" style="left:${l.toFixed()}px;top:${y.toFixed()}px">${esc(n)}</div>`; };
    pin(r.s || from(r), r.ll[0]); if (r.b !== r.s) pin(r.b, r.ll.at(-1)); bx.push([0, h - 30, w, h]);
    const z = Math.log2(k / 256), min = z < 9 ? 60000 : z < 10 ? 25000 : z < 11 ? 7000 : z < 12 ? 1500 : 150; let n = 0;
    for (const [name, la, lo, pop] of places) { if (pop < min || n > 8) break; const [x, y] = at(la, lo), u = name.length * 3.9 + 6, q = [x - u, y - 11, x + u, y + 11]; if (q[0] < 0 || q[2] > w || q[1] < 0 || hit(q)) continue; bx.push(q); n++; names += `<div class="map-town${pop >= 60000 ? ' b' : ''}" style="left:${x.toFixed()}px;top:${y.toFixed()}px">${esc(name)}</div>`; }
    const ends = [[r.ll[0], 'a'], [r.ll.at(-1), 'b']].map(([p, c]) => { const [x, y] = at(...p); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6" class="${c}"/>`; }).join(''), key1 = (c, n) => `<span><i style="background:${c}"></i>${n}</span>`;
    e.innerHTML = `<div class="trip-pics">${ground}</div><svg width="${w}" height="${h}" aria-hidden="true"><path class="old" d="${seen.map(q => path(q.m)).join('')}"/><path class="case" d="${path(r.m)}"/><path class="road" d="${line[0]}"/><path class="new" d="${line[1]}"/><path class="done" d="${line[2]}"/>${ends}</svg>${names}${pins}
      <p class="trip-key">${rides.length ? key1('var(--map-done)', t('открыто', 'ridden')) : ''}${key1('var(--map-new)', r.k === 'g' ? t('грунт', 'gravel') : t('новое', 'new'))}${r.k === 'g' ? key1('var(--map-road)', t('асфальт', 'paved')) : ''}</p><small class="trip-src">© OpenStreetMap, OpenMapTiles</small>`;
  }
  function turned() { // the card in view: its number, the strip, and the pictures of it and its neighbours
    const n = trip.list.length, e = [...tripEl.querySelectorAll('.trip-map')]; $('#tripN').textContent = t(`${trip.i + 1} из ${n}`, `${trip.i + 1} of ${n}`);
    const bar = [...tripEl.querySelectorAll('.trip-bar i')], on = Math.floor(trip.i * bar.length / n); bar.forEach((x, i) => x.classList.toggle('on', i === on)); tripEl.querySelectorAll('.trip-arrow').forEach((x, i) => { x.disabled = i ? trip.i > n - 2 : !trip.i; });
    for (const i of [trip.i, trip.i + 1, trip.i - 1]) if (e[i]) still(e[i], trip.list[i].r);
    e.forEach((x, i) => { if (x.dataset.k && Math.abs(i - trip.i) > 4) { x.textContent = ''; delete x.dataset.k; } }); // a long list must not fill the phone's memory
  }
  function tripDraw() {
    if (trip.step === 'ask') { tripEl.innerHTML = askHTML(); answer(); return; }
    for (const x of trip.list) x.p = trek(x.r) || x.p; tripEl.innerHTML = deckHTML(); const d = $('#tripDeck'); d.scrollLeft = trip.i * d.clientWidth; turned();
    d.addEventListener('scroll', () => { const i = Math.round(d.scrollLeft / d.clientWidth); if (trip && i !== trip.i && trip.list[i]) { trip.i = i; turned(); } }, {passive: true});
  }
  function tripShow(step) {
    trip.step = step; if (!tripEl) { tripEl = document.createElement('div'); tripEl.className = 'trip'; tripEl.tabIndex = -1; tripEl.setAttribute('role', 'dialog'); tripEl.setAttribute('aria-modal', 'true'); tripEl.setAttribute('aria-label', t('Подобрать маршрут', 'Find a ride')); document.body.appendChild(tripEl); document.body.style.overflow = 'hidden'; }
    tripDraw(); ($('#tripDeck') || tripEl).focus({preventScroll: true});
  }
  function tripHide() { tripEl?.remove(); tripEl = null; document.body.style.overflow = ''; }
  function tripLeave() { tripHide(); Object.assign(S, trip.was); trip = null; }
  const turn = by => { const d = $('#tripDeck'), i = Math.max(0, Math.min(trip.list.length - 1, trip.i + by)); d.scrollTo({left: i * d.clientWidth, behavior: window.matchMedia?.('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'}); };
  function tripTap(a, v, b) {
    if (a === 'map-trip') { const k = new Date().getHours() < 13 ? 'd0' : 'd1'; trip = {was: {day: S.day, go: S.go, kind: S.kind}, day: k, i: 0, list: []}; S.day = k; tripShow('ask'); }
    else if (!trip) return;
    else if (a === 'map-trip-x') { tripLeave(); A.render(); V.fit(); }
    else if (a === 'map-trip-ask') tripShow('ask');
    else if (a === 'map-trip-show') { trip.list = answer(); trip.i = 0; if (trip.list.length) tripShow('deck'); }
    else if (a === 'map-trip-go') turn(+v);
    else if (a === 'map-trip-pick') { const x = trip.list[+v]; trip.i = +v; trip.step = 'route'; S.go = x.p.go; tripHide(); openRoute(x.r); }
    else { // an answer on the first screen
      const k = a.slice(9); if (k === 'day') trip.day = S.day = v; else { Q[k] = k === 'min' ? +v : v; save('train.trip', Q); } for (const x of b.parentNode.children) x.setAttribute('aria-pressed', x === b);
      if (k === 'day') { const e = tripEl.querySelector('[data-map=dep]'), at = Math.max(Q.dep, earliest()); e.min = Math.min(1200, earliest()); e.value = at; $('#tripDep').textContent = hm(at); } answer();
    }
  }
  document.addEventListener('keydown', e => { if (!tripEl) return; if (e.key === 'Escape') tripTap('map-trip-x'); else if (trip.step === 'deck' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); turn(e.key === 'ArrowRight' ? 1 : -1); } });
  window.addEventListener('resize', () => { if (!tripEl || trip.step !== 'deck') return; const d = $('#tripDeck'); d.scrollLeft = trip.i * d.clientWidth; turned(); });

  /* ---------- taps ---------- */
  function openRoute(r) { if (!r) return; if (!sel) listAt = window.scrollY; sel = r; S.kind = S.kind === 'x' ? 'x' : r.k; keep(); V.map.closePopup(); V.fog.redraw(); A.render(); window.scrollTo(0, 0); V.fit(r); loadTrains(false, r); }
  function back() { const was = sel; if (was) { sel = null; V.dot(null); V.fog.redraw(); } else com = null; A.render(); window.scrollTo(0, was ? listAt : 0); V.fit(); if (was && trip) tripShow('deck'); }
  function pickCom(c) { com = c; A.render(); window.scrollTo(0, 0); V.fit(); }
  function pick() {
    const a = shown(), n = a.filter(r => state(r) !== 'been'), sun = sunset(D().d), ok = (n.length ? n : a).filter(r => { const p = plan(r); return p?.home && p.fin <= sun && med(r) <= 150; }), q = ok.length ? ok : n.length ? n : a;
    if (q.length) openRoute(q[Math.floor(Math.random() * q.length)]);
  }
  function mark(r, ch) { const o = {...(marks()[r.id] || {}), ...ch}; for (const k in o) if (o[k] == null) delete o[k]; const m = {...marks()}; if (Object.keys(o).length) m[r.id] = o; else delete m[r.id]; A.state.map = {...(A.state.map || {}), marks: m}; A.persist(); A.render(); }
  async function gpx(r) {
    const x = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="train" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(r.t)}</name><trkseg>${r.ll.map((c, i) => `<trkpt lat="${c[0]}" lon="${c[1]}"><ele>${r.ev[i]}</ele></trkpt>`).join('')}</trkseg></trk></gpx>`, f = new File([x], `${r.id}.gpx`, {type: 'application/gpx+xml'});
    if (window.matchMedia?.('(pointer: coarse)').matches && navigator.canShare?.({files: [f]})) { try { await navigator.share({files: [f]}); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60e3);
  }
  function click(a, b) {
    if (!a?.startsWith('map-')) return false; const v = b.dataset.v;
    if (a === 'map-retry') { stage = 'new'; A.render(); return true; }
    if (stage !== 'ready') return true;
    if (a.startsWith('map-trip')) tripTap(a, v, b);
    else if (a === 'map-open') openRoute(R.find(r => r.id === b.dataset.id));
    else if (a === 'map-back') back();
    else if (a === 'map-kind') { S.kind = v; station = com = null; keep(); A.render(); V.fit(); }
    else if (a === 'map-day') { S.day = v; trainsNote = ''; keep(); A.render(); loadTrains(); }
    else if (a === 'map-st') { S.st = v; keep(); A.render(); }
    else if (a === 'map-clear') { if (!station || !shown().length) { S.st = 'all'; S.far = '999'; } station = null; keep(); A.render(); V.fit(); }
    else if (a === 'map-pick') pick();
    else if (a === 'map-fog') { S.fog = S.fog ? 0 : 1; keep(); A.render(); }
    else if (a === 'map-trains') loadTrains(true);
    else if (a === 'map-rides') { loadRides(true); A.render(); }
    else if (a === 'map-com') pickCom(W.com.find(c => String(c.i) === b.dataset.i));
    else if (a === 'map-want') mark(sel, {want: want(sel) ? null : true});
    else if (a === 'map-mark') mark(sel, {s: marks()[sel.id]?.s === v ? null : v});
    else if (a === 'map-gpx') gpx(sel).catch(() => toast(t('Файл не сохранился. Попробуй ещё раз.', 'The file didn’t save. Try again.')));
    return true;
  }
  document.addEventListener('input', e => { if (e.target.dataset?.map === 'dep') { Q.dep = +e.target.value; $('#tripDep').textContent = hm(Q.dep); save('train.trip', Q); return answer(); } if (e.target.dataset?.map !== 'go') return; S.go = +e.target.value; keep(); $('#mapGo').textContent = hm(S.go); $('#mapList').innerHTML = listHTML(); });
  document.addEventListener('change', e => { const k = e.target.dataset?.map; if (k !== 'far' && k !== 'sort') return; S[k] = e.target.value; keep(); $('#mapList').innerHTML = listHTML(); V?.paint(); });
  // Signing out: nothing of the person stays on the map (the tracks themselves are cleared with the year film's).
  function forget() { if (trip) tripLeave(); rides = []; days = []; opened = null; ridesNote = ''; try { localStorage.removeItem('train.map.open'); } catch {} if (stage === 'ready') rebuild(); }
  window.TrainMap = {on, screen, mount, click, forget, test: {dec, grid, mix, sunset, soil, shake, worth, viaText, get S() { return S; }, get R() { return R; }, get W() { return W; }, get T() { return T; }, get V() { return V; }, get sel() { return sel; }, get opened() { return opened; }, get rides() { return rides; }, get live() { return live; }, plan, rows, pk, state, loadRides, loadTrains, openRoute, rebuild, sift, trek, findBase, get trip() { return trip; }, get Q() { return Q; }, get base() { return base; }, set base(v) { base = v; }}};
  if (on() && A.view.v === 'map') A.render();
})();
