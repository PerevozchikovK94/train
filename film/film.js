// film.js — draws the year film: two fields of colour, and the seam between them is the altitude you rode. Above it the map
// is a one-colour relief that every ride and run is drawn on; each season has its own pair of colours. Two styles.
// Pure drawing on a canvas, no app state: recap.js loads the tracks, plays the film and saves it.
//   const film = TrainFilm.make({year, acts}); await film.prepare(onProgress); film.draw(ctx, t) for t in 0…film.dur.
//   film.setStyle('quiet' | 'bold') at any time: the timing and the map data stay, only the drawing changes.
// acts: [{id, sport: run|bike|hike, start 'YYYY-MM-DD …', km, elev, place, line (encoded polyline), ele [m]}].
// film.stripes and film.routes are the same year as a print: recap.js puts them on a jersey (jersey.js).
// Map: water and town names from OpenFreeMap vector tiles (© OpenMapTiles, © OpenStreetMap), relief computed here
// from Mapzen terrain tiles. Only tile numbers leave the phone, never a track.
(() => {
  const W = 1080, H = 1920, FPS = 30, M = 56;
  const VERB = {bike: 'Ride', run: 'Run', hike: 'Hike'}, SPORTS = ['bike', 'run', 'hike'];
  // Two styles of the same film, the person picks one (film.setStyle). In both the colours change with the season only.
  // A pair: g the ground under the map with i the ride line and r the run line on it, b the block below with t its text;
  // in the bold style e adds stripes along the seam. tones: the twelve months side by side (the last picture, the jersey).
  // quiet: a shaded relief in neutrals, clay for the runs only, the date as the headline, one straight edge as the change.
  // bold: one strong colour against a neutral block, heights as flat layers of cut paper, the distance as the headline, the
  // change in six columns.
  const STYLES = {
    quiet: {
      looks: [
        ['#3C454E', '#F0F1ED', '#EFA27C', '#C6CACA', '#20272E'],
        ['#636A5B', '#F5F5EC', '#F6BC94', '#D7D7CB', '#2A2F24'],
        ['#D2CFC5', '#24251F', '#A5401F', '#6A665C', '#F6F4EC'],
        ['#5E534A', '#F4EFE7', '#F0AE82', '#C2B8AC', '#2B241E'],
      ],
      tones: ['#8D969D', '#6A747D', '#5C6457', '#757C6A', '#969A86', '#BDBAAC', '#D9D6CC', '#C0B7A7', '#9A8B7B', '#766A5E', '#544B45', '#2A2F35'],
      flat: false, columns: 0, change: 0.55, line: {live: 9, thin: 2.8, thick: 4.6, alpha: 0.5}, amp: 110,
      jersey: {paper: '#DCDDDB', text: '#1B1C1E', base: '#2A2F35', line: '#F0F1ED', run: '#EFA27C', trim: '#C6CACA', dots: ['#6A747D', '#969A86', '#D9D6CC']},
    },
    bold: {
      looks: [
        ['#2741B8', '#F3F2EE', '#FFA3B8', '#DCD9D0', '#141B33', ['#8298E0', '#FFA3B8']],
        ['#93A87C', '#12150E', '#6E1733', '#1C2017', '#EEF0E6', ['#C9D3B9', '#4E633F']],
        ['#DE5128', '#1A0D08', '#FFFFFF', '#F0ECE2', '#24130C', ['#A2361A', '#F0A58C']],
        ['#5C1F3B', '#F7EEE7', '#FF9466', '#BDB6AC', '#230F19', ['#9A5C74', '#FF9466']],
      ],
      tones: ['#2741B8', '#8298E0', '#C9D3B9', '#93A87C', '#4E633F', '#F0A58C', '#DE5128', '#A2361A', '#D8CFC4', '#9A5C74', '#5C1F3B', '#16214D'],
      flat: true, columns: 6, change: 0.8, line: {live: 13, thin: 3.4, thick: 6, alpha: 0.62}, amp: 150,
      jersey: {paper: '#DCD9D0', text: '#141B33', base: '#16214D', line: '#F3F2EE', run: '#FFA3B8', trim: '#DE5128', dots: ['#2741B8', '#93A87C', '#DE5128']},
    },
  };
  for (const s of Object.values(STYLES)) s.looks = s.looks.map(([g, i, r, b, t, e = []]) => pair({g, i, r, b, t, e}));
  const SEASON = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 0];
  // d: the shadow colour. Shadows on the relief go to a deep tone of the ground, never to grey — a duotone, not a hillshade.
  // lit: light lines on a dark ground, so the flat layers go darker with height; under dark lines they go lighter.
  function pair(c) { const v = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)), g = v(c.g), i = v(c.i), light = (g[0] * 0.3 + g[1] * 0.59 + g[2] * 0.11) > 140; return {...c, d: `rgb(${g.map((x, k) => Math.round(light ? x * 0.45 + i[k] * 0.55 : x * 0.4)).join()})`, lit: (i[0] * 0.3 + i[1] * 0.59 + i[2] * 0.11) > 140, veil: `rgba(${g.join()},`}; }
  const lum = h => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const wordsOn = h => lum(h) > 0.2 ? '#1E2124' : '#F2F2EE';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const FAM = '"Instrument Sans", -apple-system, "Helvetica Neue", Arial, sans-serif';
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, u) => a + (b - a) * u;
  const ease = u => { u = clamp(u); return u * u * u * (u * (6 * u - 15) + 10); }, out3 = u => 1 - (1 - clamp(u)) ** 3;
  const num = n => Math.round(n).toLocaleString('en-US'), kmText = k => k >= 20 ? num(k) : (Math.round(k * 10) / 10).toString();
  const RAD = Math.PI / 180, EARTH = 40075017;

  /* ---------- geometry ---------- */
  const world = (la, lo) => { const s = Math.sin(clamp(la, -85, 85) * RAD); return [(lo + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]; };
  const latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD, lonOf = x => x * 360 - 180;
  const metres = (a, b) => 111320 * Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * RAD));
  function decode(s) {
    const o = []; let i = 0, la = 0, lo = 0;
    const next = () => { let r = 0, sh = 0, c; do { c = s.charCodeAt(i++) - 63; r |= (c & 31) << sh; sh += 5; } while (c >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < s.length) { la += next(); lo += next(); o.push([la / 1e5, lo / 1e5]); }
    return o;
  }
  // Privacy: places where five or more sessions start or finish are somebody's home or work. Nothing is drawn within
  // 400 m of them (around a centre shifted ~100 m, so the gap doesn't point at the door), nor the first and last 200 m.
  function homes(tracks) {
    const pts = tracks.flatMap(t => [t[0], t.at(-1)]), left = pts.slice(), found = [];
    for (let guard = 0; guard < 12; guard++) {
      let best = null, n = 0;
      for (const p of left) { const c = left.filter(q => metres(p, q) < 250).length; if (c > n) { n = c; best = p; } }
      if (n < 5) break;
      const near = left.filter(q => metres(best, q) < 250), la = near.reduce((t, q) => t + q[0], 0) / near.length, lo = near.reduce((t, q) => t + q[1], 0) / near.length;
      const a = (Math.abs(Math.sin(la * 1e4 + lo * 7e3)) * 1e4) % (2 * Math.PI);
      found.push([la + Math.sin(a) * 0.0009, lo + Math.cos(a) * 0.0009 / Math.cos(la * RAD)]);
      for (const q of near) left.splice(left.indexOf(q), 1);
    }
    return found;
  }
  function hide(pts, zones) { // → the runs of points that may be drawn
    const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + metres(pts[i - 1], pts[i]));
    const T = d.at(-1), runs = []; let cur = [];
    pts.forEach((p, i) => { if (d[i] >= 200 && d[i] <= T - 200 && zones.every(z => metres(p, z) > 400)) cur.push(p); else if (cur.length) { runs.push(cur); cur = []; } });
    if (cur.length) runs.push(cur);
    return runs.filter(r => r.length > 1);
  }
  // Sessions within 120 km of one another (chained) share a sheet; the biggest group is home, the others are trips.
  function sheets(starts) {
    const id = starts.map((_, i) => i), root = i => { while (id[i] !== i) i = id[i]; return i; };
    for (let i = 0; i < starts.length; i++) for (let j = 0; j < i; j++) if (root(i) !== root(j) && metres(starts[i], starts[j]) < 120e3) id[root(i)] = root(j);
    const r = starts.map((_, i) => root(i)), n = {}; for (const x of r) n[x] = (n[x] || 0) + 1;
    const order = [...new Set(r)].sort((a, b) => n[b] - n[a]);
    return r.map(x => order.indexOf(x));
  }

  /* ---------- vector tiles: just the water polygons and the place names ---------- */
  function readTile(buf) {
    const u = new Uint8Array(buf); let p = 0;
    const vi = () => { let r = 0, m = 1, b; do { b = u[p++]; r += (b & 127) * m; m *= 128; } while (b & 128); return r; };
    const skip = w => { if (w === 0) vi(); else if (w === 1) p += 8; else if (w === 2) { const n = vi(); p += n; } else p += 4; };
    const text = n => { const s = new TextDecoder().decode(u.subarray(p, p + n)); p += n; return s; };
    const res = {water: [], places: [], extent: 4096};
    while (p < u.length) {
      const k = vi(); if (k >> 3 !== 3) { skip(k & 7); continue; }
      const end = vi() + p; let name = '', extent = 4096; const feats = [], keys = [], vals = [];
      while (p < end) {
        const f = vi(), n = f >> 3;
        if (n === 1) name = text(vi());
        else if (n === 2) { const e = vi() + p; feats.push([p, e]); p = e; }
        else if (n === 3) keys.push(text(vi()));
        else if (n === 4) { const e = vi() + p; let v = null; while (p < e) { const g = vi(); if (g >> 3 === 1) v = text(vi()); else if (g >> 3 >= 4 && (g & 7) === 0) v = vi(); else skip(g & 7); } vals.push(v); p = e; }
        else if (n === 5) extent = vi(); else skip(f & 7);
        if (name && name !== 'water' && name !== 'place') p = end;
      }
      if (name !== 'water' && name !== 'place') continue;
      const back = p;
      for (const [a, b] of feats) {
        p = a; let type = 0, tags = [], g0 = 0, g1 = 0;
        while (p < b) { const f = vi(), n = f >> 3; if (n === 2) { const e = vi() + p; while (p < e) tags.push(vi()); } else if (n === 3) type = vi(); else if (n === 4) { g1 = vi() + p; g0 = p; p = g1; } else skip(f & 7); }
        const at = {}; for (let i = 0; i < tags.length; i += 2) at[keys[tags[i]]] = vals[tags[i + 1]];
        if (name === 'water' && (type !== 3 || at.class === 'swimming_pool')) continue;
        if (name === 'place' && !/^(city|town)$/.test(at.class || '')) continue;
        const rings = []; let ring = null, x = 0, y = 0; p = g0;
        while (p < g1) {
          const c = vi(), op = c & 7, n = c >> 3;
          if (op === 7) continue;
          for (let i = 0; i < n; i++) { const dx = vi(), dy = vi(); x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1); if (op === 1) rings.push(ring = []); ring.push(x / extent, y / extent); }
        }
        if (name === 'water') res.water.push(rings);
        else if (rings[0]) res.places.push({name: at['name_en'] || at['name:latin'] || at.name, city: at.class === 'city', rank: at.rank ?? 99, x: rings[0][0], y: rings[0][1]});
      }
      p = back;
    }
    return res;
  }

  /* ---------- the film ---------- */
  // The map runs to the foot of the seam; the live track stays inside VIEW, above the highest summit and off the edges.
  const BASE = 1500, PEAK = 440, MAP = {x: 0, y: 0, w: W, h: BASE}, FULL = {x: 0, y: 0, w: W, h: H}, VIEW = {x: 84, y: 230, w: 912, h: 810};
  function make({year, acts, sports = null, style = 'quiet'}) {
    let ST = STYLES[style] || STYLES.quiet; const lookOf = mon => ST.looks[SEASON[mon]];
    let A = acts.filter(a => a.line && (!sports || sports.includes(a.sport)) && VERB[a.sport]).map(a => ({...a, pts: decode(a.line)})).filter(a => a.pts.length > 1 && a.km >= 0.5);
    A.sort((a, b) => a.start < b.start ? -1 : 1);
    if (!A.length) return null;
    const zones = homes(A.map(a => a.pts)), sheet = sheets(A.map(a => a.pts[0]));
    A.forEach((a, i) => {
      a.i = i; a.sheet = sheet[i]; a.mon = +a.start.slice(5, 7) - 1; a.day = +a.start.slice(8, 10);
      const wp = a.pts.map(p => world(...p));
      a.dist = [0]; for (let k = 1; k < a.pts.length; k++) a.dist.push(a.dist[k - 1] + metres(a.pts[k - 1], a.pts[k]));
      const L = a.dist.at(-1) || 1; a.dist = a.dist.map(v => v / L);
      a.runs = hide(a.pts, zones).map(r => { const k0 = a.pts.indexOf(r[0]); return {k0, w: r.map((_, j) => wp[k0 + j])}; });
      const v = a.runs.flatMap(r => r.w), b = v.length ? v : wp;
      a.bb = [Math.min(...b.map(q => q[0])), Math.min(...b.map(q => q[1])), Math.max(...b.map(q => q[0])), Math.max(...b.map(q => q[1]))];
    });
    // pace: long rides take longer to draw; the whole year is fitted into about a minute
    const raw = A.map(a => 0.42 + (a.sport === 'run' ? Math.min(a.km, 25) / 25 * 0.18 : Math.min(a.km, 130) / 130 * 0.55)), sum = raw.reduce((t, v) => t + v, 0);
    const pace = clamp(56 / sum, 0.3, 1.5); A.forEach((a, i) => { a.dur = Math.max(0.16, raw[i] * (a.sheet ? Math.max(1, pace) * 1.5 : pace)); });

    const S = [...new Set(sheet)].sort((a, b) => a - b).map(id => { const list = A.filter(a => a.sheet === id); let t = 0.35; for (const a of list) { a.l0 = t; t += a.dur; a.l1 = t; } return {id, list, len: t + 0.35, place: list.map(a => a.place).find(Boolean) || ''}; });
    const union = l => [Math.min(...l.map(a => a.bb[0])), Math.min(...l.map(a => a.bb[1])), Math.max(...l.map(a => a.bb[2])), Math.max(...l.map(a => a.bb[3]))];
    const minS = (bb, km) => km * 1000 / 968 / (EARTH * Math.cos(latOf((bb[1] + bb[3]) / 2) * RAD));
    // the camera [x, y, scale] that puts a box in the middle of V while the map is drawn over R
    const fit = (bb, V, km, R = MAP) => { const s = Math.max((bb[2] - bb[0]) / V.w, (bb[3] - bb[1]) / V.h, minS(bb, km)); return [(bb[0] + bb[2]) / 2 + (R.x + R.w / 2 - V.x - V.w / 2) * s, (bb[1] + bb[3]) / 2 + (R.y + R.h / 2 - V.y - V.h / 2) * s, s]; };
    // camera of a sheet: the box around everything drawn within ±1.9 s, smoothed, so the live track is always inside
    for (const sh of S) {
      const n = Math.ceil(sh.len * FPS) + 1, w = Math.round(1.9 * FPS), box = [], env = [];
      for (let i = 0; i < n; i++) box.push((sh.list.find(a => i / FPS < a.l1) || sh.list.at(-1)).bb);
      const at = (arr, i) => arr[clamp(i, 0, n - 1)];
      for (let i = 0; i < n; i++) { const e = [1, 1, 0, 0]; for (let k = -w; k <= w; k++) { const b = at(box, i + k); e[0] = Math.min(e[0], b[0]); e[1] = Math.min(e[1], b[1]); e[2] = Math.max(e[2], b[2]); e[3] = Math.max(e[3], b[3]); } env.push(e); }
      const win = []; let ws = 0; for (let k = -w; k <= w; k++) { const v = 0.5 + 0.5 * Math.cos(Math.PI * k / (w + 1)); win.push(v); ws += v; }
      const smooth = (arr, W2, ks, d) => arr.map((_, i) => { const o = new Array(d).fill(0); for (let k = 0; k < W2.length; k++) { const q = at(arr, i + k - (W2.length - 1) / 2); for (let j = 0; j < d; j++) o[j] += q[j] * W2[k] / ks; } return o; });
      const k2 = Array.from({length: 19}, (_, k) => 0.5 + 0.5 * Math.cos(Math.PI * (k - 9) / 10)), s2 = k2.reduce((a, b) => a + b, 0);
      sh.cam = smooth(smooth(env, win, ws, 4).map(b => fit(b, VIEW, sh.id ? 7 : 14)), k2, s2, 3);
    }
    // scenes in date order: consecutive sessions on one sheet
    const INTRO = 1.5, IN = 0.55, OUT = 0.3, scenes = []; let t = INTRO;
    for (let i = 0; i < A.length;) {
      let j = i; while (j < A.length && A[j].sheet === A[i].sheet) j++;
      const sh = S[A[i].sheet], trip = sh.id > 0, l0 = A[i].l0 - (trip && i === A.indexOf(sh.list[0]) ? 0.08 : 0), l1 = A[j - 1].l1, sc = {sh, trip, t0: t, l0, l1, from: i, to: j - 1};
      sc.in = trip ? IN : 0; sc.play = l1 - l0; sc.hold = trip ? 0.45 : 0; sc.out = trip && j < A.length && !A[j].sheet || trip && j === A.length ? OUT : 0;
      for (let k = i; k < j; k++) { A[k].t0 = t + sc.in + A[k].l0 - l0; A[k].t1 = t + sc.in + A[k].l1 - l0; }
      t += sc.in + sc.play + sc.hold + sc.out; sc.t1 = t; scenes.push(sc); i = j;
    }
    const END = t, E1 = 2.3, E2 = 1.7, HOLD = 3.8, dur = END + E1 + E2 + HOLD;

    // Every change of colour or place is one movement: the new picture comes in from the right behind a straight edge, or in
    // columns that rise one after another. s: the season, its colours are looked up when drawn.
    const looks = [{t: -9, sh: S[A[0].sheet], s: SEASON[A[0].mon]}];
    for (const [n, sc] of scenes.entries()) for (let k = sc.from; k <= sc.to; k++) {
      const s = SEASON[A[k].mon]; if (!k || (k > sc.from && s === looks.at(-1).s)) continue;
      looks.push({t: k > sc.from ? A[k].t0 - 0.12 : sc.trip ? sc.t0 : sc.t0 - (scenes[n - 1]?.out || 0), sh: sc.sh, s, k});
    }

    // the seam: every session's altitude one after another, on one kilometre axis
    const totKm = A.reduce((s, a) => s + a.km, 0), PX = clamp(27000 / totKm, 4, 42); let kx = 0, ks = 0;
    for (const a of A) { a.k0 = kx; kx += a.km * PX; a.k1 = kx; a.sum = ks; ks += a.km; }
    const prog = a => u => { u = clamp(u); return mix(u, u * u * (3 - 2 * u), 0.35); };
    const nF = Math.ceil(dur * FPS) + 2, headRaw = new Float64Array(nF);
    { let k = 0; for (let f = 0; f < nF; f++) { const tt = f / FPS; while (k < A.length - 1 && tt >= A[k + 1].t0) k++; const a = A[k]; headRaw[f] = tt < A[0].t0 ? 0 : mix(a.k0, a.k1, prog(a)((tt - a.t0) / (a.dur * 0.94))); } }
    const scroll = headRaw.map((_, f) => { let s = 0; for (let k = -9; k <= 9; k++) s += headRaw[clamp(f + k, 0, nF - 1)]; return s / 19; });
    let lo = 0, hi = 200;
    function scaleAltitude() {
      const all = A.flatMap(a => a.ele).sort((a, b) => a - b), q2 = all[Math.floor(all.length * 0.02)] ?? 0; hi = all.at(-1) ?? 0; // sorted: a year is too long for Math.max(...)
      lo = q2 > 150 ? Math.floor((q2 - 40) / 50) * 50 : 0; if (hi - lo < 160) hi = lo + 160;
    }
    scaleAltitude();
    // Height on the page: a little compressed (power 0.6), so a coastal run still shows next to a mountain pass; the
    // figures on the summits are the real metres.
    const rise = e => Math.pow(clamp((e - lo) / (hi - lo)), 0.6);

    /* ---------- final layout ---------- */
    const home = S[0], homeBB = union(home.list), last = A.at(-1).mon;
    const trips = S.filter(s => s.id > 0).sort((a, b) => a.list[0].start < b.list[0].start ? -1 : 1), tripNames = [...new Set(trips.map(s => s.place).filter(Boolean))];
    const camEnd = fit(homeBB, {x: 70, y: 640, w: 940, h: 980}, 14, FULL), camFinal = fit(homeBB, {x: 70, y: 520, w: 940, h: 440}, 14, FULL);
    const lerpCam = (a, b, u) => { const s = Math.exp(mix(Math.log(a[2]), Math.log(b[2]), u)), w = Math.abs(a[2] - b[2]) < 1e-13 ? u : (s - a[2]) / (b[2] - a[2]); return [mix(a[0], b[0], w), mix(a[1], b[1], w), s]; };
    const months = MONTHS.map((_, m) => { const l = A.filter(a => a.mon === m); return {m, l, km: l.reduce((s, a) => s + a.km, 0)}; });
    const total = sp => A.filter(a => a.sport === sp).reduce((s, a) => s + a.km, 0), count = sp => A.filter(a => a.sport === sp).length;
    const used = SPORTS.filter(count), up = A.reduce((s, a) => s + (a.elev || 0), 0);
    const homeLast = (() => { const c = home.cam.at(-1); return [c[0], c[1] + (FULL.h - MAP.h) / 2 * c[2], c[2]]; })();

    /* ---------- map tiles ---------- */
    const TS = 512, dem = new Map(), vec = new Map(), drawn = new Map(); let places = [];
    const levelOf = s => { const zf = Math.log2(1 / (TS * s)), soft = mix(0.5, 0, clamp((9.5 - zf) / 1.5)), z = clamp(Math.ceil(zf - soft), 4, 13); return {zf, z, fade: z > 4 ? clamp((z - zf - 0.76 + soft) / 0.24) : 0}; }; // near views are soft light and need no sharper tiles; far ones show whole ranges
    const cover = (cam, R, z) => { const n = 2 ** z, o = []; for (let y = Math.floor((cam[1] - R.h / 2 * cam[2]) * n); y <= Math.floor((cam[1] + R.h / 2 * cam[2]) * n); y++) for (let x = Math.floor((cam[0] - R.w / 2 * cam[2]) * n); x <= Math.floor((cam[0] + R.w / 2 * cam[2]) * n); x++) if (x >= 0 && y >= 0 && x < n && y < n) o.push([z, x, y]); return o; };
    function needed() {
      const set = new Set(), add = (cam, R) => { const {z, fade} = levelOf(cam[2]); for (const q of cover(cam, R, z)) set.add(q.join('/')); if (fade > 0) for (const q of cover(cam, R, z - 1)) set.add(q.join('/')); };
      for (const sh of S) for (let i = 0; i < sh.cam.length; i += 5) add(sh.cam[i], MAP);
      for (let u = 0; u <= 1.001; u += 0.05) { add(lerpCam(homeLast, camEnd, u), FULL); add(lerpCam(camEnd, camFinal, u), {...FULL, h: 1200}); }
      return [...set].map(k => k.split('/').map(Number));
    }
    const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    async function loadDem([z, x, y]) {
      const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`); if (!r.ok) throw new Error('dem');
      const b = await createImageBitmap(await r.blob()), c = canvas(256, 256), g = c.getContext('2d', {willReadFrequently: true}); g.drawImage(b, 0, 0); b.close?.();
      const d = g.getImageData(0, 0, 256, 256).data, e = new Int16Array(65536); for (let i = 0; i < 65536; i++) e[i] = d[i * 4] * 256 + d[i * 4 + 1] - 32768;
      dem.set(`${z}/${x}/${y}`, e); return +r.headers.get('content-length') || 0;
    }
    async function prepare(onProgress = () => {}) {
      try { await document.fonts.load(`500 40px ${FAM}`); } catch {}
      const parents = [...new Set(needed().map(([z, x, y]) => `${z - 1}/${x >> 1}/${y >> 1}`))]; let done = 0, failed = 0, url = null;
      try { url = (await (await fetch('https://tiles.openfreemap.org/planet')).json()).tiles[0]; } catch {}
      const jobs = [...parents.map(k => () => loadDem(k.split('/'))), ...(url ? parents : []).map(k => async () => {
        const [z, x, y] = k.split('/'), r = await fetch(url.replace('{z}', z).replace('{x}', x).replace('{y}', y));
        if (r.status !== 204 && r.status !== 404) { if (!r.ok) throw new Error('water'); vec.set(k, readTile(await r.arrayBuffer())); }
      })], total = jobs.length;
      await Promise.all(Array.from({length: 8}, async () => { while (jobs.length) { const j = jobs.shift(); try { await j(); } catch { try { await j(); } catch { failed++; } } onProgress(++done, total); } }));
      // towns once each, the bigger first
      const seen = new Map();
      for (const [k, v] of vec) { const [z, x, y] = k.split('/').map(Number), n = 2 ** z; for (const p of v.places) if (p.x >= 0 && p.x < 1 && p.y >= 0 && p.y < 1 && p.name) { const o = seen.get(p.name); if (!o || o.z < z) seen.set(p.name, {name: p.name, w: [(x + p.x) / n, (y + p.y) / n], z, score: (p.city ? 0 : 100) + p.rank}); } }
      places = [...seen.values()].sort((a, b) => a.score - b.score).map(p => ({...p, a: 0}));
      calibrate(); scaleAltitude();
      return {tiles: total, failed};
    }
    function ground(w) { for (let z = 12; z >= 4; z--) { const n = 2 ** z, x = w[0] * n, y = w[1] * n, e = dem.get(`${z}/${Math.floor(x)}/${Math.floor(y)}`); if (e) return e[Math.floor((y % 1) * 256) * 256 + Math.floor((x % 1) * 256)]; } return null; }
    // A watch that never calibrated its barometer can put a beach run at −297 m. The ups and downs are right, the level
    // isn't: when the track sits more than 12 m off the terrain (median), the whole profile moves onto it.
    function calibrate() {
      for (const a of A) {
        if (a.fixed) continue; a.fixed = true;
        const d = []; for (let i = 0; i < a.pts.length; i += Math.max(1, Math.floor(a.pts.length / 60))) { const g = ground(world(...a.pts[i])); if (g != null) d.push(Math.max(0, g) - a.ele[i]); }
        if (d.length < 5) continue; d.sort((x, y) => x - y); const off = d[d.length >> 1]; a.off = off;
        if (Math.abs(off) > 12) a.ele = a.ele.map(v => v + off);
      }
    }
    // A tile is a grey picture of the relief: 128 leaves the ground's colour alone, darker and lighter shade it ('hard-light').
    // In the bold style the grey is flat layers instead: 128 at the sea, a step darker at every height in STEPS.
    const WATER = 96, STEPS = [40, 140, 300, 560, 950, 1500, 2200], STEP = 13;
    function tile(z, x, y) {
      const key = `${z}/${x}/${y}`; let c = drawn.get(key);
      if (c) { drawn.delete(key); drawn.set(key, c); return c; }
      c = canvas(TS, TS); const g = c.getContext('2d'); g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, TS, TS);
      const pz = z - 1, qx = x >> 1, qy = y >> 1, e0 = dem.get(`${pz}/${qx}/${qy}`); // terrain comes one level coarser: a quarter of the download
      if (e0) {
        const nb = {}, at = (i, j) => { // metres at a terrain pixel, reading into the neighbours
          const dx = i < 0 ? -1 : i > 255 ? 1 : 0, dy = j < 0 ? -1 : j > 255 ? 1 : 0; if (!dx && !dy) return e0[j * 256 + i];
          const k = dx + ',' + dy; if (!(k in nb)) nb[k] = dem.get(`${pz}/${qx + dx}/${qy + dy}`) || null;
          return nb[k] ? nb[k][(j - dy * 256) * 256 + i - dx * 256] : e0[clamp(j, 0, 255) * 256 + clamp(i, 0, 255)];
        };
        // cubic B-spline up to twice the tile's half: smooth contours from a coarse grid
        const P = ST.flat ? 6 : 3, n = 128 + 2 * P, m = TS + 2, ox = (x & 1) * 128, oy = (y & 1) * 128, a = new Float32Array(n * n), b = new Float32Array(m * n), E = new Float32Array(m * m);
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) a[j * n + i] = at(i - P + ox, j - P + oy);
        if (ST.flat) for (const st of [1, n]) for (let r = 0; r < 2; r++) { const s = a.slice(); for (let q = 2 * st; q < n * n - 2 * st; q++) a[q] = (s[q - 2 * st] + 4 * s[q - st] + 6 * s[q] + 4 * s[q + st] + s[q + 2 * st]) / 16; } // rounder shapes for the flat layers
        const T = Array.from({length: m}, (_, i) => { const u = (i - 0.5) / 4 - 0.5 + P, i0 = Math.floor(u), f = u - i0; return [i0 - 1, (1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f * f + 4) / 6, (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6, f ** 3 / 6]; });
        for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) { const [k, w0, w1, w2, w3] = T[i], q = j * n + k; b[j * m + i] = a[q] * w0 + a[q + 1] * w1 + a[q + 2] * w2 + a[q + 3] * w3; }
        for (let j = 0; j < m; j++) { const [k, w0, w1, w2, w3] = T[j]; for (let i = 0; i < m; i++) { const q = k * m + i; E[j * m + i] = b[q] * w0 + b[q + m] * w1 + b[q + 2 * m] * w2 + b[q + 3 * m] * w3; } }
        const im = g.createImageData(TS, TS), d = im.data, px = EARTH * Math.cos(latOf((y + 0.5) / 2 ** z) * RAD) / 2 ** z / TS, ex = 1.7 * 1.3 ** (12 - z) / px;
        if (ST.flat) for (let j = 0; j < TS; j++) for (let i = 0; i < TS; i++) { // an edge is one pixel wide on any slope, and never thinner than the noise in the data
          const q = (j + 1) * m + i + 1, h = E[q], w = Math.max(1.5, Math.hypot(E[q + 1] - E[q - 1], E[q + m] - E[q - m]) / 2), o = (j * TS + i) * 4; let v = 128;
          for (const s of STEPS) { if (h < s - w) break; v -= STEP * clamp((h - s) / w + 0.5); }
          d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255;
        } else for (let j = 0; j < TS; j++) for (let i = 0; i < TS; i++) { // lit from the north-west; steeper on far views, or mountains would vanish
          const q = (j + 1) * m + i + 1, gx = (E[q + 1] - E[q - 1]) / 2 * ex, gy = (E[q + m] - E[q - m]) / 2 * ex, l = (0.6 * gx + 0.6 * gy + 0.53) / Math.sqrt(gx * gx + gy * gy + 1), o = (j * TS + i) * 4;
          d[o] = d[o + 1] = d[o + 2] = clamp(128 + (l - 0.53) * (l > 0.53 ? 120 : 175) + clamp(E[q] / 2600) * 16, 14, 232); d[o + 3] = 255;
        }
        g.putImageData(im, 0, 0);
      }
      const v = vec.get(`${z - 1}/${x >> 1}/${y >> 1}`);
      if (v) { g.setTransform(1, 0, 0, 1, -(x & 1) * TS, -(y & 1) * TS); const k = TS * 2; g.beginPath(); for (const rings of v.water) for (const r of rings) { for (let i = 0; i < r.length; i += 2) i ? g.lineTo(r[i] * k, r[i + 1] * k) : g.moveTo(r[0] * k, r[1] * k); g.closePath(); } const c = ST.flat ? 148 : WATER; g.fillStyle = `rgb(${c},${c},${c})`; g.fill('evenodd'); g.setTransform(1, 0, 0, 1, 0, 0); }
      drawn.set(key, c); if (drawn.size > 56) { const k = drawn.keys().next().value, o = drawn.get(k); o.width = o.height = 0; drawn.delete(k); }
      return c;
    }

    /* ---------- drawing ---------- */
    const font = (g, px) => { g.font = `500 ${px}px ${FAM}`; if ('letterSpacing' in g) g.letterSpacing = `${(px > 200 ? -0.015 : px > 60 ? -0.03 : -0.01) * px}px`; };
    function text(g, s, x, y, px, c, {al = 'left', a = 1, max = 0} = {}) { font(g, px); g.textAlign = al; g.textBaseline = 'alphabetic'; g.fillStyle = c; const was = g.globalAlpha; g.globalAlpha = was * a; if (max && g.measureText(s).width > max) { while (s.length > 3 && g.measureText(s + '…').width > max) s = s.slice(0, -1); s = s.trim() + '…'; } g.fillText(s, x, y); g.globalAlpha = was; return g.measureText(s).width; }
    const paths = new Map(), U = 2 ** 22; // Path2D in units of world/2^22 from the sheet's corner, so float32 keeps metres
    function pathOf(a) { let p = paths.get(a.id); if (p) return p; const o = S[a.sheet].list[0].bb; p = new Path2D(); for (const r of a.runs) r.w.forEach((q, i) => p[i ? 'lineTo' : 'moveTo']((q[0] - o[0]) * U, (q[1] - o[1]) * U)); paths.set(a.id, p); return p; }
    function partial(g, a, u, X, Y) { // draws the first `u` of the visible track, returns the head
      let head = null; g.beginPath();
      for (const r of a.runs) {
        if (a.dist[r.k0] > u) break;
        for (let i = 0; i < r.w.length; i++) {
          const d = a.dist[r.k0 + i];
          if (d > u) { const d0 = a.dist[r.k0 + i - 1], f = (u - d0) / (d - d0 || 1), q = r.w[i - 1], n = r.w[i]; head = [X(mix(q[0], n[0], f)), Y(mix(q[1], n[1], f))]; g.lineTo(...head); break; }
          head = [X(r.w[i][0]), Y(r.w[i][1])]; i ? g.lineTo(...head) : g.moveTo(...head);
        }
      }
      return head;
    }
    let relief = null, reliefKey = '';
    function reliefOf(cam, R, flip) { // the grey relief for one camera, kept for the second half of a change; flip: a negative
      const key = cam.join() + R.h + flip; if (relief && reliefKey === key) return relief; reliefKey = key;
      relief ??= canvas(W, H); const g = relief.getContext('2d'), {z, fade} = levelOf(cam[2]);
      g.globalAlpha = 1; g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, W, R.h);
      const put = (zz, al) => { g.globalAlpha = al; const n = 2 ** zz, k = 1 / n / cam[2]; for (const [, x, y] of cover(cam, R, zz)) g.drawImage(tile(zz, x, y), (x / n - cam[0]) / cam[2] + R.w / 2, (y / n - cam[1]) / cam[2] + R.h / 2, k + 0.6, k + 0.6); g.globalAlpha = 1; };
      if (fade > 0) put(z - 1, 1); if (fade < 1) put(z, 1 - fade);
      if (flip) { g.globalCompositeOperation = 'difference'; g.fillStyle = '#fff'; g.fillRect(0, 0, W, R.h); g.globalCompositeOperation = 'source-over'; }
      return relief;
    }
    const inkOf = (c, sport) => sport === 'run' ? c.r : c.i;
    // The map in one colour: relief, town names, every track so far, the live one.
    function map(g, sh, cam, tl, R, c, {live = true, step = 1 / 8, names = 1, limit = 5, top = VIEW.y - 20} = {}) {
      const X = x => (x - cam[0]) / cam[2] + R.w / 2, Y = y => (y - cam[1]) / cam[2] + R.h / 2;
      g.fillStyle = c.g; g.fillRect(0, 0, W, R.h); g.globalCompositeOperation = 'hard-light'; g.drawImage(reliefOf(cam, R, ST.flat && !c.lit), 0, 0, W, R.h, 0, 0, W, R.h); if (!ST.flat) { g.globalCompositeOperation = 'lighten'; g.fillStyle = c.d; g.fillRect(0, 0, W, R.h); } g.globalCompositeOperation = 'source-over';
      { const s = g.createLinearGradient(0, 0, 0, 300); s.addColorStop(0, c.veil + '.75)'); s.addColorStop(0.5, c.veil + '.6)'); s.addColorStop(1, c.veil + '0)'); g.fillStyle = s; g.fillRect(0, 0, W, 300); } // calm behind the year and the kilometres
      if (names > 0) {
        const busy = []; font(g, 28); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; let shown = 0;
        for (const p of places) {
          const x = X(p.w[0]), y = Y(p.w[1]), w = p.tw ??= g.measureText(p.name).width; let ok = shown < limit && x > M && x + w < W - M && y > top && y < top + VIEW.h;
          if (!ok && p.a <= 0) continue;
          if (ok) { ok = !busy.some(q => x < q[0] + q[2] + 40 && x + w + 40 > q[0] && Math.abs(y - q[1]) < 80); if (ok) { busy.push([x, y, w]); shown++; } }
          p.a = clamp(p.a + (ok ? step : -step)); if (p.a <= 0) continue;
          g.globalAlpha = p.a * names * 0.8; g.fillStyle = c.i; g.fillText(p.name, x, y);
        }
        g.globalAlpha = 1;
      }
      // half-strength lines: every pass over the same road brings it closer to the full colour
      g.lineJoin = g.lineCap = 'round';
      const {live: fat, thin, thick, alpha} = ST.line, o = sh.list[0].bb, k = 1 / U / cam[2], base = clamp(mix(thin, thick, (Math.log2(1 / cam[2]) - 16) / 4), thin, thick);
      for (const a of sh.list) {
        if (a.l1 > tl && live) break;
        const f = live ? clamp((tl - a.l1) / 0.6) : 1; g.save(); g.translate(X(o[0]), Y(o[1])); g.scale(k, k); g.lineWidth = mix(fat, base, out3(f)) / k; g.globalAlpha = mix(1, alpha, f); g.strokeStyle = inkOf(c, a.sport); g.stroke(pathOf(a)); g.restore();
      }
      const cur = live && sh.list.find(a => tl >= a.l0 && tl < a.l1);
      if (cur) { const h = partial(g, cur, prog(cur)((tl - cur.l0) / (cur.dur * 0.94)), X, Y); g.strokeStyle = g.fillStyle = inkOf(c, cur.sport); g.lineWidth = fat; g.stroke(); if (h) { g.beginPath(); g.arc(h[0], h[1], fat * 1.55, 0, 7); g.fill(); } }
    }
    // The block below and its edge, the altitude: slides left as it is ridden.
    function seam(g, tt, c, dy = 0) {
      const f = clamp(tt * FPS, 0, nF - 2), i0 = Math.floor(f), at = a => mix(a[i0], a[i0 + 1], f - i0), HX = 800, sc = at(scroll), hd = at(headRaw), X = k => HX + k - sc, Y = e => BASE - rise(e) * PEAK + dy;
      let hx = -1, hy = 0, he = 0, lx = -1e9; const tops = [], p = new Path2D(), lift = c.e.length * 34;
      p.moveTo(-5, H + 5); p.lineTo(-5, BASE + dy);
      for (const a of A) {
        const x0 = X(a.k0), x1 = X(a.k1); if (x0 > W || tt < a.t0) break; if (x1 < -5) continue;
        const end = Math.min(1, (hd - a.k0) / (a.k1 - a.k0)), n = a.ele.length, wpx = a.k1 - a.k0, skip = Math.max(1, Math.floor(n / Math.max(8, wpx))); let top = -1, tx = 0;
        for (let i = 0; i < n; i += skip) { const u = i / (n - 1); if (u > end) break; hx = x0 + u * wpx; he = a.ele[i]; hy = Y(he); p.lineTo(hx, hy); if (he > top) { top = he; tx = hx; } }
        if (tt >= a.t1 && rise(top) > 0.42) tops.push([tx, top, clamp((tt - a.t1) / 0.3)]);
      }
      if (hx >= 0) p.lineTo(hx, BASE + dy); p.lineTo(W + 5, BASE + dy); p.lineTo(W + 5, H + 5); p.closePath();
      c.e.forEach((ink, i) => { g.save(); g.translate(0, -34 * (c.e.length - i)); g.fillStyle = ink; g.fill(p); g.restore(); }); g.fillStyle = c.b; g.fill(p);
      const live = A.some(a => tt >= a.t0 && tt < a.t1);
      for (const [x, e, al] of tops) if (x - lx > 170 && x > 60 && x < hx - 130) { lx = x; text(g, `${num(e)} m`, x, Y(e) - 16 - lift, 28, c.i, {al: 'center', a: al}); }
      if (live && hx >= 0) text(g, `${num(Math.max(0, he))} m`, hx + 14, Math.min(hy, BASE + dy) - 16 - lift, 40, c.i);
    }
    function caption(g, a, tt, c) {
      const u = out3((tt - INTRO + 0.1) / 0.4), y = BASE + 160 + (1 - u) * 320; if (u <= 0) return;
      if (ST.flat) { // the distance is the headline, the date goes into the line under it
        text(g, `${kmText(a.km)} km`, M - 14, y + 62, 244, c.t);
        text(g, `${VERB[a.sport]} on ${a.day} ${MONTHS[a.mon]}${a.elev >= 30 ? `, ${num(a.elev)} m up` : ''}`, M, y + 142, 44, c.t); if (a.place) text(g, a.place, M, y + 198, 44, c.t, {a: 0.62, max: W - 2 * M});
        return;
      }
      text(g, `${a.day} ${MONTHS[a.mon]}`, M - 5, y, 112, c.t);
      text(g, `${VERB[a.sport]} ${kmText(a.km)} km${a.elev >= 30 ? `, ${num(a.elev)} m up` : ''}`, M, y + 80, 44, c.t); if (a.place) text(g, a.place, M, y + 136, 44, c.t, {a: 0.62, max: W - 2 * M});
    }
    const totals = c => [...used.map(s => [`${num(total(s))} km ${{bike: 'ridden', run: 'run', hike: 'hiked'}[s]}`, inkOf(c, s)]), [`${num(up)} m climbed`, c.i]].slice(0, 4);

    /* ---------- the year as a print ---------- */
    // Twelve stripes, January on top: a stripe is as thick as the month was long, its upper edge is the month's altitude.
    function stripes(g, R, {colors = ST.tones, amp = ST.amp, min = 34, foot = 0, u = 1, labels = false} = {}) { // with labels the left edge stays flat, so the words stand on their own colour
      const all = months.reduce((s, m) => s + m.km, 0) || 1, free = R.h - 12 * min - foot; let y = R.y;
      months.forEach((m, i) => {
        const h = min + free * m.km / all, v = ease(u * 1.75 - i * 0.068), x0 = R.x + R.w * (1 - v), lead = labels ? 380 : 0, k = (R.w - lead) / (m.km || 1); if (v <= 0) { y += h; return; }
        g.save(); g.beginPath(); g.rect(x0, R.y - amp - 5, R.w, R.h + amp + 10); g.clip(); g.beginPath(); g.moveTo(R.x - 2, R.y + R.h + 2); g.lineTo(R.x - 2, y); let x = R.x + lead; g.lineTo(x, y);
        for (const a of m.l) { const n = a.ele.length, w = a.km * k, sk = Math.max(1, Math.floor(n / Math.max(8, w * 1.4))); for (let j = 0; j < n; j += sk) g.lineTo(x + j / (n - 1) * w, y - rise(a.ele[j]) * amp); x += w; }
        g.lineTo(R.x + R.w + 2, m.l.length ? y - rise(m.l.at(-1).ele.at(-1)) * amp : y); g.lineTo(R.x + R.w + 2, R.y + R.h + 2); g.closePath(); g.fillStyle = colors[i]; g.fill();
        if (labels) { const c = wordsOn(colors[i]), by = y + min / 2 + 14; text(g, MONTHS[i], M, by, 28, c); if (m.km) text(g, `${num(m.km)} km`, 350, by, 28, c, {al: 'right'}); }
        g.restore(); y += h;
      });
    }
    // Every track around home as lines. The box holds the roads ridden most; the far ends of long rides run past it.
    const core = (() => { const q = k => { const v = home.list.flatMap(a => a.runs.flatMap(r => r.w.map(p => p[k]))).sort((a, b) => a - b); return v.length ? [v[Math.floor(v.length * 0.07)], v[Math.floor(v.length * 0.93)]] : [homeBB[k], homeBB[k + 2]]; }, [x0, x1] = q(0), [y0, y1] = q(1); return [x0, y0, x1, y1]; })();
    function routes(g, R, {ink, run = ink, width = 2.4, alpha = 0.6} = {}) {
      const [cx, cy, s] = fit(core, R, 14, R), o = home.list[0].bb, k = 1 / U / s;
      g.lineJoin = g.lineCap = 'round'; for (const a of home.list) { g.save(); g.translate((o[0] - cx) / s + R.x + R.w / 2, (o[1] - cy) / s + R.y + R.h / 2); g.scale(k, k); g.lineWidth = width / k; g.globalAlpha = alpha; g.strokeStyle = a.sport === 'run' ? run : ink; g.stroke(pathOf(a)); g.restore(); }
    }

    /* ---------- a frame ---------- */
    const sceneAt = tt => scenes.find(s => tt < s.t1) || scenes.at(-1);
    const camOf = (sh, tl) => { const f = clamp(tl * FPS, 0, sh.cam.length - 1), i = Math.floor(f), a = sh.cam[i], b = sh.cam[Math.min(i + 1, sh.cam.length - 1)]; return [0, 1, 2].map(k => mix(a[k], b[k], f - i)); };
    const localAt = (sh, tt) => { let l = sh.list[0].l0 - 0.3; for (const s of scenes) if (s.sh === sh && tt >= s.t0) l = clamp(s.l0 + tt - s.t0 - s.in, s.l0, s.l1); return l; };
    let lastT = -1;
    // Draws at most one map tile that will be on screen soon, so playback doesn't stop to compute relief.
    function warm(tt) {
      const f = tt + 0.8, sc = f < END ? sceneAt(f) : null, sh = sc?.sh || home, cam = sc ? camOf(sh, localAt(sh, f)) : lerpCam(homeLast, camEnd, ease((f - END) / E1)), R = sc ? MAP : FULL, {z, fade} = levelOf(cam[2]);
      for (const q of [...cover(cam, R, z), ...(fade > 0 ? cover(cam, R, z - 1) : [])]) if (!drawn.has(q.join('/')) && dem.has(`${q[0] - 1}/${q[1] >> 1}/${q[2] >> 1}`)) { tile(...q); return true; }
      return false;
    }
    function draw(g, tt) {
      tt = clamp(tt, 0, dur - 1e-3); const jump = Math.abs(tt - lastT) > 0.3 || tt < lastT, step = jump ? 1 : clamp((tt - lastT) * FPS / 8, 0, 1); lastT = tt; if (jump) for (const p of places) p.a = 0;
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      if (tt < END) {
        const i = A.findIndex(a => tt < a.t1), now = i < 0 ? A.length - 1 : i; let n = looks.length - 1; while (looks[n].t > tt) n--;
        const N = ST.columns, came = l => (tt - l.t) / ST.change; let b = n; while (b > 0 && came(looks[b]) < 1) b--;
        for (let j = b; j <= n; j++) { // the pictures on screen: side by side, or in columns one over another
          const l = looks[j], x0 = N || j === b ? 0 : Math.round(W * (1 - ease(came(l)))), x1 = N || j === n ? W : Math.round(W * (1 - ease(came(looks[j + 1])))); if (x1 <= x0) continue;
          const c = ST.looks[l.s], tl = localAt(l.sh, tt), a = A[clamp(j < n ? looks[j + 1].k - 1 : Math.max(l.k ?? 0, tt >= A[now].t0 ? now : now - 1), 0, A.length - 1)];
          g.save(); g.beginPath(); if (N && j > b) for (let k = 0; k < N; k++) { const h = Math.round(H * ease(came(l) * 1.6 - k * 0.6 / (N - 1))); g.rect(k * W / N, H - h, W / N, h); } else g.rect(x0, 0, x1 - x0, H); g.clip();
          map(g, l.sh, camOf(l.sh, tl), tt < A[0].t0 ? -1 : tl, MAP, c, {step: j === n ? step : 0}); seam(g, tt, c);
          const s = a.sum + (tt < a.t0 ? 0 : a.km * prog(a)((tt - a.t0) / (a.dur * 0.94))); text(g, String(year), M, 136, 44, c.i); if (tt > INTRO) text(g, `${num(s)} km so far`, W - M, 136, 44, c.i, {al: 'right'}); else text(g, used.map(x => `${count(x)} ${{bike: 'ride', run: 'run', hike: 'hike'}[x]}${count(x) === 1 ? '' : 's'}`).join(', '), W - M, 136, 44, c.i, {al: 'right'});
          g.beginPath(); g.rect(0, BASE, W, H - BASE); g.clip(); const o = ease((tt - INTRO + 0.35) / 0.45); if (o < 1) { font(g, 300); const px = 300 * (W - 2 * M + 24) / g.measureText(String(year)).width; text(g, String(year), M - 22, H - 92 + o * 420, px, c.t); } caption(g, a, tt, c);
          g.restore();
        }
        return;
      }
      const v = tt - END, u1 = ease(v / E1), u2 = ease((v - E1) / 1.1), cam = u2 > 0 ? lerpCam(camEnd, camFinal, u2) : lerpCam(homeLast, camEnd, u1), c = lookOf(last);
      map(g, home, cam, 1e9, FULL, c, {live: false, step, names: 1 - clamp((v - E1 + 0.2) / 0.4), limit: 6, top: 620});
      if (u1 < 1) { const dy = ease(v / 0.9) * (H - BASE + PEAK + 60); if (dy < H - BASE + PEAK) { seam(g, END - 1e-3, c, dy); g.save(); g.translate(0, dy); caption(g, A.at(-1), END, c); g.restore(); } }
      text(g, String(year), M, 136, 44, c.i); const rows = totals(c), gap = rows.length > 3 ? 88 : 104, px = rows.length > 3 ? 84 : 100;
      rows.forEach(([s, ink], i) => { const q = out3((v - 0.7 - i * 0.12) / 0.5); if (q > 0) { g.save(); g.beginPath(); g.rect(0, 180 + i * gap, W, gap + 4); g.clip(); text(g, s, M - 4, 180 + (i + 0.78) * gap + (1 - q) * gap, px, ink, {max: W - 2 * M}); g.restore(); } });
      const u = clamp((v - E1 - 0.15) / (E2 - 0.15)); if (u > 0) { stripes(g, {x: 0, y: 1040, w: W, h: H - 1040}, {u, labels: true, foot: 44}); text(g, 'Map © OpenStreetMap contributors, OpenMapTiles, OpenFreeMap. Terrain: Mapzen.', M, H - 26, 20, wordsOn(ST.tones[11]), {a: 0.6 * clamp(u * 4 - 3)}); }
    }
    function setStyle(k) { if (!STYLES[k] || ST === STYLES[k]) return; ST = STYLES[k]; for (const c of drawn.values()) c.width = c.height = 0; drawn.clear(); reliefKey = ''; lastT = -1; }
    return {W, H, FPS, dur, setStyle, get look() { return ST; }, acts: A, sheets: S, view: VIEW, prepare, draw, warm, needed, stripes, routes, months, trips: tripNames, get range() { return [lo, hi]; }, stats: {used, total, count, up}, marks: {INTRO, END, scenes, looks}};
  }
  window.TrainFilm = {make, W, H, FPS, STYLES, SEASON, FAM, util: {lum, wordsOn, decode, homes, hide, sheets, metres, world, latOf, lonOf, readTile}};
})();
