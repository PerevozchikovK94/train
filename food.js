// food.js — a personal add-on to «Неделя»: the day's КБЖУ plan from weight and training, meals by photo or text
// (estimated by the train-food function), fuel for today's session, supplements. For every member (since v51).
// Kept apart on purpose, so it can be removed cleanly:
//   1. delete this file and its <script> line in index.html (and 'food.js' in sw.js ASSETS);
//   2. drop table public.training_food (schema.sql, «Food add-on») and delete the train-food function;
//   3. the hooks in app.js read window.TrainFood?.… and do nothing without it.
// Data: localStorage 'train.food.v1' on the device, synced to training_food (one row per user, RLS own row).
// Uses what app.js hands to add-ons: window.TrainApp.
(() => {
  if (!window.TrainApp) return;
  const TrainApp = window.TrainApp, {L, esc, kName, KINDS, fDur, effective, todayStr, DAYS, render, $, cloud, toast, icon, ymd, parseYmd, mondayOf, addDays} = TrainApp;
  const KEY = 'train.food.v1';
  let F = null, timer = null, pulled = false;
  try { F = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!F) F = {weight: null, supps: [], log: {}, at: 0}; // supplements are each person's own: none by default
  // v67: the day's numbers changed under the cached morning/evening notes — drop today's, so they're written anew.
  function migrate() {
    if ((F.tv || 0) >= 67) return;
    for (const k of ['morning', 'evening']) delete F.ai?.[todayStr() + ':' + k];
    F.cal = null; F.tv = 67;
  }
  migrate();
  const on = () => !!cloud.me?.member;
  const day = d => { F.log[d] = F.log[d] || {s: {}, p: [], m: []}; F.log[d].m = F.log[d].m || []; return F.log[d]; };
  const busy = {on: false};
  // The day's plan (v66–67, knowledge/reports/Расчёт калорий и КБЖУ.md). Calories come from what the day costs, not from
  // the macros: RMR by Mifflin-St Jeor × a non-training PAL (1.3 remote, few steps … 1.7 on your feet; sport is never in
  // it, or it counts twice) + each session's net cost × 0.75. Mifflin, not ten Haaf (v64–65): ten Haaf is fitted on
  // competitive athletes 18–35 and read ~10% high for amateurs — on fully logged days at a steady weight people here ate
  // ~2 400, the formula said ~2 700. Training energy counts at 75%: TEF adds ~10%, but ~28% comes back as less movement the
  // rest of the day (doubly labelled water, Careau 2021) and estimates by sport run high. Net = gross − 1 MET; gross from
  // distance for runs (~1 kcal/kg/km), else the 2024 Adult Compendium MET by sport and easy/quality.
  // Then each person's own data (calibrate): intake on fully logged days against the weight trend, after 2+ weeks.
  // Protein 1.6 g/kg (Morton 2018), 1.8 on days with ≥90 min of endurance or two sessions (Kato 2016). Carbs 3 g/kg at
  // rest + ~1 g/kg an hour of easy endurance, ×1.5 for quality, 0.5 for strength and climbing, capped at 8 (Thomas,
  // Erdman, Burke 2016). Fat is what's left: at least max(0.8 g/kg, 20%), at most 35%; only past that does energy go to
  // carbs (up to 10 g/kg), and a small day takes carbs down to 3 g/kg. Without sex, height or birth year: 35 y, 172 cm,
  // the sex term halved.
  const MET = {run: [9.3, 11.5], bike: [6.8, 10], swim: [6, 9], gym: [3.5, 5.5], climb: [5.8, 8], hike: [5.3, 7.8], walk: [2.5, 2.5]};
  const CARB_H = {run: 1, bike: 1, swim: 1, hike: 0.7, gym: 0.5, climb: 0.5};
  const ENDUR = {run: 1, bike: 1, swim: 1, hike: 1};
  const EX = 0.75, PALS = [1.3, 1.4, 1.55, 1.7];
  const profileFull = () => !!(F.sex && F.height && F.born);
  function rmr() {
    const h = F.height || (F.sex === 'f' ? 165 : F.sex === 'm' ? 178 : 172);
    const age = F.born ? Math.max(16, Math.min(90, new Date().getFullYear() - F.born)) : 35, sex = F.sex === 'm' ? 5 : F.sex === 'f' ? -161 : -78;
    return 10 * F.weight + 6.25 * h - 5 * age + sex;
  }
  // A session's cost over resting, kcal: runs with a distance by the km, the rest by MET × kg × hours; climbing counts
  // ~70% of the time as moving (the rests between routes).
  function sessionKcal(x, w) {
    const sp = KINDS[x.kind]?.sport, min = x.act?.min ?? x.min ?? 0, q = /_q$/.test(x.kind) ? 1 : 0;
    const gross = sp === 'run' && x.act?.km ? w * x.act.km : (MET[sp] || [4, 5])[q] * w * min / 60 * (sp === 'climb' ? 0.7 : 1);
    return Math.max(0, gross - w * min / 60);
  }
  // ---- calibration: what this person's own logs and scale say (Hall 2011; MacroFactor-style, simplified) ----
  // Over the last 28 days: days logged in full (≥3 meals and ≥50% of the day's formula target — partial days are left out,
  // never counted as zero), and the weight trend from weigh-ins (least-squares slope; 7 700 kcal a kg is fine for a
  // 2–4-week slope). Real expenditure ≈ average intake − slope × 7 700. Its ratio to the formula's average for the same
  // days scales the day's calories, clamped to 0.8–1.2, and phased in: none before 10 full days and 2 weigh-ins 10+ days
  // apart, full weight from 21 full days. A steady under-logging is absorbed by the ratio (the target is then in the
  // person's own logging currency). Kept on F.cal, recomputed once a day and on every new weigh-in.
  const CAL_DAYS = 28;
  function calibrate(force) {
    const today = todayStr();
    if (!force && F.cal?.on === today) return F.cal;
    const from = ymd(addDays(parseYmd(today), -CAL_DAYS)), full = [];
    for (let i = 1; i <= CAL_DAYS; i++) {
      const dd = ymd(addDays(parseYmd(today), -i)), d = F.log[dd];
      if (!d || (d.m || []).length < 3) continue;
      const t = targets(sessionsOn(dd), true), e = eaten(d);
      if (t && e.kcal >= t.kcal * 0.5) full.push({e: e.kcal, t: t.kcal});
    }
    const ws = Object.entries(F.wlog || {}).filter(([d]) => d >= from && d <= today).sort(([a], [b]) => a < b ? -1 : 1);
    const span = ws.length >= 2 ? (parseYmd(ws.at(-1)[0]) - parseYmd(ws[0][0])) / 864e5 : 0;
    let k = 1, wt = 0, tdee = null, slope = null;
    if (full.length >= 10 && span >= 10) {
      const xs = ws.map(([d]) => (parseYmd(d) - parseYmd(ws[0][0])) / 864e5), ys = ws.map(([, v]) => v);
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
      slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0); // kg a day
      const eAvg = full.reduce((a, x) => a + x.e, 0) / full.length, tAvg = full.reduce((a, x) => a + x.t, 0) / full.length;
      tdee = eAvg - slope * 7700;
      wt = Math.min(1, full.length / 21);
      k = 1 + (Math.max(0.8, Math.min(1.2, tdee / tAvg)) - 1) * wt;
    }
    F.cal = {on: today, k: Math.round(k * 1000) / 1000, wt, days: full.length, weighs: ws.length, span: Math.round(span), tdee: tdee && Math.round(tdee), slope: slope && Math.round(slope * 7000) / 1000};
    return F.cal;
  }
  function targets(sessions, raw) {
    if (!F.weight) return null;
    const w = F.weight, ss = sessions.filter(x => x.status === 'planned' || x.status === 'done');
    const sp = x => KINDS[x.kind]?.sport, mins = x => x.act?.min ?? x.min ?? 0;
    const min = ss.reduce((t, x) => t + mins(x), 0), endur = ss.filter(x => ENDUR[sp(x)]).reduce((t, x) => t + mins(x), 0);
    const base = rmr(), pal = PALS.includes(F.pal) ? F.pal : 1.4, burn = Math.round(ss.reduce((t, x) => t + sessionKcal(x, w), 0));
    const cal = raw ? {k: 1} : calibrate();
    let kcal = (base * pal + burn * EX) * cal.k;
    const pk = endur >= 90 || ss.length >= 2 ? 1.8 : 1.6;
    let ck = 3; // the bottom of the light band (3–5 g/kg): a desk day doesn't need more; v64–67 had 4 and an easy run + easy climbing day came out at 5.3 g/kg, 57% of the calories
    for (const x of ss) ck += mins(x) / 60 * (CARB_H[sp(x)] || 0) * (/_q$/.test(x.kind) ? 1.5 : 1); // intervals and tempo burn more carbs an hour
    ck = Math.min(8, ck);
    let p = w * pk, c = w * ck, f = (kcal - 4 * p - 4 * c) / 9;
    const fmin = Math.max(0.8 * w, 0.2 * kcal / 9), fmax = 0.35 * kcal / 9;
    if (f < fmin) { f = fmin; c = Math.max(3 * w, (kcal - 4 * p - 9 * f) / 4); } // a small day: carbs give way down to 3 g/kg
    else if (f > fmax) { const add = Math.min((f - fmax) * 9 / 4, Math.max(0, 10 * w - c)); c += add; f -= add * 4 / 9; } // over 35%: into carbs, up to 10 g/kg
    p = Math.round(p); c = Math.round(c); f = Math.round(f);
    kcal = Math.round((4 * (p + c) + 9 * f) / 10) * 10;
    return {kcal, p, f, c, min, ck: Math.round(c / w * 2) / 2, pk, burn, train: Math.round(burn * EX), rmr: Math.round(base), pal, full: profileFull(), cal};
  }
  const weighedRecently = () => Object.keys(F.wlog || {}).some(d => d > ymd(addDays(parseYmd(todayStr()), -7)));
  const eaten = d => {
    const t = {kcal: 0, p: 0, f: 0, c: 0};
    for (const m of d.m || []) { t.kcal += m.kcal; t.p += m.p; t.f += m.f; t.c += m.c; }
    t.p += (d.p || []).reduce((a, b) => a + b, 0);
    return t;
  };
  // A photo shrinks to 1024 px JPEG before it leaves the phone.
  const shrink = file => new Promise((ok, no) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 1024 / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url); ok(cv.toDataURL('image/jpeg', 0.75).split(',')[1]); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('image')); };
    img.src = url;
  });
  async function estimate(body) {
    if (busy.on || !cloud.client || !cloud.user) return;
    const date = curDay(); // the day on screen now, even if another is open when the answer comes
    busy.on = true; fabOpen = false; fabRender(); render();
    try {
      const {data, error} = await cloud.client.functions.invoke('train-food', {body: {...body, lang: TrainApp.lang()}});
      let err = null; if (error) { try { err = (await error.context?.json?.())?.error; } catch {} err = err || 'unavailable'; }
      if (err || !data?.items) { toast(err === 'limit' ? L('Лимит ассистента на сегодня исчерпан', 'Today’s assistant limit is used up') : L('Не получилось посчитать — попробуй ещё раз', 'Couldn’t estimate — try again')); return; }
      if (!data.items.length) { toast(data.comment || L('Не похоже на еду', 'Doesn’t look like food')); return; }
      day(date).m.push({at: date === todayStr() ? Date.now() : parseYmd(date).getTime() + 13 * 3600e3, name: data.items.map(x => x.name).join(', ').slice(0, 80), items: data.items, ...data.total, note: data.comment, conf: data.confidence, src: body.image ? 'photo' : 'text'});
      save();
      toast(L(`+${data.total.kcal} ккал · Б ${data.total.p} · Ж ${data.total.f} · У ${data.total.c}`, `+${data.total.kcal} kcal · P ${data.total.p} · F ${data.total.f} · C ${data.total.c}`));
    } finally { busy.on = false; fabRender(); render(); }
  }
  // Editing a logged meal: grams per item (macros scale with them), drop an item, or say what's wrong in words —
  // the estimate is redone from the saved items plus the correction (the photo isn't kept, so it isn't sent again).
  let edit = null;
  const mealOf = () => edit && F.log[edit.date]?.m?.[edit.i];
  function retotal(m) {
    const t = m.items.reduce((a, x) => ({kcal: a.kcal + x.kcal, p: a.p + x.p, f: a.f + x.f, c: a.c + x.c}), {kcal: 0, p: 0, f: 0, c: 0});
    Object.assign(m, t, {name: m.items.map(x => x.name).join(', ').slice(0, 80) || m.name});
  }
  function editHTML(m) {
    const items = m.items || [];
    return `<div class="fedit">
      ${items.length ? `<div class="fedit-items">${items.map((x, j) => `<div class="fedit-it"><span class="fedit-n">${esc(x.name)}<span class="muted">${fmt(x.kcal)} ${L('ккал', 'kcal')} · ${L('Б', 'P')} ${x.p}</span></span><label class="fedit-g"><input data-food="it-g" data-j="${j}" type="number" inputmode="numeric" min="0" max="3000" step="5" value="${x.grams}" aria-label="${esc(x.name)}, ${L('граммы', 'grams')}"><span class="muted">${L('г', 'g')}</span></label><button class="nav-btn frow-x" data-a="food-it-del" data-j="${j}" aria-label="${L('Убрать', 'Remove')} ${esc(x.name)}">✕</button></div>`).join('')}</div>` : ''}
      <form id="foodFix" class="fedit-fix"><input name="fix" maxlength="300" autocomplete="off" placeholder="${L('Что не так? Например: «не масло, а плавленый сыр»', 'What’s off? e.g. “not butter — processed cheese”')}"><button class="btn sm primary" ${busy.on ? 'disabled' : ''}>${busy.on ? L('Считаю…', 'Estimating…') : L('Пересчитать', 'Redo')}</button></form>
      <button class="btn link" data-a="food-m-edit" data-i="${edit.i}">${L('Готово', 'Done')}</button></div>`;
  }
  async function fixMeal(text) {
    const m = mealOf(); if (!m || busy.on || !cloud.client || !cloud.user) return;
    busy.on = true; render();
    try {
      const prev = (m.items || []).map(x => ({name: x.name, grams: x.grams, kcal: x.kcal, p: x.p, f: x.f, c: x.c}));
      const {data, error} = await cloud.client.functions.invoke('train-food', {body: {text, prev, lang: TrainApp.lang()}});
      let err = null; if (error) { try { err = (await error.context?.json?.())?.error; } catch {} err = err || 'unavailable'; }
      if (err || !data?.items?.length) { toast(err === 'limit' ? L('Лимит ассистента на сегодня исчерпан', 'Today’s assistant limit is used up') : L('Не получилось пересчитать — попробуй ещё раз', 'Couldn’t redo it — try again')); return; }
      m.items = data.items; m.note = data.comment; m.conf = data.confidence; m.fixed = true; retotal(m);
      save(); toast(L(`Пересчитал: ${data.total.kcal} ккал · Б ${data.total.p}`, `Redone: ${data.total.kcal} kcal · P ${data.total.p}`));
    } finally { busy.on = false; render(); }
  }
  function save() {
    F.at = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(F)); } catch {}
    clearTimeout(timer); timer = setTimeout(push, 1500);
    render();
  }
  async function push() {
    if (!cloud.client || !cloud.user) return;
    await cloud.client.from('training_food').upsert({user_id: cloud.user.id, data: F, updated_at: new Date().toISOString()}, {onConflict: 'user_id'});
  }
  // The newer copy wins: the server's when this device hasn't changed since, this device's otherwise.
  async function pull() {
    if (!cloud.client || !cloud.user || !on()) return;
    pulled = true;
    const {data} = await cloud.client.from('training_food').select('data').eq('user_id', cloud.user.id).maybeSingle();
    if (data?.data && (data.data.at || 0) > (F.at || 0)) { F = data.data; const old = (F.tv || 0) < 67; migrate(); if (old) save(); else { try { localStorage.setItem(KEY, JSON.stringify(F)); } catch {} } render(); }
    else if (F.at && (!data?.data || (data.data.at || 0) < F.at)) push();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && cloud.user) pull(); });

  // What to eat around today's sessions — the rulebook's fuel rules (106: carbs an hour; protein after, B/C).
  function fuelFor(sessions) {
    const ss = sessions.filter(x => x.status === 'planned' || x.status === 'done'); if (!ss.length) return null;
    const long = ss.find(x => x.min >= 75 || /_long$/.test(x.kind) || x.kind === 'hike'), hard = ss.find(x => KINDS[x.kind]?.hard), gym = ss.find(x => x.kind === 'gym');
    if (long) {
      const h = Math.max(0, long.min / 60 - 0.5), hi = long.min >= 150 ? 90 : 60, r5 = v => Math.round(v / 5) * 5;
      return {head: `${kName(long.kind)}, ${fDur(long.min)}`, lines: [
        L('До: углеводная еда за 2–3 ч (каша, рис, хлеб) — без экспериментов.', 'Before: a carb meal 2–3 h out (oats, rice, bread) — nothing new.'),
        L(`Во время: 30–${hi} г углеводов в час с 20–30-й минуты — на всю тренировку ${r5(30 * h)}–${r5(hi * h)} г; вода 400–800 мл/ч.`, `During: 30–${hi} g carbs an hour from minute 20–30 — ${r5(30 * h)}–${r5(hi * h)} g for the session; 400–800 ml water an hour.`),
        L('После: 20–40 г белка и углеводы в течение 1–2 ч.', 'After: 20–40 g protein plus carbs within 1–2 h.')]};
    }
    if (hard) return {head: kName(hard.kind), lines: [L('До: лёгкий углеводный перекус за 1–2 ч (банан, тост).', 'Before: a light carb snack 1–2 h out (banana, toast).'), L('После: 20–40 г белка.', 'After: 20–40 g protein.')]};
    if (gym) return {head: kName(gym.kind), lines: [F.supps.some(x => /креатин|creatine/i.test(x.name)) ? L('После: 20–40 г белка; креатин можно сразу после.', 'After: 20–40 g protein; creatine can go right after.') : L('После: 20–40 г белка.', 'After: 20–40 g protein.')]};
    return null;
  }
  const suppsFor = dow => F.supps.filter(x => !x.days || x.days.includes(dow));

  // ---------- screens: «Еда» (one day) and «Анализ» (food and training over a period) ----------
  // Design rules (dataviz skill): one hero number per view; one ratio against a limit is a meter, several are a meter list;
  // the meter track is a light step of the fill's own hue; color follows the entity (protein/fat/carbs, sports) and never
  // its rank; text stays in ink, the colored mark beside it carries identity; one filter row above everything it scopes;
  // every chart has a tap readout and a table view. Macro and sport hues are the app's sport palette, validated for CVD.
  let vd = null, period = 7, pick = null;
  const curDay = () => vd || todayStr();
  const fmt = n => Math.round(n).toLocaleString(TrainApp.lang() === 'ru' ? 'ru-RU' : 'en-GB');
  const MAC = () => [['p', L('Белки', 'Protein'), 'var(--bike)'], ['f', L('Жиры', 'Fat'), 'var(--run)'], ['c', L('Углеводы', 'Carbs'), 'var(--climb)']];
  function sessionsOn(date) {
    const dt = parseYmd(date), wk = ymd(mondayOf(dt)), di = (dt.getDay() + 6) % 7, week = TrainApp.state.weeks?.[wk];
    return (week?.sessions || []).map(x => effective(wk, x)).filter(x => x.day === di);
  }
  // A half-circle meter for one ratio against a limit (calories): the track is a light step of the fill's hue.
  function arc(e, t, w) {
    const pc = t ? Math.min(100, e / t * 100) : 0, over = t && e > t * 1.1;
    return `<svg class="arc" viewBox="0 0 120 64" width="${w}" aria-hidden="true"><path d="M10 60 A50 50 0 0 1 110 60" class="arc-tr" pathLength="100"/>${pc > 0.5 ? `<path d="M10 60 A50 50 0 0 1 110 60" class="arc-fg${over ? ' over' : ''}" pathLength="100" stroke-dasharray="${pc.toFixed(1)} 100"/>` : ''}</svg>`;
  }
  const meter = (name, e, t, hue, unit) => `<div class="mrow"><span class="mrow-n"><i style="background:${hue}"></i>${name}</span><span class="mrow-b" style="--h:${hue}"><i style="width:${Math.min(100, t ? e / t * 100 : 0).toFixed(1)}%" class="${t && e > t * 1.1 ? 'over' : ''}"></i></span><span class="mrow-v"><b>${fmt(e)}</b><span class="muted"> / ${fmt(t)}${unit}</span></span></div>`;
  // Three tabs at the top, for the person the add-on is on for.
  function tabs(cur) {
    if (!on()) return '';
    const T = [['today', L('Сегодня', 'Today')], ['week', L('Неделя', 'Week')], ['food', L('Еда', 'Food')], ...(climber() ? [['climb', L('Стена', 'Climb')]] : []), ['stats', L('Анализ', 'Insights')]];
    return `<div class="tabs3" role="tablist" style="--n:${T.length}">${T.map(([v, n]) => `<button role="tab" data-a="food-tab" data-v="${v}" aria-selected="${cur === v}">${n}</button>`).join('')}</div>`;
  }
  // On the Week tab: two lines — calories and protein against the day's target; a tap opens Food.
  function weekRow(wk, week, ti) {
    if (!on() || ti < 0 || ti > 6) return '';
    const T = targets(sessionsOn(todayStr())), E = eaten(F.log[todayStr()] || {});
    if (!T) return `<button class="nudge food-row" data-a="food-tab" data-v="food"><span>${L('Еда сегодня · впиши вес — покажу норму на день', 'Food today · add your weight for the day’s targets')}</span><span class="nudge-go">›</span></button>`;
    const line = (n, e, t, u, hue) => `<span class="wr-l"><span class="wr-n">${n}</span><span class="mrow-b" style="--h:${hue}"><i style="width:${Math.min(100, e / t * 100).toFixed(1)}%" class="${e > t * 1.1 ? 'over' : ''}"></i></span><span class="wr-v"><b>${fmt(e)}</b><span class="muted"> / ${fmt(t)}${u}</span></span></span>`;
    return `<button class="card food-wr" data-a="food-tab" data-v="food"><span class="wr-h"><b>${L('Еда сегодня', 'Food today')}</b><span class="nudge-go">›</span></span>${line(L('Калории', 'Calories'), E.kcal, T.kcal, '', 'var(--accent)')}${line(L('Белки', 'Protein'), E.p, T.p, L(' г', ' g'), 'var(--bike)')}</button>`;
  }

  const head = (cur, title, sub) => `<header class="nav"><div class="nav-row"><span></span><span class="nav-right"><button class="nav-btn icon-btn" data-a="settings" aria-label="${L('Настройки', 'Settings')}">${icon('gear', 22)}</button></span></div>${tabs(cur)}<h1>${title}<span class="sub">${esc(sub)}</span></h1></header>`;
  // Where the day's number comes from, in one line, and how far the calibration has got.
  function whyLine(T) {
    const c = T.cal, n = x => String(x).replace('.', ',');
    const calRu = c.wt > 0 ? ` Подстроено по твоим весу и еде за ${c.days} дн.: ×${n(c.k)}.` : ` Калибровка по весу и еде: ${Math.min(c.days, 10)}/10 полных дней, ${c.span >= 10 ? 'вес ок' : 'нужны взвешивания 10+ дней'}.`;
    const calEn = c.wt > 0 ? ` Tuned to your weight and food over ${c.days} days: ×${c.k}.` : ` Calibration from weight and food: ${Math.min(c.days, 10)}/10 full days, ${c.span >= 10 ? 'weight ok' : 'needs weigh-ins 10+ days apart'}.`;
    return L(`Обмен ${fmt(T.rmr)} × ${n(T.pal)} (быт)${T.train ? ` + тренировки ~${fmt(T.train)}` : ''} ккал. Углеводы ${n(T.ck)} г/кг${T.min ? ' (по длительности и интенсивности)' : ''}, белок ${n(T.pk)}, жиры — остаток.${calRu}${T.full ? '' : ' Точнее с полом, ростом и годом рождения в настройках.'}`,
      `Resting ${fmt(T.rmr)} × ${T.pal} (daily life)${T.train ? ` + training ~${fmt(T.train)}` : ''} kcal. Carbs ${T.ck} g/kg${T.min ? ' (by duration and intensity)' : ''}, protein ${T.pk}, fat the rest.${calEn}${T.full ? '' : ' Sharper with sex, height and birth year in settings.'}`);
  }
  // Once a week: a weigh-in, so the day's number can follow the person rather than the formula.
  const weighCard = () => weighedRecently() ? '' : `<section class="card fweigh"><label class="field">${L('Вес сегодня, кг — раз в неделю, утром: по нему норма подстроится под тебя', 'Weight today, kg — once a week, in the morning: the target tunes itself to you')}<input data-food="weight" type="number" inputmode="decimal" min="35" max="200" step="0.1" placeholder="${esc(F.weight || 75)}"></label></section>`;

  // ---------- «Стена»: a tiny climbing log ----------
  // The watch runs a strength activity for the time and heart rate; here each route or problem is one tap: the grade
  // (French/Font, the last one stays picked) and «залез» or «не залез». Kept with the food data, so it syncs.
  // The tab shows for people who climb (climbing in the plan's sports, in the last 8 weeks, or anything logged here).
  const GRADES = ['4', '5a', '5b', '5c', '6a', '6a+', '6b', '6b+', '6c', '6c+', '7a', '7a+', '7b', '7b+', '7c', '7c+', '8a'];
  const gi = g => GRADES.indexOf(g);
  function climber() {
    if (F.climb && Object.keys(F.climb.log || {}).length) return true;
    const st = TrainApp.state;
    if ((st.plan?.sports || []).includes('climb')) return true;
    const from = ymd(addDays(parseYmd(todayStr()), -56));
    return Object.entries(st.weeks || {}).some(([wk, w]) => wk >= ymd(mondayOf(parseYmd(from))) && (w.sessions || []).some(x => x.kind === 'climb' && x.status !== 'dropped'));
  }
  // A re-render puts the grade strip back at its start: bring the picked grade into view again.
  const clScroll = () => setTimeout(() => document.querySelector('.cl-g.on')?.scrollIntoView?.({inline: 'center', block: 'nearest'}), 0);
  const climbDay = d => { F.climb = F.climb || {log: {}, g: '6a'}; F.climb.log[d] = F.climb.log[d] || []; return F.climb.log[d]; };
  function climbSum(rs) {
    const sent = rs.filter(r => r.ok), top = sent.reduce((m, r) => gi(r.g) > gi(m) ? r.g : m, null);
    return {n: rs.length, sent: sent.length, top};
  }
  function climbScreen() {
    const today = todayStr(), rs = (F.climb?.log?.[today] || []), cur = F.climb?.g || '6a', S = climbSum(rs);
    let h = `<main class="screen climb-screen">${head('climb', L('Стена', 'Climb'), L('Каждая трасса — один тап', 'One tap per route'))}`;
    h += `<section class="card cl-card"><div class="cl-grades" role="radiogroup" aria-label="${L('Категория', 'Grade')}">${GRADES.map(g => `<button role="radio" aria-checked="${g === cur}" class="cl-g${g === cur ? ' on' : ''}" data-a="cl-grade" data-g="${g}">${g}</button>`).join('')}</div>
      <div class="cl-acts"><button class="cl-btn ok" data-a="cl-log" data-ok="1">✓ ${L('Залез', 'Sent')} ${esc(cur)}</button><button class="cl-btn no" data-a="cl-log" data-ok="0">✗ ${L('Не залез', 'Fell')}</button></div></section>`;
    if (rs.length) {
      h += `<div class="section-title">${L('Сегодня', 'Today')} · ${S.sent}/${S.n}${S.top ? ` · ${L('макс', 'top')} ${S.top}` : ''}</div><div class="cl-list">${rs.map((r, i) => `<span class="cl-chip ${r.ok ? 'ok' : 'no'}">${r.ok ? '✓' : '✗'} ${esc(r.g)}<button data-a="cl-del" data-i="${i}" aria-label="${L('Убрать', 'Remove')} ${esc(r.g)}">×</button></span>`).join('')}</div>`;
    }
    const past = Object.entries(F.climb?.log || {}).filter(([d, l]) => d < today && l.length).sort(([a], [b]) => a < b ? 1 : -1).slice(0, 8);
    if (past.length) h += `<div class="section-title">${L('Прошлые сессии', 'Past sessions')}</div><div class="list">${past.map(([d, l]) => { const x = climbSum(l); return `<div class="row"><span class="t"><b>${parseYmd(d).toLocaleDateString(L('ru-RU', 'en-GB'), {weekday: 'short', day: 'numeric', month: 'short'})}</b><span>${x.n} ${L('трасс', 'routes')} · ${x.sent} ${L('залез', 'sent')}</span></span><span class="v"><b>${x.top || '—'}</b><span>${L('макс', 'top')}</span></span></div>`; }).join('')}</div>`;
    return h + '</main>';
  }

  function screen(v) {
    if (!on()) { TrainApp.view.v = 'week'; return ''; }
    return v === 'stats' ? stats() : v === 'today' ? todayScreen() : v === 'climb' ? climbScreen() : dayScreen();
  }

  // ---------- «Еда»: the day ----------
  function dayScreen() {
    const date = curDay(), isToday = date === todayStr(), d = F.log[date] || {s: {}, p: [], m: []}, ss = sessionsOn(date);
    const T = targets(ss), E = eaten(d), dow = (parseYmd(date).getDay() + 6) % 7, supps = suppsFor(dow);
    const when = parseYmd(date).toLocaleDateString(L('ru-RU', 'en-GB'), {weekday: 'long', day: 'numeric', month: 'long'});
    let h = `<main class="screen food-screen">${head('food', L('Еда', 'Food'), when + (isToday ? L(' · сегодня', ' · today') : ''))}`;
    // the hero: one big number on a half-circle meter, then the three macros as a meter list
    if (T) {
      const left = T.kcal - Math.round(E.kcal);
      h += `<section class="card fh"><div class="fh-arc" role="img" aria-label="${L(`Калории: ${fmt(E.kcal)} из ${fmt(T.kcal)}`, `Calories: ${fmt(E.kcal)} of ${fmt(T.kcal)}`)}">${arc(E.kcal, T.kcal, 240)}
          <div class="fh-num"><b>${fmt(E.kcal)}</b><span class="muted">${L('из', 'of')} ${fmt(T.kcal)} ${L('ккал', 'kcal')}</span></div></div>
        <p class="fh-left${left < 0 ? ' over' : ''}">${left >= 0 ? L(`Осталось ${fmt(left)} ккал`, `${fmt(left)} kcal left`) : L(`На ${fmt(-left)} ккал больше нормы`, `${fmt(-left)} kcal over`)}</p>
        <div class="mlist">${MAC().map(([k, n, hue]) => meter(n, E[k], T[k], hue, L(' г', ' g'))).join('')}</div>
        <p class="hint fh-why">${whyLine(T)}</p></section>`;
      if (isToday) h += weighCard();
    } else h += `<section class="card fh"><label class="field">${L('Вес, кг — и покажу норму калорий и БЖУ на день', 'Weight, kg — for the day’s calorie and macro targets')}<input data-food="weight" type="number" inputmode="decimal" min="35" max="200" step="0.5" placeholder="75"></label><p class="hint" style="margin:8px 0 0">${L('Еду по фото или описанию оценивает ИИ (Claude): фото уходит на оценку и не хранится, остаётся только результат.', 'Meals by photo or text are estimated by AI (Claude): the photo is sent for the estimate and not kept, only the result is.')}</p></section>`;
    // fuel around the day's session
    const fuel = fuelFor(ss);
    if (fuel) h += `<section class="card ffuel"><div class="ffuel-h"><span class="muted">${L('Под тренировку', 'Around training')}</span><b>${esc(fuel.head)}</b></div>${fuel.lines.map(l => { const [k, ...r] = l.split(': '); return `<div class="ffuel-l"><span>${esc(k)}</span><p>${esc(r.join(': '))}</p></div>`; }).join('')}</section>`;
    // the log, with a strip of days to look back
    h += `<div class="section-title">${L('Лог', 'Log')}</div><div class="dstrip" role="tablist">`;
    for (let i = 0; i <= 13; i++) { // today first, then back in time
      const dd = ymd(addDays(parseYmd(todayStr()), -i)), t = targets(sessionsOn(dd)), e = eaten(F.log[dd] || {}), dt = parseYmd(dd);
      h += `<button class="dchip" role="tab" data-a="food-goto" data-d="${dd}" aria-selected="${dd === date}"><span>${i === 0 ? L('сег', 'tod') : DAYS()[(dt.getDay() + 6) % 7]}</span><b>${dt.getDate()}</b><i><em style="width:${t && e.kcal ? Math.min(100, e.kcal / t.kcal * 100).toFixed(0) : 0}%"></em></i></button>`;
    }
    h += `</div>`;
    if ((d.m || []).length) h += `<div class="list flog">${d.m.map((m, i) => `<div class="row frow${edit?.date === date && edit.i === i ? ' on' : ''}"><span class="frow-t muted">${new Date(m.at).toLocaleTimeString(L('ru-RU', 'en-GB'), {hour: '2-digit', minute: '2-digit'})}</span><button class="t frow-e" data-a="food-m-edit" data-i="${i}" aria-expanded="${edit?.date === date && edit.i === i}"><b>${esc(m.name)}</b><span>${L('Б', 'P')} ${m.p} · ${L('Ж', 'F')} ${m.f} · ${L('У', 'C')} ${m.c}${m.conf === 'low' ? L(' · оценка грубая', ' · rough estimate') : ''}${m.src === 'photo' ? L(' · по фото', ' · from a photo') : ''}${m.fixed ? L(' · поправлено', ' · corrected') : ''}</span></button><span class="v"><b>${fmt(m.kcal)}</b><span>${L('ккал', 'kcal')}</span></span><button class="nav-btn frow-x" data-a="food-m-del" data-i="${i}" aria-label="${L('Удалить', 'Delete')}">✕</button></div>${edit?.date === date && edit.i === i ? editHTML(m) : ''}`).join('')}</div>`;
    else h += `<div class="flog-empty"><b>${isToday ? L('Сегодня пока ничего', 'Nothing yet today') : L('За этот день записей нет', 'Nothing logged that day')}</b><span class="muted">${L('Сфоткай тарелку или опиши — кнопка «+ Еда» внизу.', 'Snap your plate or describe it — «+ Meal» below.')}</span></div>`;
    h += `<div class="quickp"><span class="muted">${L('Быстро: белок', 'Quick: protein')}</span>${[20, 30, 40].map(g => `<button class="chip" data-a="food-p" data-g="${g}">+${g} ${L('г', 'g')}</button>`).join('')}${(d.p || []).length ? `<button class="chip" data-a="food-p-undo" aria-label="${L('Отменить последнее', 'Undo last')}">↶</button>` : ''}</div>`;
    if (supps.length) h += `<div class="section-title">${L('Добавки', 'Supplements')} · ${supps.filter(x => d.s?.[x.id]).length}/${supps.length}</div><div class="supps">${supps.map(x => `<button class="supp" data-a="food-s" data-id="${esc(x.id)}" aria-pressed="${!!d.s?.[x.id]}"><span class="supp-ck">${d.s?.[x.id] ? '✓' : ''}</span><span><b>${esc(x.name)}</b>${x.dose ? `<span class="muted">${esc(x.dose)}</span>` : ''}</span></button>`).join('')}</div>`;
    return h + '</main>';
  }

  // ---------- «Сегодня»: sleep, the day's plan, food; after 21:00 by the phone's clock, the day's result ----------
  const hhmm = iso => iso ? new Date(iso).toLocaleTimeString(L('ru-RU', 'en-GB'), {hour: '2-digit', minute: '2-digit'}) : '';
  const durHM = min => `${Math.floor(min / 60)} ${L('ч', 'h')} ${String(min % 60).padStart(2, '0')} ${L('мин', 'min')}`;
  // A short AI note on the day: in the morning about the plan, after 21:00 about how it went. Made once per day and kind
  // (kept with the food data, so it syncs), regenerated on ↻. No sleep data goes into it.
  const aiBusy = new Set(), aiTried = new Set();
  function dayCtx(kind, date, ss, T, E, supps, d, next) {
    const p = TrainApp.state.plan, hm3 = m => m == null ? null : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const ses = x => ({name: kName(x.kind), min: x.status === 'done' ? (x.act?.min ?? x.min) : x.min, start: hm3(x.start), status: x.status, how: x.detail ? (TrainApp.hrText ? TrainApp.hrText(x.detail) : x.detail) : null});
    return {kind, date, weekday: parseYmd(date).toLocaleDateString('ru-RU', {weekday: 'long'}),
      goal: p ? {goal: p.goal, event: p.eventName || null, date: p.eventDate || null} : null,
      sessions: ss.filter(x => x.status !== 'dropped').map(ses), tomorrow: next ? ses(next) : null,
      food: T ? {kcal: [Math.round(E.kcal), T.kcal], protein: [Math.round(E.p), T.p], carbs: [Math.round(E.c), T.c], fat: [Math.round(E.f), T.f], meals: (d.m || []).map(m => m.name).slice(0, 12)} : null,
      supplements: supps.length ? {done: supps.filter(x => d.s?.[x.id]).map(x => x.name), missing: supps.filter(x => !d.s?.[x.id]).map(x => x.name)} : null};
  }
  async function aiDay(kind, ctx) {
    const key = ctx.date + ':' + kind;
    if (aiBusy.has(key) || !cloud.client || !cloud.user) return;
    aiBusy.add(key); aiTried.add(key); render();
    try {
      const {data, error} = await cloud.client.functions.invoke('train-food', {body: {kind, ctx, lang: TrainApp.lang()}});
      if (!error && data?.text) { F.ai = F.ai || {}; F.ai[key] = {text: data.text, at: Date.now()}; save(); }
    } finally { aiBusy.delete(key); render(); }
  }
  function aiNote(kind, ctx) {
    const key = ctx.date + ':' + kind, got = F.ai?.[key];
    if (!got && !aiTried.has(key)) { aiTried.add(key); setTimeout(() => aiDay(kind, ctx)); } // once, even if the screen redraws before the call starts
    if (!got) return aiBusy.has(key) ? `<p class="tday-ai muted">${L('Пишу короткий разбор…', 'Writing a short note…')}</p>` : '';
    return `<p class="tday-ai">${esc(got.text)} <button class="tday-ai-r" data-a="food-ai" data-k="${kind}" aria-label="${L('Обновить', 'Refresh')}">↻</button></p>`;
  }
  let lastCtx = {};
  function todayScreen() {
    const date = todayStr(), now = new Date(), evening = now.getHours() >= 21;
    const ss = sessionsOn(date), T = targets(ss), d = F.log[date] || {s: {}, p: [], m: []}, E = eaten(d);
    const supps = suppsFor((now.getDay() + 6) % 7), suppDone = supps.filter(x => d.s?.[x.id]).length;
    const W = TrainApp.wellness, days = W?.days || [], w = days.find(x => x.date === date), past = days.filter(x => x.date < date);
    const avg = k => { const xs = past.map(x => x[k]).filter(v => v != null); return xs.length >= 3 ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
    const when = now.toLocaleDateString(L('ru-RU', 'en-GB'), {weekday: 'long', day: 'numeric', month: 'long'});
    let h = `<main class="screen today-screen">${head('today', L('Сегодня', 'Today'), when)}`;
    const planned = ss.filter(x => x.status === 'planned' || x.status === 'done'), done = ss.filter(x => x.status === 'done');
    const doneMin = done.reduce((t, x) => t + (x.act?.min ?? x.min), 0), planMin = planned.reduce((t, x) => t + x.min, 0);
    // tomorrow, for tonight's bedtime
    const tmr = ymd(addDays(parseYmd(date), 1)), next = sessionsOn(tmr).filter(x => x.status === 'planned').sort((a, b) => (a.start ?? 1e4) - (b.start ?? 1e4))[0];
    const bedtime = () => {
      if (!next) return L('Завтра без тренировки — обычный режим, 7–9 ч сна.', 'No session tomorrow — your usual 7–9 h of sleep.');
      const big = next.min >= 75 || KINDS[next.kind]?.hard || /_long$/.test(next.kind);
      if (next.start == null || next.start > 13 * 60) return L(`Завтра ${kName(next.kind).toLowerCase()} — 7–9 ч сна, без позднего тяжёлого ужина.`, `Tomorrow: ${kName(next.kind).toLowerCase()} — 7–9 h of sleep, no late heavy dinner.`);
      const bed = next.start - 60 - (big ? 8 : 7.5) * 60, hm2 = m => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`;
      return L(`Завтра в ${hm2(next.start)} ${kName(next.kind).toLowerCase()}${big ? ' — ключевая' : ''}: ляг до ${hm2(bed)}, чтобы спать ${big ? 8 : 7.5} ч.`, `Tomorrow at ${hm2(next.start)}: ${kName(next.kind).toLowerCase()}${big ? ', a key one' : ''} — in bed by ${hm2(bed)} for ${big ? 8 : 7.5} h of sleep.`);
    };
    // the day's result, after 21:00 — first, because the day is done
    if (evening) {
      const rows = [];
      if (planned.length) rows.push([L('Тренировки', 'Training'), done.length === planned.length ? L(`всё сделано · ${fDur(doneMin)}`, `all done · ${fDur(doneMin)}`) : L(`${done.length} из ${planned.length} · ${fDur(doneMin)} из ${fDur(planMin)}`, `${done.length} of ${planned.length} · ${fDur(doneMin)} of ${fDur(planMin)}`), done.length === planned.length]);
      else rows.push([L('Тренировки', 'Training'), L('день отдыха', 'rest day'), true]);
      if (T) {
        const kp = Math.round(E.kcal / T.kcal * 100), pp = Math.round(E.p / T.p * 100);
        rows.push([L('Калории', 'Calories'), `${fmt(E.kcal)} / ${fmt(T.kcal)} · ${kp}%`, kp >= 85 && kp <= 115]);
        rows.push([L('Белок', 'Protein'), `${fmt(E.p)} / ${T.p} ${L('г', 'g')} · ${pp}%`, pp >= 90]);
      }
      if (supps.length) rows.push([L('Добавки', 'Supplements'), `${suppDone}/${supps.length}`, suppDone === supps.length]);
      const ok = rows.filter(r => r[2]).length, miss = rows.filter(r => !r[2]).map(r => r[0].toLowerCase());
      const verdict = ok === rows.length ? L('Хороший день: всё по плану.', 'A good day: all on plan.') : L(`Добрать завтра: ${miss.join(', ')}.`, `To catch up tomorrow: ${miss.join(', ')}.`);
      const ectx = lastCtx.evening = dayCtx('evening', date, ss, T, E, supps, d, next);
      h += `<section class="card tday-res"><div class="tday-eyebrow">${L('Итог дня', 'Day result')}</div><b class="tday-verdict">${esc(verdict)}</b>${aiNote('evening', ectx)}
        <div class="list">${rows.map(([n, v, good]) => `<div class="row"><span class="t"><b>${esc(n)}</b></span><span class="v"><b class="num">${esc(v)}</b></span><span class="tday-mark ${good ? 'ok' : 'miss'}" aria-label="${good ? L('в норме', 'on target') : L('ниже плана', 'below plan')}">${good ? '✓' : '·'}</span></div>`).join('')}</div>
        <p class="hint tday-bed">${esc(bedtime())}</p></section>`;
    }
    // sleep and stress
    // With Garmin (no Oura) the night may not be synced yet in the morning: show the latest night of the last two days.
    // Whoever has Garmin never gets «Подключи Oura» — that card is only for people with neither.
    const garmin = W?.source === 'garmin' || (!TrainApp.cloud.me?.oura?.linked && TrainApp.cloud.me?.garmin?.linked);
    const hasNight = x => x && (x.sleepMin || x.sleepScore != null);
    const n = hasNight(w) ? w : garmin ? days.slice().reverse().find(x => x.date >= ymd(addDays(parseYmd(date), -1)) && x.date <= date && hasNight(x)) : null;
    if (n) {
      const ago = n.date !== date ? L(' · вчера', ' · yesterday') : '';
      const hv = avg('hrv'), rh = avg('rhr'), dHrv = hv && n.hrv ? Math.round((n.hrv / hv - 1) * 100) : null;
      const low = (n.readiness != null && n.readiness < 70) || (dHrv != null && dHrv <= -15);
      h += `<section class="card tday-sleep"><div class="tday-eyebrow">${L('Сон', 'Sleep')}${n.bed ? ` · ${hhmm(n.bed)}–${hhmm(n.wake)}` : ''}${garmin ? ' · Garmin' : ''}${ago}</div>
        <div class="tday-big"><b>${n.sleepMin ? durHM(n.sleepMin) : '—'}</b>${n.sleepScore != null ? `<span class="muted">${L('оценка', 'score')} ${n.sleepScore}</span>` : ''}</div>
        <div class="tday-stats">
          ${n.readiness != null ? `<div><span class="muted">${L('Готовность', 'Readiness')}</span><b class="num">${n.readiness}</b></div>` : ''}
          ${n.hrv != null ? `<div><span class="muted">HRV</span><b class="num">${n.hrv}</b>${dHrv != null ? `<span class="${dHrv < -10 ? 'down' : dHrv > 5 ? 'up' : 'muted'}">${dHrv > 0 ? '+' : ''}${dHrv}% ${L('к 2 нед.', 'vs 2 wk')}</span>` : ''}</div>` : ''}
          ${n.rhr != null ? `<div><span class="muted">${L('Пульс покоя', 'Resting HR')}</span><b class="num">${n.rhr}</b>${rh ? `<span class="muted">${L('обычно', 'usually')} ${Math.round(rh)}</span>` : ''}</div>` : ''}
          ${n.stressMin != null ? `<div><span class="muted">${L('Стресс днём', 'Daytime stress')}</span><b class="num">${fDur(n.stressMin)}</b>${n.recoveryMin != null ? `<span class="muted">${L('восст.', 'recovery')} ${fDur(n.recoveryMin)}</span>` : ''}</div>` : ''}
          ${n.bodyBattery != null ? `<div><span class="muted">Body Battery</span><b class="num">${n.bodyBattery}</b><span class="muted">${L('утром', 'at wake')}</span></div>` : ''}
        </div>
        ${low ? `<p class="tday-warn">${L('Восстановление ниже обычного. Если сегодня тяжёлая — можно облегчить: держи пульс в «Лёгком» или сократи на треть.', 'Recovery is below usual. If today is a hard one, ease it: keep HR in Easy or cut it by a third.')}</p>` : ''}</section>`;
    } else if (garmin) {
      h += `<section class="card tday-sleep"><div class="tday-eyebrow">${L('Сон · Garmin', 'Sleep · Garmin')}</div><p class="hint">${!W ? L('Загружаю данные часов…', 'Loading your watch data…') : W.error ? L('Garmin не ответил — попробую позже.', 'Garmin didn’t answer — will retry.') : L('Данных за эту ночь ещё нет — синхронизируй часы в Garmin Connect.', 'No data for last night yet — sync the watch in Garmin Connect.')}</p></section>`;
    } else if (TrainApp.cloud.me?.oura?.linked) {
      h += `<section class="card tday-sleep"><div class="tday-eyebrow">${L('Сон', 'Sleep')}</div><p class="hint">${W?.error ? L('Oura не ответила — попробую позже.', 'Oura didn’t answer — will retry.') : L('Данных за эту ночь ещё нет — открой приложение Oura, чтобы кольцо синхронизировалось.', 'No data for last night yet — open the Oura app so the ring syncs.')}</p></section>`;
    } else if (TrainApp.cloud.me?.oura?.available) {
      h += `<section class="card tday-sleep"><div class="tday-eyebrow">${L('Сон и стресс', 'Sleep and stress')}</div><p class="hint">${L('Подключи Oura — здесь будут сон, HRV, пульс покоя и стресс за день.', 'Connect Oura for sleep, HRV, resting HR and daytime stress here.')}</p><button class="btn quiet" data-a="oura">${L('Подключить Oura', 'Connect Oura')}</button></section>`;
    }
    // the day's plan
    h += `<section class="card tday-plan"><div class="tday-eyebrow">${L('План', 'Plan')}</div>`;
    if (!evening) { const mctx = lastCtx.morning = dayCtx('morning', date, ss, T, E, supps, d, next); h += aiNote('morning', mctx); }
    if (planned.length) h += `<div class="list">${planned.sort((a, b) => (a.start ?? 1e4) - (b.start ?? 1e4)).map(x => `<div class="row"><span class="t"><b><span class="dot ${KINDS[x.kind].sport}"></span> ${esc(kName(x.kind))}</b>${x.detail ? `<span>${esc(TrainApp.hrText ? TrainApp.hrText(x.detail) : x.detail)}</span>` : ''}</span><span class="v num"><b>${x.status === 'done' ? '✓' : x.start != null ? `${String(Math.floor(x.start / 60)).padStart(2, '0')}:${String(x.start % 60).padStart(2, '0')}` : ''}</b><span>${fDur(x.status === 'done' ? (x.act?.min ?? x.min) : x.min)}</span></span></div>`).join('')}</div>`;
    else h += `<p class="hint">${L('День отдыха.', 'Rest day.')}${next ? ' ' + L(`Завтра — ${kName(next.kind).toLowerCase()}.`, `Tomorrow: ${kName(next.kind).toLowerCase()}.`) : ''}</p>`;
    h += `<button class="btn link" data-a="food-tab" data-v="week">${L('Открыть неделю', 'Open the week')} ›</button></section>`;
    // food
    h += `<section class="card tday-food"><div class="tday-eyebrow">${L('Еда', 'Food')}</div>`;
    if (T) h += `<div class="mlist">${meter(L('Калории', 'Calories'), E.kcal, T.kcal, 'var(--accent)', '')}${meter(L('Белки', 'Protein'), E.p, T.p, 'var(--bike)', L(' г', ' g'))}</div>`;
    else h += `<p class="hint">${L('Впиши вес на вкладке «Еда» — покажу норму.', 'Add your weight on the Food tab for targets.')}</p>`;
    if (supps.length) h += `<p class="hint" style="margin:10px 0 0">${L('Добавки', 'Supplements')}: ${suppDone}/${supps.length}${suppDone < supps.length ? ' — ' + esc(supps.filter(x => !d.s?.[x.id]).map(x => x.name).join(', ')) : ' ✓'}</p>`;
    h += `<button class="btn link" data-a="food-tab" data-v="food">${L('Открыть еду', 'Open food')} ›</button></section>`;
    if (!evening) h += `<p class="hint tday-later">${L('После 21:00 здесь появится итог дня.', 'After 21:00 the day’s result shows up here.')}</p>`;
    return h + '</main>';
  }

  // ---------- «Анализ»: food and training over 7 / 30 / 90 days ----------
  function buckets(days) {
    // 7 and 30 days go day by day; 90 goes week by week (Mon–Sun)
    const end = parseYmd(todayStr()), out = [];
    if (days <= 30) for (let i = days - 1; i >= 0; i--) { const dt = addDays(end, -i), k = ymd(dt); out.push({from: k, to: k, label: days === 7 ? DAYS()[(dt.getDay() + 6) % 7] : String(dt.getDate()), long: dt.toLocaleDateString(L('ru-RU', 'en-GB'), {weekday: 'short', day: 'numeric', month: 'short'})}); }
    else { let m = mondayOf(addDays(end, -days + 1)); while (m <= end) { const a = ymd(m), b = ymd(addDays(m, 6)); out.push({from: a, to: b, label: String(m.getDate()), long: L(`неделя с ${m.toLocaleDateString('ru-RU', {day: 'numeric', month: 'short'})}`, `week of ${m.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})}`)}); m = addDays(m, 7); } }
    return out;
  }
  const datesIn = b => { const out = []; for (let d = parseYmd(b.from); ymd(d) <= b.to && ymd(d) <= todayStr(); d = addDays(d, 1)) out.push(ymd(d)); return out; };
  function stats() {
    const B = buckets(period), acts = (TrainApp.state.local?.acts?.list || []).filter(a => TrainApp.trainingSport(TrainApp.actSport(a)));
    const inB = (a, b) => { const d = a.start.slice(0, 10); return d >= b.from && d <= b.to; };
    // training: minutes by sport per bucket
    const SP = Object.keys(TrainApp.SPORTS), sport = B.map(b => { const o = {}; for (const a of acts) if (inB(a, b)) { const sp = TrainApp.actSport(a); o[sp] = (o[sp] || 0) + a.min; } return o; });
    const usedSp = SP.filter(sp => sport.some(o => o[sp]));
    const totMin = sport.reduce((t, o) => t + Object.values(o).reduce((a, b) => a + b, 0), 0);
    // food: per bucket, eaten and target (average per logged day in weekly buckets)
    const food = B.map(b => { let e = 0, t = 0, n = 0; for (const d of datesIn(b)) { const day = F.log[d]; if (!day || !((day.m || []).length || (day.p || []).length)) continue; const tg = targets(sessionsOn(d)); const ea = eaten(day); e += ea.kcal; t += tg?.kcal || 0; n++; } return {e: n ? e / n : 0, t: n ? t / n : 0, n}; });
    const logged = [], dayRows = [];
    for (const b of B) for (const d of datesIn(b)) { const day = F.log[d]; if (day && ((day.m || []).length || (day.p || []).length)) { const tg = targets(sessionsOn(d)), ea = eaten(day), ss = sessionsOn(d).filter(x => x.status === 'planned' || x.status === 'done'); logged.push(d); dayRows.push({d, ea, tg, train: ss.length > 0}); } }
    const avg = (rows, f) => rows.length ? rows.reduce((t, r) => t + f(r), 0) / rows.length : 0;
    const prevMin = acts.filter(a => { const d = a.start.slice(0, 10), s = ymd(addDays(parseYmd(todayStr()), -2 * period + 1)), e = ymd(addDays(parseYmd(todayStr()), -period)); return d >= s && d <= e; }).reduce((t, a) => t + a.min, 0);
    const protHit = dayRows.filter(r => r.tg && r.ea.p >= r.tg.p * 0.9).length;
    let h = `<main class="screen stats-screen">${head('stats', L('Анализ', 'Insights'), L(`последние ${period} дней`, `last ${period} days`))}
      <div class="seg" role="group" style="margin:4px 0 14px">${[7, 30, 90].map(p => `<button data-a="food-period" data-p="${p}" aria-pressed="${period === p}">${p} ${L('дней', 'days')}</button>`).join('')}</div>`;
    // KPI row: three stat tiles
    const dWeek = period / 7, delta = prevMin ? Math.round((totMin - prevMin) / prevMin * 100) : null;
    h += `<div class="kpis">
      <div class="kpi"><span class="muted">${L('Тренировки', 'Training')}</span><b>${TrainApp.fHours(totMin / dWeek)}</b><span class="muted">${L('в неделю', 'a week')}${delta != null ? ` · <span class="${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '+' : ''}${delta}%</span>` : ''}</span></div>
      <div class="kpi"><span class="muted">${L('Калории', 'Calories')}</span><b>${dayRows.length ? Math.round(avg(dayRows, r => r.ea.kcal) / Math.max(1, avg(dayRows, r => r.tg?.kcal || 0)) * 100) + '%' : '—'}</b><span class="muted">${L('нормы в среднем', 'of target, avg')}</span></div>
      <div class="kpi"><span class="muted">${L('Белок', 'Protein')}</span><b>${dayRows.length ? `${protHit}/${dayRows.length}` : '—'}</b><span class="muted">${L('дней в норме', 'days on target')}</span></div></div>`;
    // load growth: hours per week for 8 weeks against the ceiling of rule 71 (+20% on the 4 weeks before; C, convention)
    {
      const mon = mondayOf(parseYmd(todayStr())), W = [];
      for (let i = 7; i >= 0; i--) { const a = ymd(addDays(mon, -7 * i)), b = ymd(addDays(mon, -7 * i + 6)); W.push({a, h: acts.filter(x => { const d = x.start.slice(0, 10); return d >= a && d <= b; }).reduce((t, x) => t + x.min, 0) / 60}); }
      const prev = W.slice(3, 7).map(w => w.h), base = prev.reduce((a, b) => a + b, 0) / 4, cur = W[7].h, ceil = base * 1.2;
      const lx = Math.max(1, ...W.map(w => w.h), ceil) * 1.12, pct = base ? Math.round((cur / base - 1) * 100) : null;
      const verdict = !base ? L('Мало истории за прошлые 4 недели — сравнивать не с чем.', 'Too little history in the last 4 weeks to compare.')
        : cur > ceil ? L(`Эта неделя: ${pct > 0 ? '+' : ''}${pct}% к среднему за 4 недели — выше правила (+10–20%). Риск перегрузки растёт.`, `This week: ${pct > 0 ? '+' : ''}${pct}% on the 4-week average — above the rule (+10–20%). Overload risk goes up.`)
        : pct < -30 ? L(`Эта неделя: ${pct}% к среднему за 4 недели (неделя ещё идёт). Возвращаясь, добавляй не больше 10–20% в неделю.`, `This week: ${pct}% on the 4-week average (the week isn’t over). Coming back, add no more than 10–20% a week.`)
        : L(`Эта неделя: ${pct > 0 ? '+' : ''}${pct}% к среднему за 4 недели — в пределах правила.`, `This week: ${pct > 0 ? '+' : ''}${pct}% on the 4-week average — within the rule.`);
      h += `<section class="card chart"><div class="chart-h"><b>${L('Рост нагрузки', 'Load growth')}</b><span class="muted">${L('часы в неделю · 8 недель', 'hours a week · 8 weeks')}</span></div>
        <div class="legend"><span><i style="background:var(--accent)"></i>${L('Часы', 'Hours')}</span><span><i class="tick"></i>${L('Потолок: +20% к 4 неделям', 'Ceiling: +20% on 4 weeks')}</span></div>
        <div class="bars" style="--n:8">${W.map((w, i) => `<div class="bcol"><span class="bone${i === 7 && base && w.h > ceil ? ' over' : ''}" style="height:${(w.h / lx * 100).toFixed(1)}%;${i < 7 ? 'opacity:.55' : ''}"></span>${i === 7 && base ? `<span class="btick" style="bottom:${(ceil / lx * 100).toFixed(1)}%"></span>` : ''}</div>`).join('')}</div>
        <div class="xax" style="--n:8">${W.map(w => `<span>${parseYmd(w.a).getDate()}</span>`).join('')}</div>
        <p class="readout">${verdict}</p>
        <details class="tview"><summary>${L('Таблицей', 'As a table')}</summary><table><tr><th>${L('Неделя с', 'Week of')}</th><th>${L('Часы', 'Hours')}</th></tr>${W.map(w => `<tr><td>${esc(parseYmd(w.a).toLocaleDateString(L('ru-RU', 'en-GB'), {day: 'numeric', month: 'short'}))}</td><td>${w.h.toFixed(1)}</td></tr>`).join('')}</table></details></section>`;
    }
    // training volume, stacked by sport
    const mx = Math.max(1, ...sport.map(o => Object.values(o).reduce((a, b) => a + b, 0)));
    h += `<section class="card chart"><div class="chart-h"><b>${L('Объём тренировок', 'Training volume')}</b><span class="muted">${period <= 30 ? L('минуты в день', 'minutes a day') : L('часы в неделю', 'hours a week')}</span></div>
      ${usedSp.length ? `<div class="legend">${usedSp.map(sp => `<span><i style="background:var(--${sp})"></i>${esc(L(TrainApp.SPORTS[sp][0], TrainApp.SPORTS[sp][1]))}</span>`).join('')}</div>` : ''}
      <div class="bars" style="--n:${B.length}">${B.map((b, i) => { const o = sport[i], tot = Object.values(o).reduce((a, c) => a + c, 0); return `<button class="bcol${pick === 'tr' + i ? ' on' : ''}" data-a="food-pick" data-k="tr${i}" aria-label="${esc(b.long)}: ${tot} ${L('мин', 'min')}"><span class="bstack" style="height:${(tot / mx * 100).toFixed(1)}%">${usedSp.filter(sp => o[sp]).map(sp => `<i style="flex:${o[sp]};background:var(--${sp})"></i>`).join('')}</span></button>`; }).join('')}</div>
      <div class="xax" style="--n:${B.length}">${B.map((b, i) => `<span>${period === 30 && i % 5 && i !== B.length - 1 ? '' : esc(b.label)}</span>`).join('')}</div>
      ${pick?.startsWith('tr') ? (() => { const i = +pick.slice(2), o = sport[i]; return `<p class="readout"><b>${esc(B[i].long)}</b> · ${Object.keys(o).length ? usedSp.filter(sp => o[sp]).map(sp => `${esc(L(TrainApp.SPORTS[sp][0], TrainApp.SPORTS[sp][1]))} ${fDur(o[sp])}`).join(', ') : L('отдых', 'rest')}</p>`; })() : `<p class="readout muted">${L('Нажми на столбик — покажу детали', 'Tap a bar for details')}</p>`}
      <details class="tview"><summary>${L('Таблицей', 'As a table')}</summary><table><tr><th></th>${usedSp.map(sp => `<th>${esc(L(TrainApp.SPORTS[sp][0], TrainApp.SPORTS[sp][1]))}</th>`).join('')}</tr>${B.map((b, i) => `<tr><td>${esc(b.long)}</td>${usedSp.map(sp => `<td>${sport[i][sp] || 0}</td>`).join('')}</tr>`).join('')}</table></details></section>`;
    // calories against the target
    if (F.weight) {
      const fx = Math.max(1, ...food.map(f => Math.max(f.e, f.t))) * 1.12;
      h += `<section class="card chart"><div class="chart-h"><b>${L('Калории и норма', 'Calories vs target')}</b><span class="muted">${period <= 30 ? L('ккал в день', 'kcal a day') : L('в среднем за день недели', 'daily average per week')}</span></div>
        <div class="legend"><span><i style="background:var(--accent)"></i>${L('Съедено', 'Eaten')}</span><span><i class="tick"></i>${L('Норма', 'Target')}</span></div>
        <div class="bars" style="--n:${B.length}">${B.map((b, i) => { const f = food[i]; return `<button class="bcol${pick === 'kc' + i ? ' on' : ''}" data-a="food-pick" data-k="kc${i}" aria-label="${esc(b.long)}: ${fmt(f.e)} / ${fmt(f.t)}">${f.n ? `<span class="bone${f.e > f.t * 1.1 ? ' over' : ''}" style="height:${(f.e / fx * 100).toFixed(1)}%"></span><span class="btick" style="bottom:${(f.t / fx * 100).toFixed(1)}%"></span>` : ''}</button>`; }).join('')}</div>
        <div class="xax" style="--n:${B.length}">${B.map((b, i) => `<span>${period === 30 && i % 5 && i !== B.length - 1 ? '' : esc(b.label)}</span>`).join('')}</div>
        ${pick?.startsWith('kc') ? (() => { const i = +pick.slice(2), f = food[i]; return `<p class="readout"><b>${esc(B[i].long)}</b> · ${f.n ? L(`${fmt(f.e)} из ${fmt(f.t)} ккал`, `${fmt(f.e)} of ${fmt(f.t)} kcal`) : L('нет записей', 'nothing logged')}</p>`; })() : `<p class="readout muted">${dayRows.length ? L(`Записано ${dayRows.length} из ${period} дней`, `${dayRows.length} of ${period} days logged`) : L('Пока нет записей за период', 'Nothing logged in this period')}</p>`}
        <details class="tview"><summary>${L('Таблицей', 'As a table')}</summary><table><tr><th></th><th>${L('Съедено', 'Eaten')}</th><th>${L('Норма', 'Target')}</th></tr>${B.map((b, i) => `<tr><td>${esc(b.long)}</td><td>${food[i].n ? fmt(food[i].e) : '—'}</td><td>${food[i].n ? fmt(food[i].t) : '—'}</td></tr>`).join('')}</table></details></section>`;
      // macros: averages against the average target, a meter list
      if (dayRows.length) {
        h += `<section class="card"><div class="chart-h"><b>${L('БЖУ в среднем', 'Macros, average')}</b><span class="muted">${L('на записанный день', 'per logged day')}</span></div><div class="mlist">${MAC().map(([k, n, hue]) => meter(n, avg(dayRows, r => r.ea[k]), Math.round(avg(dayRows, r => r.tg?.[k] || 0)), hue, L(' г', ' g'))).join('')}</div></section>`;
        // training days against rest days
        const tr = dayRows.filter(r => r.train), rs = dayRows.filter(r => !r.train);
        const cell = (rows, label) => rows.length ? `<div class="cmp"><span class="muted">${label} · ${rows.length}</span><b>${fmt(avg(rows, r => r.ea.kcal))}</b><span class="muted">${L('из', 'of')} ${fmt(avg(rows, r => r.tg?.kcal || 0))} ${L('ккал', 'kcal')}</span><span class="muted">${L('углеводы', 'carbs')} ${fmt(avg(rows, r => r.ea.c))} / ${fmt(avg(rows, r => r.tg?.c || 0))} ${L('г', 'g')}</span></div>` : `<div class="cmp"><span class="muted">${label}</span><b>—</b></div>`;
        h += `<section class="card"><div class="chart-h"><b>${L('Тренировка и отдых', 'Training vs rest days')}</b><span class="muted">${L('в среднем', 'average')}</span></div><div class="cmps">${cell(tr, L('Дни тренировок', 'Training days'))}${cell(rs, L('Дни отдыха', 'Rest days'))}</div>
          <p class="hint" style="margin:8px 0 0">${tr.length && avg(tr, r => r.ea.c) < avg(tr, r => r.tg?.c || 0) * 0.8 ? L('В дни тренировок углеводов заметно меньше нормы — это бьёт по качеству длинных и тяжёлых тренировок.', 'Carbs run well under target on training days — that costs long and hard sessions.') : L('Углеводы под нагрузку: в тренировочные дни норма выше.', 'Carbs follow the load: training days carry a higher target.')}</p></section>`;
      }
    } else h += `<section class="card"><label class="field">${L('Вес, кг — и появится аналитика по еде', 'Weight, kg — to unlock food insights')}<input data-food="weight" type="number" inputmode="decimal" min="35" max="200" step="0.5" placeholder="75"></label></section>`;
    return h + '</main>';
  }
  function settings() {
    if (!on()) return '';
    const D = DAYS();
    return `<div class="section-title">${L('Питание и добавки', 'Food and supplements')} <span class="muted" style="text-transform:none;letter-spacing:0">· ${L('только у тебя', 'only for you')}</span></div>
      <div class="wiz-row"><label class="field">${L('Вес, кг', 'Weight, kg')}<input data-food="weight" type="number" inputmode="decimal" min="35" max="200" step="0.5" value="${esc(F.weight || '')}" placeholder="75"></label>
        <label class="field">${L('Пол', 'Sex')}<select data-food="sex"><option value="">—</option><option value="m"${F.sex === 'm' ? ' selected' : ''}>${L('мужской', 'male')}</option><option value="f"${F.sex === 'f' ? ' selected' : ''}>${L('женский', 'female')}</option></select></label></div>
      <div class="wiz-row"><label class="field">${L('Рост, см', 'Height, cm')}<input data-food="height" type="number" inputmode="numeric" min="130" max="220" step="1" value="${esc(F.height || '')}" placeholder="178"></label>
        <label class="field">${L('Год рождения', 'Birth year')}<input data-food="born" type="number" inputmode="numeric" min="1930" max="2012" step="1" value="${esc(F.born || '')}" placeholder="1990"></label></div>
      <div class="wiz-row"><label class="field">${L('День без тренировок', 'A day without training')}<select data-food="pal">${[[1.3, L('удалёнка, мало хожу', 'remote, few steps')], [1.4, L('в основном сижу', 'mostly sitting')], [1.55, L('много хожу', 'walk a lot')], [1.7, L('весь день на ногах', 'on my feet all day')]].map(([v, n]) => `<option value="${v}"${(F.pal || 1.4) === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <div class="list">${F.supps.map((x, i) => `<div class="row"><span class="t"><b>${esc(x.name)}${x.dose ? ' · ' + esc(x.dose) : ''}</b><span>${x.days ? x.days.map(d => D[d]).join(', ') : L('каждый день', 'every day')}</span></span><button class="nav-btn" data-a="food-s-del" data-i="${i}" style="color:var(--danger)">${L('Убрать', 'Remove')}</button></div>`).join('')}</div>
      <form id="suppForm" class="wiz-row" style="padding-top:8px"><label class="field">${L('Добавка', 'Supplement')}<input id="suppName" placeholder="${L('Омега-3', 'Omega-3')}" maxlength="30" required></label><label class="field">${L('Доза', 'Dose')}<input id="suppDose" placeholder="1 г" maxlength="30"></label></form>
      <div class="stack"><button class="btn quiet" type="submit" form="suppForm">${L('Добавить', 'Add')}</button></div>`;
  }
  // The morning message: the day's supplements.
  function briefLine(dow) {
    if (!F.supps.length || !on()) return '';
    const sp = suppsFor(dow).map(x => x.name);
    return sp.length ? L(' · Добавки: ', ' · Supplements: ') + sp.join(', ') : '';
  }
  // Clicks and inputs; true when handled.
  function click(a, el) {
    if (a === 'food-p') { day(curDay()).p.push(+el.dataset.g); save(); return true; }
    if (a === 'food-p-undo') { day(curDay()).p.pop(); save(); return true; }
    if (a === 'food-s') { const d = day(curDay()), id = el.dataset.id; if (d.s[id]) delete d.s[id]; else d.s[id] = true; save(); return true; }
    if (a === 'food-tab') { TrainApp.view.v = ['today', 'food', 'stats', 'climb'].includes(el.dataset.v) ? el.dataset.v : 'week'; vd = null; pick = null; render(); fabRender(); window.scrollTo(0, 0); if (TrainApp.view.v === 'climb') clScroll(); return true; }
    if (a === 'food-goto') { vd = el.dataset.d === todayStr() ? null : el.dataset.d; render(); return true; }
    if (a === 'food-period') { period = +el.dataset.p; pick = null; render(); return true; }
    if (a === 'food-pick') { pick = pick === el.dataset.k ? null : el.dataset.k; render(); return true; }
    if (a === 'food-day') { const n = ymd(addDays(parseYmd(curDay()), +el.dataset.d)); vd = n >= todayStr() ? null : n; render(); return true; }
    if (a === 'food-ai') { const c = lastCtx[el.dataset.k]; if (c) { delete F.ai?.[c.date + ':' + el.dataset.k]; aiDay(el.dataset.k, c); } return true; }
    if (a === 'food-rep') {
      const m = frequent(8)[+el.dataset.i]; if (!m) return true;
      const date = curDay();
      day(date).m.push({...m, at: date === todayStr() ? Date.now() : parseYmd(date).getTime() + 13 * 3600e3, src: 'repeat'});
      fabOpen = false; fabRender(); save();
      toast(L(`+${m.kcal} ккал · ${m.name}`, `+${m.kcal} kcal · ${m.name}`)); return true;
    }
    if (a === 'food-fab') { if (busy.on && !fabOpen) return true; fabOpen = !fabOpen; fabRender(); return true; } // no auto-focus: the keyboard would cover the photo tiles
    if (a === 'food-m-del') { day(curDay()).m.splice(+el.dataset.i, 1); edit = null; save(); return true; }
    if (a === 'food-m-edit') { const i = +el.dataset.i, date = curDay(); edit = edit && edit.date === date && edit.i === i ? null : {date, i}; render(); if (edit) setTimeout(() => document.querySelector('.fedit')?.scrollIntoView({block: 'nearest', behavior: 'smooth'}), 30); return true; }
    if (a === 'food-it-del') { const m = mealOf(); if (m) { m.items.splice(+el.dataset.j, 1); if (!m.items.length) { F.log[edit.date].m.splice(edit.i, 1); edit = null; } else { m.fixed = true; retotal(m); } save(); } return true; }
    if (a === 'cl-grade') { climbDay(todayStr()); F.climb.g = el.dataset.g; save(); clScroll(); return true; }
    if (a === 'cl-log') { const l = climbDay(todayStr()); l.push({g: F.climb.g || '6a', ok: el.dataset.ok === '1', at: Date.now()}); save(); clScroll(); return true; }
    if (a === 'cl-del') { const l = climbDay(todayStr()); l.splice(+el.dataset.i, 1); save(); return true; }
    if (a === 'food-s-del') { F.supps.splice(+el.dataset.i, 1); save(); return true; }
    return false;
  }
  function change(el) {
    if (el.dataset?.food === 'photo' && el.files?.[0]) { shrink(el.files[0]).then(image => estimate({image})).catch(() => toast(L('Не открылось фото', 'Couldn’t open the photo'))); el.value = ''; return true; }
    if (el.dataset?.food === 'it-g') {
      const m = mealOf(), x = m?.items?.[+el.dataset.j], g = Math.max(0, Math.min(3000, Math.round(+el.value || 0)));
      if (!x || g === x.grams) return true;
      const k = x.grams > 0 ? g / x.grams : 0, r = v => Math.round(v * k);
      Object.assign(x, {grams: g, kcal: r(x.kcal), p: r(x.p), f: r(x.f), c: r(x.c)}); m.fixed = true; retotal(m); save(); return true;
    }
    const k = el.dataset?.food, n = +String(el.value).replace(',', '.');
    if (['sex', 'height', 'born', 'pal'].includes(k)) F.cal = null;
    if (k === 'sex') { F.sex = ['m', 'f'].includes(el.value) ? el.value : null; save(); return true; }
    if (k === 'height') { F.height = n >= 130 && n <= 220 ? Math.round(n) : null; save(); return true; }
    if (k === 'born') { F.born = n >= 1930 && n <= 2012 ? Math.round(n) : null; save(); return true; }
    if (k === 'pal') { F.pal = PALS.includes(n) ? n : 1.4; save(); return true; }
    if (k !== 'weight') return false;
    // every weigh-in is kept by date: the series a later version calibrates the day's target from (weight trend + intake)
    const v = Math.round(n * 10) / 10; F.weight = v >= 35 && v <= 200 ? v : null;
    if (F.weight) { F.wlog = F.wlog || {}; F.wlog[todayStr()] = F.weight; calibrate(true); }
    save(); return true;
  }
  document.addEventListener('submit', ev => {
    if (ev.target.id === 'foodFix') { ev.preventDefault(); const t = (ev.target.querySelector('input')?.value || '').trim(); if (t) fixMeal(t); return; }
    if (ev.target.id === 'foodText') { ev.preventDefault(); const t = (ev.target.querySelector('input')?.value || '').trim(); if (t) estimate({text: t}); return; }
    if (ev.target.id !== 'suppForm') return;
    ev.preventDefault();
    const name = ($('#suppName').value || '').trim(); if (!name) return;
    F.supps.push({id: 's' + Date.now().toString(36), name: name.slice(0, 30), dose: ($('#suppDose').value || '').trim().slice(0, 30), days: null});
    save();
  });
  const css = document.createElement('style');
  css.textContent = `.food-fab{position:fixed;right:max(16px,env(safe-area-inset-right,0px));bottom:calc(var(--tab, 64px) + 16px + env(safe-area-inset-bottom,0px));z-index:6;display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.food-fab-btn{min-height:52px;min-width:52px;padding:0 18px;border-radius:26px;background:var(--accent);color:var(--bg);font-weight:600;font-size:16px;box-shadow:0 6px 20px rgba(0,0,0,.25)}
.food-fab-btn.close{background:var(--danger);color:#fff}
.food-ph{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.food-fab.open{inset:0;right:0;bottom:0;z-index:25;display:block}
.food-scrim{position:absolute;inset:0;background:rgba(0,0,0,.45);animation:fsfade .18s ease-out}
.food-sheet{position:absolute;left:0;right:0;bottom:0;margin:0 auto;max-width:680px;background:var(--bg);border-radius:20px 20px 0 0;padding:14px max(20px,env(safe-area-inset-right,0px)) calc(20px + env(safe-area-inset-bottom,0px)) max(20px,env(safe-area-inset-left,0px));display:flex;flex-direction:column;gap:12px;max-height:85vh;overflow-y:auto;animation:fsup .22s cubic-bezier(.2,.8,.2,1)}
@keyframes fsup{from{transform:translateY(24px);opacity:.6}}@keyframes fsfade{from{opacity:0}}
@media (prefers-reduced-motion:reduce){.food-sheet,.food-scrim{animation:none}}
.fs-head{display:flex;justify-content:space-between;align-items:center}.fs-head b{font-size:20px;font-weight:700}
.fs-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.fs-tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:104px;border-radius:16px;background:var(--fill);color:var(--ink);font-size:16px;font-weight:600;cursor:pointer}
.fs-tile.primary{background:var(--accent);color:var(--bg)}
.fs-text{display:flex;gap:8px;align-items:center}
.fs-text input{flex:1;min-width:0;border:0;background:var(--fill);border-radius:14px;padding:13px 16px;font:inherit;font-size:17px;min-height:50px;outline:none;color:var(--ink)}
.fs-text input:focus{box-shadow:0 0 0 2px var(--accent)}
.fs-hint{font-size:14px;margin:-4px 2px 0}
.fs-sub{font-size:13px;text-transform:uppercase;letter-spacing:.04em;margin-top:4px}
.fs-rep{display:flex;flex-direction:column;border-top:1px solid var(--line)}
.fs-rep-row{display:flex;align-items:center;gap:12px;min-height:52px;padding:8px 2px;border-bottom:1px solid var(--line);text-align:left;background:none;color:var(--ink);font-size:16px}
.fs-rep-n{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fs-plus{width:30px;height:30px;border-radius:15px;display:flex;align-items:center;justify-content:center;background:var(--fill);color:var(--accent);font-size:20px;font-weight:600;flex:none}
.food-fab-btn.busy{display:flex;align-items:center;gap:8px}
.fs-spin{width:16px;height:16px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:fsspin .8s linear infinite}
@keyframes fsspin{to{transform:rotate(360deg)}}
.cl-card{display:flex;flex-direction:column;gap:14px}
.cl-grades{display:flex;gap:6px;overflow-x:auto;padding:2px;scrollbar-width:none;scroll-snap-type:x proximity}
.cl-grades::-webkit-scrollbar{display:none}
.cl-g{flex:none;min-width:48px;height:44px;border-radius:12px;background:var(--fill);color:var(--ink);font-weight:600;font-size:16px;scroll-snap-align:center}
.cl-g.on{background:var(--climb,var(--accent));color:var(--bg)}
.cl-acts{display:grid;grid-template-columns:1.4fr 1fr;gap:10px}
.cl-btn{min-height:64px;border-radius:16px;font-size:18px;font-weight:700}
.cl-btn.ok{background:var(--accent);color:var(--bg)}
.cl-btn.no{background:var(--fill);color:var(--ink)}
.cl-list{display:flex;flex-wrap:wrap;gap:6px}
.cl-chip{display:inline-flex;align-items:center;gap:4px;padding:6px 4px 6px 10px;border-radius:10px;font-size:15px;font-weight:600;background:var(--fill)}
.cl-chip.ok{color:var(--accent)}.cl-chip.no{color:var(--muted)}
.cl-chip button{width:26px;height:26px;border-radius:13px;color:var(--muted);font-size:17px;background:none}
.food-fab-panel{background:var(--bg);border:1px solid var(--line);border-radius:16px;padding:12px;display:flex;flex-direction:column;gap:8px;width:min(320px,calc(100vw - 32px));box-shadow:0 10px 30px rgba(0,0,0,.3)}
.tabs3{display:grid;grid-template-columns:repeat(var(--n,4),1fr);background:var(--fill);border-radius:12px;padding:3px;margin:6px 0 4px}
.tabs3 button{min-height:36px;border-radius:9px;font-size:15px;font-weight:600;color:var(--ink-2)}
.tabs3 button[aria-selected="true"]{background:var(--bg);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.arc{display:block;overflow:visible}
.arc path{fill:none;stroke-width:9;stroke-linecap:round}
.arc-tr{stroke:color-mix(in srgb,var(--accent) 18%,var(--fill))}
.arc-fg{stroke:var(--accent);transition:stroke-dasharray .4s}
.arc-fg.over{stroke:var(--warn)}
.food-row .arc{flex:none}
.food-row .arc path{stroke-width:14}
.fh{padding:18px 16px 14px}
.fh-arc{position:relative;width:240px;margin:0 auto}
.fh-num{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:center;line-height:1.1}
.fh-num b{font-size:48px;font-weight:700;letter-spacing:-.02em}
.fh-num span{font-size:14px;margin-top:2px}
.fh-left{text-align:center;margin:10px 0 14px;font-weight:600;color:var(--accent)}
.fh-left.over{color:var(--warn)}
.mlist{display:flex;flex-direction:column;gap:12px}
.mrow{display:grid;grid-template-columns:96px 1fr 104px;gap:10px;align-items:center;font-size:15px}
.mrow-n{display:flex;align-items:center;gap:8px}
.mrow-n i{width:8px;height:8px;border-radius:50%;flex:none}
.mrow-b{height:8px;border-radius:4px;background:color-mix(in srgb,var(--h) 18%,var(--fill));overflow:hidden}
.mrow-b i{display:block;height:100%;border-radius:4px;background:var(--h);transition:width .4s}
.mrow-b i.over{background:var(--warn)}
.mrow-v{text-align:right;font-variant-numeric:tabular-nums}
.mrow-v .muted{font-size:13px}
.fh-why{margin:12px 0 0}
.ffuel-h{display:flex;flex-direction:column;gap:2px;margin-bottom:6px}
.ffuel-h b{font-size:17px}
.ffuel-l{display:grid;grid-template-columns:84px 1fr;gap:10px;padding:8px 0;border-top:1px solid var(--line);font-size:14px}
.ffuel-l span{font-weight:600}
.ffuel-l p{margin:0;color:var(--ink-2)}
.dstrip{display:flex;gap:6px;overflow-x:auto;padding:2px 0 10px;scrollbar-width:none}
.dstrip::-webkit-scrollbar{display:none}
.dchip{flex:none;width:48px;display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 0 7px;border-radius:12px;background:var(--fill);font-size:12px;color:var(--ink-2)}
.dchip b{font-size:17px;color:var(--ink)}
.dchip i{width:26px;height:3px;border-radius:2px;background:var(--bg);overflow:hidden;margin-top:3px}
.dchip i em{display:block;height:100%;background:var(--accent)}
.dchip[aria-selected="true"]{background:var(--ink);color:var(--bg)}
.dchip[aria-selected="true"] b{color:var(--bg)}
.dchip[aria-selected="true"] i{background:color-mix(in srgb,var(--bg) 30%,transparent)}
.flog .frow{display:grid;grid-template-columns:44px 1fr auto 28px;gap:10px;align-items:center}
.frow-t{font-size:13px;font-variant-numeric:tabular-nums}
.frow .t span{white-space:normal}
.frow .v span{font-size:12px}
.frow-x{min-height:28px;padding:0;color:var(--muted);justify-content:center}
.frow-e{display:flex;flex-direction:column;align-items:flex-start;text-align:left;min-width:0;background:none;padding:0;color:inherit;font:inherit}
.frow.on{background:var(--fill)}
.fedit{padding:10px 12px 12px;border-top:1px solid var(--line, color-mix(in srgb,var(--ink) 8%,transparent));background:var(--fill)}
.fedit-items{display:flex;flex-direction:column;gap:8px;margin-bottom:10px}
.fedit-it{display:grid;grid-template-columns:1fr auto 28px;gap:8px;align-items:center}
.fedit-n{display:flex;flex-direction:column;font-size:15px}.fedit-n .muted{font-size:12px}
.fedit-g{display:flex;align-items:center;gap:4px}.fedit-g input{width:72px;text-align:right;min-height:40px}
.fedit-fix{display:flex;gap:8px}.fedit-fix input{flex:1;min-width:0;min-height:44px}
.flog-empty{display:flex;flex-direction:column;gap:4px;padding:18px;border:1.5px dashed var(--line);border-radius:14px;text-align:center}
.stats-screen{padding-bottom:60px}
.today-screen{padding-bottom:120px}.tday-eyebrow{font-size:13px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px}
.tday-res{border:1.5px solid color-mix(in srgb,var(--accent) 40%,transparent)}.tday-verdict{display:block;font-size:18px;margin-bottom:6px}
.tday-mark{width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;flex:none}.tday-mark.ok{background:var(--accent);color:var(--accent-ink)}.tday-mark.miss{background:var(--bg);color:var(--muted)}
.tday-res .row{gap:10px}.tday-bed{margin:10px 0 0}
.tday-big{display:flex;align-items:baseline;gap:10px;margin-bottom:12px}.tday-big b{font-size:40px;letter-spacing:-.02em}
.tday-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}.tday-stats>div{background:var(--bg);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:2px;font-size:12px}
.tday-stats b{font-size:20px}.tday-stats .up{color:var(--accent)}.tday-stats .down{color:var(--warn)}
.tday-warn{margin:12px 0 0;font-size:14px;color:var(--warn)}.tday-plan .btn.link,.tday-food .btn.link{margin-top:6px;justify-content:flex-start;padding-left:0}
.tday-later{text-align:center;margin:16px 0}
.tday-ai{font-size:15px;line-height:1.45;margin:0 0 10px;color:var(--ink-2)}.tday-ai-r{color:var(--muted);font-size:14px;padding:0 4px;min-height:0}
.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:4px}
.kpi{background:var(--fill);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:2px;font-size:12px;min-width:0}
.kpi b{font-size:24px;line-height:1.2}
.kpi .up{color:var(--accent)}
.kpi .down{color:var(--warn)}
.chart{padding:14px 14px 10px}
.chart-h{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:8px}
.chart-h .muted{font-size:12px}
.legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--ink-2);margin-bottom:10px}
.legend span{display:flex;align-items:center;gap:6px}
.legend i{width:10px;height:10px;border-radius:3px}
.legend i.tick{height:2px;width:12px;background:var(--ink);border-radius:1px}
.bars{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:2px;height:132px;align-items:end;border-bottom:1px solid var(--line)}
.bcol{position:relative;height:100%;width:100%;display:flex;align-items:flex-end;justify-content:center;padding:0 1px;min-width:0;min-height:0;border-radius:0}
.bcol.on{background:color-mix(in srgb,var(--ink) 6%,transparent);border-radius:6px 6px 0 0}
.bstack{display:flex;flex-direction:column-reverse;gap:2px;flex:0 0 auto;width:min(26px,100%);border-radius:4px 4px 0 0;overflow:hidden}
.bstack i{display:block;min-height:2px}
.bone{flex:0 0 auto;width:min(26px,100%);background:var(--accent);border-radius:4px 4px 0 0}
.bone.over{background:var(--warn)}
.btick{position:absolute;left:12%;right:12%;height:2px;background:var(--ink);opacity:.7;border-radius:1px}
.xax{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:2px;font-size:11px;color:var(--muted);text-align:center;margin-top:4px;font-variant-numeric:tabular-nums}
.readout{font-size:13px;margin:10px 0 0;min-height:18px}
.tview{margin-top:8px;font-size:13px}
.tview summary{color:var(--muted);cursor:pointer}
.tview table{width:100%;border-collapse:collapse;margin-top:6px;font-variant-numeric:tabular-nums}
.tview th,.tview td{text-align:right;padding:4px 6px;border-bottom:1px solid var(--line)}
.tview th:first-child,.tview td:first-child{text-align:left}
.cmps{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.cmp{background:var(--bg);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:2px;font-size:12px}
.cmp b{font-size:22px}
.food-fab.low{bottom:calc(20px + env(safe-area-inset-bottom,0px))}
.food-wr{display:flex;flex-direction:column;gap:10px;width:100%;text-align:left;padding:14px 16px}.wr-h{display:flex;justify-content:space-between;align-items:center}.wr-l{display:grid;grid-template-columns:76px 1fr 112px;gap:10px;align-items:center;font-size:14px}.wr-v{text-align:right;font-variant-numeric:tabular-nums}.wr-v .muted{font-size:12px}
.food-row{gap:10px}
.food-row>span:nth-child(2){flex:1}
.fuel-l{display:grid;grid-template-columns:84px 1fr;gap:8px;padding:6px 0;border-top:1px solid var(--line);font-size:14px}
.fuel-l span{font-weight:600}
.fuel-l p{margin:0;color:var(--ink-2)}
.quickp{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:12px 0 4px;font-size:14px}
.quickp .chip{min-height:34px;padding:6px 12px}
.supps{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.supp{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:var(--fill);text-align:left}
.supp>span:last-child{display:flex;flex-direction:column;font-size:14px}
.supp .muted{font-size:12px}
.supp-ck{width:24px;height:24px;border-radius:50%;border:2px solid var(--line);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;flex:none}
.supp[aria-pressed="true"] .supp-ck{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.rep-h{font-size:13px}.rep{display:flex;flex-wrap:wrap;gap:6px;max-height:132px;overflow:auto}.rep .chip{min-height:34px;padding:6px 12px;font-size:14px}.rep .chip .muted{font-size:12px}
.food-text{display:flex;gap:6px}
.food-text input{flex:1;min-width:0}
.food-text .btn{width:auto;padding:0 16px}`;
  document.head.appendChild(css);
  // A floating «Log a meal» button, bottom right above the command bar: camera, or a line of text.
  const fab = document.createElement('div');
  fab.className = 'food-fab'; fab.hidden = true;
  document.body.appendChild(fab);
  let fabOpen = false;
  // The meals eaten most often over 30 days (by name), most recent copy of each — for «Повторить».
  // In a workout's report: carbs eaten in the 3 h before it and during it, against the fuel rules
  // (106: 30–60 g an hour from ~75 min, up to 90 past 2.5 h; a carb meal 2–3 h before). Only meals with a time count.
  function workoutFuel(S, base) {
    if (!on()) return '';
    const startS = String(S?.start || base?.start || ''); if (!startS) return '';
    const t0 = new Date(startS.replace(' ', 'T')).getTime(), dur = (S?.dur || (base?.min || 0) * 60) * 1000; if (!t0 || !dur) return '';
    const date = startS.slice(0, 10), meals = [...(F.log[date]?.m || []), ...(F.log[ymd(addDays(parseYmd(date), -1))]?.m || [])];
    const before = meals.filter(m => m.at >= t0 - 3 * 3600e3 && m.at < t0), during = meals.filter(m => m.at >= t0 && m.at <= t0 + dur);
    const cb = before.reduce((a, m) => a + (m.c || 0), 0), cd = during.reduce((a, m) => a + (m.c || 0), 0), min = dur / 6e4;
    if (min < 60 && !before.length && !during.length) return '';
    const hi = min >= 150 ? 90 : 60, h = Math.max(0, min / 60 - 0.5), need = min >= 75 ? [Math.round(30 * h / 5) * 5, Math.round(hi * h / 5) * 5] : null;
    const lines = [L(`До (за 3 ч): ${before.length ? `${fmt(cb)} г углеводов — ${esc(before.map(m => m.name).join(', ').slice(0, 60))}` : 'ничего не записано'}`, `Before (3 h): ${before.length ? `${fmt(cb)} g carbs — ${esc(before.map(m => m.name).join(', ').slice(0, 60))}` : 'nothing logged'}`)];
    if (need) lines.push(L(`Во время: ${fmt(cd)} г из нужных ${need[0]}–${need[1]} г${cd < need[0] ? ' — мало, на длинных это бьёт по второй половине' : ''}`, `During: ${fmt(cd)} g of the ${need[0]}–${need[1]} g needed${cd < need[0] ? ' — too little; on long ones that costs the second half' : ''}`));
    else if (during.length) lines.push(L(`Во время: ${fmt(cd)} г углеводов`, `During: ${fmt(cd)} g carbs`));
    return `<div class="section-title">${L('Питание вокруг тренировки', 'Fuel around it')}</div><ul class="plan-why">${lines.map(l => `<li>${l}</li>`).join('')}</ul>`;
  }
  function frequent(n) {
    const since = ymd(addDays(parseYmd(todayStr()), -30)), by = new Map();
    for (const [d, day] of Object.entries(F.log)) if (d >= since) for (const m of day.m || []) {
      const k = m.name.toLowerCase(), c = by.get(k);
      if (!c) by.set(k, {m, n: 1}); else { c.n++; if (m.at > c.m.at) c.m = m; }
    }
    return [...by.values()].sort((a, b) => b.n - a.n || b.m.at - a.m.at).slice(0, n).map(x => x.m);
  }
  function fabRender() {
    fab.hidden = !on() || !!document.querySelector('.settings') || TrainApp.view.v === 'stats' || TrainApp.view.v === 'climb';
    fab.classList.toggle('low', !!$('#cmd')?.hidden);
    const rep = fabOpen ? frequent(6) : [];
    fab.classList.toggle('open', fabOpen);
    const ico = d => `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const CAM = '<path d="M14.5 4h-5L7.5 6.5H4a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8.5a2 2 0 0 0-2-2h-3.5Z"/><circle cx="12" cy="13" r="3.5"/>';
    const PIC = '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>';
    // The add sheet: a photo is the fast path (two big tiles), a description with grams the precise one (the estimate's
    // error roughly halves with amounts named — knowledge/reports/Расчёт калорий и КБЖУ.md), recent meals one tap.
    fab.innerHTML = fabOpen ? `<div class="food-scrim" data-a="food-fab"></div><div class="food-sheet" role="dialog" aria-label="${L('Добавить еду', 'Add a meal')}">
        <div class="fs-head"><b>${L('Добавить еду', 'Add a meal')}</b><button class="nav-btn strong" data-a="food-fab">${L('Закрыть', 'Close')}</button></div>
        <div class="fs-tiles"><label class="fs-tile primary">${ico(CAM)}<span>${L('Сфоткать', 'Take a photo')}</span><input type="file" accept="image/*" capture="environment" data-food="photo" hidden></label><label class="fs-tile">${ico(PIC)}<span>${L('Из галереи', 'From gallery')}</span><input type="file" accept="image/*" data-food="photo" hidden></label></div>
        <form id="foodText" class="fs-text"><input id="foodTextIn" placeholder="${L('Или опиши: творог 200 г и банан', 'Or describe: 200 g cottage cheese and a banana')}" maxlength="300" enterkeyhint="send" autocomplete="off"><button class="send" type="submit" aria-label="${L('Посчитать', 'Estimate')}">${icon('up')}</button></form>
        <p class="fs-hint muted">${L('С граммами и способом готовки оценка точнее.', 'Grams and how it was cooked make the estimate sharper.')}</p>
        ${rep.length ? `<div class="fs-sub muted">${L('Недавнее — добавить в один тап', 'Recent — add in one tap')}</div><div class="fs-rep">${rep.map((m, i) => `<button class="fs-rep-row" data-a="food-rep" data-i="${i}"><span class="fs-rep-n">${esc(m.name)}</span><span class="muted num">${fmt(m.kcal)} ${L('ккал', 'kcal')}</span><span class="fs-plus" aria-hidden="true">+</span></button>`).join('')}</div>` : ''}
      </div>`
      : `<button class="food-fab-btn${busy.on ? ' busy' : ''}" data-a="food-fab">${busy.on ? `<span class="fs-spin" aria-hidden="true"></span>${L('Считаю…', 'Estimating…')}` : L('+ Еда', '+ Meal')}</button>`;
  }
  // The account (and with it membership) arrives after the first paint: redraw once it does, so the tabs show at launch.
  let wasOn = false, opened = false;
  setInterval(() => {
    if (!pulled && cloud.user && cloud.me) pull();
    if (on() !== wasOn) { wasOn = on(); if (wasOn && !opened && TrainApp.view.v === 'week') { TrainApp.view.v = 'today'; TrainApp.loadWellness?.(); } opened = true; render(); }
    const want = on() && !document.querySelector('.settings') && TrainApp.view.v !== 'stats' && TrainApp.view.v !== 'climb'; if (fab.hidden === want) fabRender();
  }, 400);
  window.TrainFood = {weekRow, screen, tabs, settings, workoutFuel, briefLine, click, change, fabRender, get data() { return F; }, estimate, fixMeal, targets}; // the last three for tests
  render();
})();
