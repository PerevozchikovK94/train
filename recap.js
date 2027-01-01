// recap.js — «Год на карте»: the year film from the person's own Garmin tracks, made on their phone and saved as a video.
// For members with Garmin linked. Apart from the rest on purpose; to remove it: delete this file, film/, the <script> line
// in index.html, the names in sw.js ASSETS, the `.recap` block in style.css, and the TrainRecap?. hooks in app.js/food.js.
// Tracks come from the `train` function (action tracks, 6 at a time) and stay in this browser's IndexedDB, nowhere else.
(() => {
  if (!window.TrainApp) return;
  const TrainApp = window.TrainApp, {L, esc, cloud, toast} = TrainApp;
  const now = new Date(), YEAR = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear(); // in January, the year just finished
  const on = () => !!cloud.me?.member && !!cloud.me?.garmin?.linked;
  const fn = async (action, extra) => {
    const {data, error} = await cloud.client.functions.invoke('train', {body: {action, ...extra}});
    if (error) { let b = null; try { b = await error.context?.json?.(); } catch {} return {error: b?.error || 'unavailable'}; }
    return data;
  };

  /* ---------- tracks kept on the device ---------- */
  const open = () => new Promise((ok, no) => { const r = indexedDB.open('train-recap', 1); r.onupgradeneeded = () => r.result.createObjectStore('tracks'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  async function store(mode, f) { try { const d = await open(); return await new Promise((ok, no) => { const t = d.transaction('tracks', mode), q = f(t.objectStore('tracks')); t.oncomplete = () => { d.close(); ok(q?.result); }; t.onerror = t.onabort = () => { d.close(); no(t.error); }; }); } catch { return null; } }
  const forget = () => { close(); R.acts = null; if (window.indexedDB) store('readwrite', s => s.clear()); };

  // Outdoor rides, runs and hikes with a distance; virtual rides have coordinates too, of places that don't exist.
  const INDOOR = /virtual|indoor|treadmill|elliptical|stair/;
  const sportOf = a => /hik/.test(a.type || '') ? 'hike' : a.sport === 'bike' || a.sport === 'run' ? a.sport : null;
  const pick = list => list.map(a => ({...a, sport: sportOf(a)})).filter(a => a.sport && a.km >= 0.5 && !INDOOR.test(a.type || ''));

  /* ---------- state ---------- */
  const R = {acts: null, film: null, sports: null, stage: null, t: 0, playing: false, run: 0, file: null, cancel: false, missed: 0, view: 'film', style: 'quiet', way: 'quiet', jersey: null};
  try { const s = localStorage.getItem('train.recap.style'); if (s === 'bold') R.style = R.way = s; } catch {}
  let el = null, raf = 0;
  const $r = s => el?.querySelector(s);

  const WAIT = [3, 10, 30, 60]; // seconds between tries, longer while nothing comes
  const pause = s => new Promise(r => setTimeout(r, s * 1000));
  async function loadTracks(run) {
    // Garmin's sign-in can answer 504 for a minute or so, then work again: the list is asked for as patiently as the tracks.
    let d;
    for (let i = 0; ; i++) {
      d = await fn('activities', {from: `${YEAR}-01-01`, to: `${YEAR}-12-31`});
      if (run !== R.run) return null;
      if (!['garmin_unavailable', 'unavailable'].includes(d.error) || i >= WAIT.length) break;
      progress(L('Garmin не отвечает, пробую ещё раз', 'Garmin isn’t answering, trying again'), 0, 0);
      await pause(WAIT[i]); if (run !== R.run) return null;
    }
    if (d.error || d.linked === false) throw new Error(d.error || 'garmin_unavailable');
    const acts = pick(d.activities || []), uid = cloud.user.id, key = a => `${uid}:${a.id}`;
    const have = await store('readonly', s => { const o = {result: {}}; for (const a of acts) { const q = s.get(key(a)); q.onsuccess = () => { if (q.result) o.result[a.id] = q.result; }; } return o; }) || {};
    let todo = acts.filter(a => !have[a.id]).map(a => a.id), done = acts.length - todo.length;
    progress(L('Треки из Garmin', 'Tracks from Garmin'), done, acts.length);
    // The key is fine by now (the list above came with it), so any refusal here means "not now": leave Garmin alone for a
    // while and go on from what has loaded. An activity that fails by itself three times is left out of the film.
    const tries = {}; let idle = 0; R.missed = 0;
    while (todo.length && run === R.run) {
      const parts = [], again = [], before = done; let refused = false; for (let i = 0; i < todo.length; i += 6) parts.push(todo.slice(i, i + 6));
      await Promise.all([0, 1].map(async () => {
        while (parts.length && !refused && run === R.run) {
          const ids = parts.shift(), r = await fn('tracks', {ids}), got = r.tracks || [], ok = got.filter(t => !t.error), busy = !!r.error || got.some(t => t.error === 'busy');
          if (busy) refused = true;
          for (const t of ok) have[t.id] = t.none ? {none: true} : {line: t.line, ele: t.ele};
          if (ok.length) await store('readwrite', s => { for (const t of ok) s.put(have[t.id], `${uid}:${t.id}`); });
          for (const id of ids) if (!have[id]) { if (busy || (tries[id] = (tries[id] || 0) + 1) < 3) again.push(id); else R.missed++; }
          done += ok.length; if (run === R.run) progress(L('Треки из Garmin', 'Tracks from Garmin'), done, acts.length);
        }
      }));
      todo = [...again, ...parts.flat()]; if (!todo.length || run !== R.run) break;
      idle = done > before || !refused ? 0 : idle + 1; if (idle >= WAIT.length) throw new Error('garmin_unavailable');
      if (refused) progress(L('Garmin просит паузу, продолжу сам', 'Garmin asked for a pause, carrying on soon'), done, acts.length);
      await pause(WAIT[idle]);
    }
    return acts.filter(a => have[a.id]?.line).map(a => ({...a, ...have[a.id]}));
  }
  const script = (src, name) => new Promise((ok, no) => { if (window[name]) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('offline')); }; document.head.appendChild(s); });

  async function start() {
    const run = ++R.run; stop(); R.film = null; R.file = null; R.stage = 'load'; paint();
    try {
      await Promise.all([script('film/film.js?v=91', 'TrainFilm'), script('film/jersey.js?v=91', 'TrainJersey')]);
      const acts = R.acts || await loadTracks(run);
      if (run !== R.run) return; // closed halfway: only a complete list is kept, or the next film would be made of a part of the year
      R.acts = acts;
      const has = s => R.acts.some(a => a.sport === s);
      if (!R.sports) R.sports = has('bike') || has('run') ? ['bike', 'run'].filter(has) : ['hike'];
      const film = window.TrainFilm.make({year: YEAR, acts: R.acts, sports: R.sports, style: R.style});
      if (!film) { R.acts = null; R.stage = 'empty'; return paint(); }
      progress(L('Рисую карту', 'Drawing the map'), 0, 1);
      await film.prepare((a, b) => run === R.run && progress(L('Рисую карту', 'Drawing the map'), a, b));
      if (run !== R.run) return;
      R.film = film; R.at = Date.now(); R.stage = 'ready'; paint();
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; R.t = still ? film.dur : 0; still || R.view === 'jersey' ? show() : play();
    } catch (e) { if (run !== R.run) return; console.warn('recap', e); R.stage = 'error'; R.error = e.message; paint(); }
  }

  /* ---------- playing ---------- */
  const ctx = () => $r('canvas').getContext('2d', {alpha: false});
  function show() { if (!R.film || !el) return; if (R.view === 'jersey') return showJersey(); R.film.draw(ctx(), R.t); const s = $r('.recap-seek'); if (s) s.value = R.t / R.film.dur * 1000; }
  function play() { if (!R.film || R.view === 'jersey') return; if (R.t >= R.film.dur - 0.05) R.t = 0; R.playing = true; buttons(); let last = performance.now(); const step = n => { if (!R.playing || !el) return; R.t = Math.min(R.film.dur, R.t + Math.min(0.1, (n - last) / 1000)); last = n; show(); if (R.t >= R.film.dur) { R.playing = false; return buttons(); } R.film.warm(R.t); raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step); }
  function stop() { R.playing = false; if (raf) cancelAnimationFrame(raf); raf = 0; }

  // The same year as a cycling jersey: front and back, three colourways (film/jersey.js).
  async function showJersey() {
    try { R.jersey ||= await window.TrainJersey.load('film/'); if (el && R.film && R.view === 'jersey') window.TrainJersey.sheet(ctx(), R.jersey, R.film, YEAR, R.way); }
    catch (e) { console.warn('jersey', e); toast(L('Джерси не загрузилась. Проверь сеть и попробуй ещё раз.', 'The jersey didn’t load. Check the connection and try again.')); }
  }
  // Two styles of one film: only the drawing changes, so it goes on from the same second.
  function style(k) { if (!R.film || R.stage !== 'ready' || k === R.style || !window.TrainFilm.STYLES[k]) return; R.style = R.way = k; R.file = null; R.film.setStyle(k); try { localStorage.setItem('train.recap.style', k); } catch {} buttons(); if (!R.playing) show(); $r(`[data-a=recap-style][data-w=${k}]`)?.focus(); }
  function view(v) { if (!R.film || R.stage !== 'ready' || v === R.view) return; stop(); R.view = v; paint(); show(); if (v === 'film' && R.t < R.film.dur - 0.05) play(); }

  /* ---------- the video file ---------- */
  const SIZE = {width: 1080, height: 1920}, BITRATE = 5.5e6;
  async function codec() {
    if (!window.VideoEncoder) return null;
    for (const c of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) { const cfg = {codec: c, ...SIZE, bitrate: BITRATE, framerate: 30, avc: {format: 'avc'}}; try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch {} }
    return null;
  }
  async function encode(cfg, tick) { // frame by frame, as fast as the phone can
    const {Muxer, ArrayBufferTarget} = await import('./film/mp4-muxer.mjs'), film = R.film, n = Math.floor(film.dur * 30), c = $r('canvas'), g = ctx();
    const mux = new Muxer({target: new ArrayBufferTarget(), video: {codec: 'avc', ...SIZE, frameRate: 30}, fastStart: 'in-memory'}); let bad = null;
    const enc = new VideoEncoder({output: (k, m) => mux.addVideoChunk(k, m), error: e => { bad = e; }}); enc.configure(cfg);
    try {
      for (let i = 0; i < n; i++) {
        if (R.cancel) throw new Error('cancelled'); if (bad) throw bad;
        film.draw(g, i / 30); const f = new VideoFrame(c, {timestamp: Math.round(i * 1e6 / 30), duration: Math.round(1e6 / 30)}); enc.encode(f, {keyFrame: i % 60 === 0}); f.close();
        if (i % 6 === 0 || enc.encodeQueueSize > 6) { tick(i / n); do await new Promise(r => setTimeout(r, 0)); while (enc.encodeQueueSize > 6 && !bad); }
      }
      await enc.flush(); if (bad) throw bad; mux.finalize();
      return new File([mux.target.buffer], `my-${YEAR}-${R.style}.mp4`, {type: 'video/mp4'});
    } finally { if (enc.state !== 'closed') enc.close(); }
  }
  async function record(tick) { // older browsers: the canvas is filmed while it plays, in real time
    const c = $r('canvas'), g = ctx(), type = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported?.(t));
    if (!type || !c.captureStream) throw new Error('no_encoder');
    const rec = new MediaRecorder(c.captureStream(30), {mimeType: type, videoBitsPerSecond: BITRATE}), parts = []; rec.ondataavailable = e => e.data.size && parts.push(e.data);
    const ended = new Promise(r => { rec.onstop = r; }); rec.start(1000); const t0 = performance.now(); let t = 0;
    while (t < R.film.dur && !R.cancel) { t = (performance.now() - t0) / 1000; R.film.draw(g, t); tick(t / R.film.dur); await new Promise(r => requestAnimationFrame(r)); }
    rec.stop(); await ended; if (R.cancel) throw new Error('cancelled');
    const ext = type.startsWith('video/mp4') ? 'mp4' : 'webm'; return new File(parts, `my-${YEAR}-${R.style}.${ext}`, {type: type.split(';')[0]});
  }
  async function makeVideo() {
    if (!R.film || R.stage === 'making') return; stop(); R.cancel = false; R.stage = 'making'; buttons();
    let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    const tick = u => progress(L('Собираю видео', 'Making the video'), Math.round(u * 100), 100);
    try { tick(0); const cfg = await codec(); R.file = cfg ? await encode(cfg, tick) : await record(tick); if (R.film) R.t = R.film.dur; }
    catch (e) { if (e.message !== 'cancelled') { console.warn('recap video', e); toast(L('Видео не собралось. Попробуй ещё раз или сохрани постер.', 'The video didn’t come together. Try again, or save the poster.')); } }
    finally { try { await lock?.release(); } catch {} }
    if (!el || !R.film) return; R.stage = 'ready'; buttons(); show();
  }
  // A phone gets the share sheet («Сохранить видео» is there), a computer a download.
  async function give(file) {
    if (window.matchMedia?.('(pointer: coarse)').matches && navigator.canShare?.({files: [file]})) { try { await navigator.share({files: [file]}); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'), u = URL.createObjectURL(file); a.href = u; a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60e3);
  }
  const png = name => $r('canvas').toBlob(b => b && give(new File([b], name, {type: 'image/png'})), 'image/png');
  function poster() { if (!R.film) return; stop(); R.t = R.film.dur; show(); buttons(); png(`my-${YEAR}-${R.style}.png`); }

  /* ---------- the screen ---------- */
  const ICON = {x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>', pause: '<path d="M8 5v14"/><path d="M16 5v14"/>'};
  const ico = (n, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
  function progress(label, a, b) { const p = $r('.recap-prog'); if (!p) return; p.hidden = false; p.querySelector('span').textContent = b ? `${label} · ${b === 100 ? a + '%' : `${a} / ${b}`}` : label; p.querySelector('i').style.width = `${b ? a / b * 100 : 0}%`; }
  // two colours side by side, then the name
  const swatch = c => `<i style="background:linear-gradient(90deg,${c.map((d, i) => `${d} ${i * 100 / c.length}% ${(i + 1) * 100 / c.length}%`).join(',')})"></i>`;
  const ERR = {key_rejected: ['Garmin не принял ключ. Обнови его в настройках.', 'Garmin rejected the key. Renew it in Settings.'], offline: ['Нет сети.', 'No connection.']};
  function paint() {
    if (!el) return;
    const s = R.stage, hikes = R.acts?.some(a => a.sport === 'hike') && R.acts.some(a => a.sport !== 'hike'), NAMES = {bike: L('Вело', 'Rides'), run: L('Бег', 'Runs'), hike: L('Походы', 'Hikes')};
    el.innerHTML = `<div class="recap-top">${s === 'ready' ? `<div class="recap-view" role="group" aria-label="${L('Что показать', 'What to show')}">${[['film', L('Видео', 'Video')], ['jersey', L('Джерси', 'Jersey')]].map(([v, n]) => `<button data-a="recap-view" data-v="${v}" aria-pressed="${R.view === v}">${n}</button>`).join('')}</div>` : `<b>${L(`Твой ${YEAR}`, `Your ${YEAR}`)}</b>`}<button class="nav-btn icon-btn" data-a="recap-close" aria-label="${L('Закрыть', 'Close')}">${ico('x')}</button></div>
      <div class="recap-stage"><canvas width="1080" height="1920" ${s === 'ready' ? '' : 'hidden'} data-a="recap-play" aria-label="${R.view === 'jersey' ? L('Дизайн веломайки из твоих тренировок', 'Jersey design made from your training') : L('Фильм о тренировках за год', 'Film of the year’s training')}"></canvas>
        ${s === 'load' ? `<div class="recap-ph ${R.style}" aria-hidden="true"><b>${YEAR}</b></div>` : ''}${s === 'empty' ? `<p class="hint">${L(`За ${YEAR} нет поездок и пробежек с GPS.`, `No rides or runs with GPS in ${YEAR}.`)}</p>` : s === 'error' ? `<div class="stack"><p class="hint">${L(...(ERR[R.error] || ['Garmin не ответил. Уже загруженное сохранено.', 'Garmin didn’t answer. What has loaded is kept.']))}</p><button class="btn quiet" data-a="recap-retry">${L('Попробовать ещё раз', 'Try again')}</button></div>` : ''}</div>
      <div class="recap-prog" ${s === 'load' ? '' : 'hidden'} role="status"><span>${L('Загружаю год', 'Loading the year')}</span><div><i></i></div></div>
      <div class="recap-ctl" ${s === 'ready' ? '' : 'hidden'}></div>
      ${s === 'ready' && hikes ? `<div class="chips-row recap-sports">${['bike', 'run', 'hike'].filter(x => R.acts.some(a => a.sport === x)).map(x => `<button class="chip" data-a="recap-sport" data-s="${x}" aria-pressed="${R.sports.includes(x)}">${NAMES[x]}</button>`).join('')}</div>` : ''}
      ${s === 'ready' && R.view !== 'jersey' ? `<p class="hint recap-note">${L('Начало и конец тренировок и места, откуда ты часто стартуешь, на карте скрыты.', 'Starts, finishes and the places you often set out from are hidden on the map.')}${R.missed ? ' ' + L(`Не загрузилось: ${R.missed}.`, `Not loaded: ${R.missed}.`) : ''}</p>` : ''}`;
    buttons();
  }
  function buttons() {
    const c = $r('.recap-ctl'); if (!c) return; const making = R.stage === 'making'; $r('.recap-prog').hidden = R.stage !== 'load' && !making; c.hidden = !(R.stage === 'ready' || making); if (c.hidden) return; // before that film.js may not be here yet
    if (R.view === 'jersey' && !making) { const {WAYS: W, wayOf} = window.TrainJersey; c.innerHTML = `<div class="recap-ways" role="group" aria-label="${L('Расцветка', 'Colourway')}">${Object.entries(W).map(([k, w]) => `<button data-a="recap-way" data-w="${k}" aria-pressed="${R.way === k}">${swatch(wayOf(k).dots)}${w.name}</button>`).join('')}</div><button class="btn primary" data-a="recap-jersey">${L('Сохранить джерси', 'Save the jersey')}</button>`; return; }
    c.innerHTML = making ? `<button class="btn quiet" data-a="recap-cancel">${L('Отмена', 'Cancel')}</button>` : `<div class="recap-ways" role="group" aria-label="${L('Стиль', 'Style')}">${[['quiet', L('Спокойный', 'Quiet')], ['bold', L('Яркий', 'Bold')]].map(([k, n]) => `<button data-a="recap-style" data-w="${k}" aria-pressed="${R.style === k}">${swatch(window.TrainFilm.STYLES[k].looks.map(l => l.g))}${n}</button>`).join('')}</div>
      <div class="recap-bar"><button class="nav-btn icon-btn" data-a="recap-play" aria-label="${R.playing ? L('Пауза', 'Pause') : L('Смотреть', 'Play')}">${ico(R.playing ? 'pause' : 'play')}</button><input class="recap-seek" type="range" min="0" max="1000" value="${R.film ? R.t / R.film.dur * 1000 : 0}" aria-label="${L('Перемотка', 'Seek')}"></div>
      <div class="recap-save"><button class="btn primary" data-a="${R.file ? 'recap-give' : 'recap-video'}">${R.file ? L('Сохранить видео', 'Save the video') : L('Сделать видео', 'Make the video')}</button><button class="btn quiet" data-a="recap-poster">${L('Постер', 'Poster')}</button></div>`;
  }
  function openRecap() {
    if (el) return; el = document.createElement('div'); el.className = 'recap'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); document.body.appendChild(el); document.body.style.overflow = 'hidden';
    el.addEventListener('input', e => { if (e.target.classList.contains('recap-seek') && R.film) { if (R.playing) { stop(); R.t = e.target.value / 1000 * R.film.dur; buttons(); show(); $r('.recap-seek')?.focus(); } else { R.t = e.target.value / 1000 * R.film.dur; show(); } } });
    try { localStorage.setItem('train.recap.seen', YEAR); } catch {}
    if (R.film && Date.now() - R.at < 36e5) { R.stage = 'ready'; paint(); R.view === 'jersey' ? show() : play(); } else { R.acts = null; start(); }
  }
  function close() { if (!el) return; stop(); R.cancel = true; if (R.stage === 'load') R.run++; el.remove(); el = null; document.body.style.overflow = ''; }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && el) close(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible' && R.playing) { stop(); buttons(); } });

  const card = () => !on() ? '' : `<button class="card recap-card" data-a="recap-open"><svg viewBox="0 0 84 104" aria-hidden="true"><path fill="#636A5B" d="M0 0h84v104H0z"/><path fill="none" stroke="#F5F5EC" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M14 46c10-4 8-19 20-20s13 10 23 4 6-13 14-16"/><path fill="none" stroke="#F6BC94" stroke-width="2.6" stroke-linecap="round" d="M30 50c7-2 9-6 16-6"/><path fill="#D7D7CB" d="M0 78l9-3 8-13 7 7 6-4 11 13h9l10-20 8 9 5-3 11 15v25H0z"/></svg><span><b>${L(`Твой ${YEAR}`, `Your ${YEAR}`)}</b><span class="muted">${L('Видео со всеми поездками и пробежками и джерси с твоим рельефом.', 'A video of every ride and run, and a jersey with your own altitude on it.')}</span></span><span class="nudge-go">›</span></button>`;
  // On «Сегодня» from 20 December to the end of January, until the film has been opened once.
  const todayCard = () => { const d = new Date(), season = d.getMonth() === 0 || d.getMonth() === 11 && d.getDate() >= 20; let seen = null; try { seen = localStorage.getItem('train.recap.seen'); } catch {} return season && seen !== String(YEAR) ? card() : ''; };
  function click(a, b) {
    if (a === 'recap-open') { openRecap(); return true; }
    if (a === 'recap-close') { close(); return true; }
    if (a === 'recap-retry') { start(); return true; }
    if (a === 'recap-play') { if (R.stage === 'ready' && R.view === 'jersey') { const k = Object.keys(window.TrainJersey.WAYS); R.way = k[(k.indexOf(R.way) + 1) % k.length]; buttons(); show(); } else if (R.stage === 'ready') { if (R.playing) { stop(); buttons(); } else play(); } return true; }
    if (a === 'recap-video') { makeVideo(); return true; }
    if (a === 'recap-cancel') { R.cancel = true; return true; }
    if (a === 'recap-give') { if (R.file) give(R.file); return true; }
    if (a === 'recap-poster') { poster(); return true; }
    if (a === 'recap-view') { view(b.dataset.v); return true; }
    if (a === 'recap-style') { style(b.dataset.w); return true; }
    if (a === 'recap-way') { R.way = b.dataset.w; buttons(); show(); return true; }
    if (a === 'recap-jersey') { showJersey().then(() => png(`my-${YEAR}-jersey-${R.way}.png`)); return true; }
    if (a === 'recap-sport') { const s = b.dataset.s, n = R.sports.includes(s) ? R.sports.filter(x => x !== s) : [...R.sports, s]; if (n.length) { R.sports = n; start(); } return true; }
    return false;
  }
  window.TrainRecap = {card, todayCard, click, forget, pick, YEAR, state: R};
})();
