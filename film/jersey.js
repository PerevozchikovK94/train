// jersey.js — puts a print on a cycling jersey. The light and the folds are baked once into jersey.webp
// (film-src/bake-jersey.html makes it from the outline below: no photo, no 3D model); here the print is bent along the
// cloth and lit. const J = await TrainJersey.load('film/'); J.make({torso(g), sleeve(g), …colours}) → canvas 1400 × 1330.
(() => {
  const S = 1.4, W = 1400, H = 1330; // drawn in units of 1000 × 950, S pixels each
  // the right half; the left is mirrored
  const BODY = [[582, 112], [625, 132, 668, 140, 706, 160], [752, 184, 784, 234, 808, 294], [838, 372, 868, 440, 890, 506], [858, 536, 815, 556, 772, 562], [752, 498, 736, 440, 713, 380], [708, 480, 694, 590, 690, 690], [688, 770, 692, 820, 697, 868], [640, 888, 560, 894, 500, 894]];
  const RAGLAN = [[713, 380], [672, 330, 622, 236, 574, 118]]; // armpit → collar
  const flip = s => s.map((v, i) => i % 2 ? v : 1000 - v);
  function both(p, segs) { // the right half down, then the left half back up
    p.lineTo(...segs[0]); for (const c of segs.slice(1)) p.bezierCurveTo(...c);
    for (let i = segs.length - 1; i > 0; i--) { const c = segs[i]; p.bezierCurveTo(...flip([c[2], c[3], c[0], c[1], ...segs[i - 1].slice(-2)])); }
    return p;
  }
  const NECK = [500, 172];
  const shape = {
    body: top => { const p = new Path2D(); p.moveTo(500, top); both(p, BODY); p.closePath(); return p; },
    torso: top => { const p = new Path2D(), up = [RAGLAN[1][4], RAGLAN[1][5]], back = [up, [RAGLAN[1][2], RAGLAN[1][3], RAGLAN[1][0], RAGLAN[1][1], ...RAGLAN[0]], ...BODY.slice(6)]; p.moveTo(500, top); both(p, back); p.closePath(); return p; },
  };
  const load = async (base = 'film/') => {
    const r = await fetch(base + 'jersey.webp?v=1'); if (!r.ok) throw new Error('jersey');
    const b = await createImageBitmap(await r.blob()), c = cv(W * 1.5, H), g = c.getContext('2d', {willReadFrequently: true}); g.drawImage(b, 0, 0); b.close?.();
    const px = (x, y, w, h) => { const d = g.getImageData(x, y, w, h).data, o = new Uint8Array(w * h); for (let i = 0; i < o.length; i++) o[i] = d[i * 4]; return o; };
    const light = px(0, 0, W, H), du = px(W, 0, W / 2, H / 2), dv = px(W, H / 2, W / 2, H / 2); c.width = c.height = 0;
    return {make: o => make(light, du, dv, o)};
  };
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function make(light, du, dv, {torso, sleeve, collar, inside, trim, back = false, mark = '', font = 'sans-serif', ink = '#fff'}) {
    const side = 340; // cloth wraps past the outline: the flat print is wider than the jersey looks
    const flat = (fn, w, h) => { const c = cv(w, h), g = c.getContext('2d', {willReadFrequently: true}); fn(g); return g.getImageData(0, 0, w, h).data; };
    const FW = Math.round(side * 2 * S), T = flat(g => { g.scale(S, S); g.translate(side - 500, 0); torso(g, {x: 500 - side, y: 120, w: side * 2, h: 780}); }, FW, H), V = flat(g => { g.scale(S, S); sleeve(g); }, W, H);
    const layer = (src, sw, off, wrap) => {
      const c = cv(W, H), g = c.getContext('2d'), im = g.createImageData(W, H), d = im.data, hw = W / 2;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const q = y * W + x, L = light[back ? y * W + W - 1 - x : q]; if (L === 0) continue; // the back is lit by the same folds, mirrored
        // half-size shift maps, read between the pixels
        const fx = Math.min(hw - 1.01, x / 2), fy = Math.min(H / 2 - 1.01, y / 2), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * hw + i;
        const w0 = (1 - u) * (1 - v), w1 = u * (1 - v), w2 = (1 - u) * v, w3 = u * v, U = wrap ? (du[k] * w0 + du[k + 1] * w1 + du[k + hw] * w2 + du[k + hw + 1] * w3 - 128) * S : 0, D = (dv[k] * w0 + dv[k + 1] * w1 + dv[k + hw] * w2 + dv[k + hw + 1] * w3 - 128) / 2 * S;
        const sx = Math.max(0, Math.min(sw - 1.01, x - off + U)), sy = Math.max(0, Math.min(H - 1.01, y + D)), a = sx | 0, b = sy | 0, p = sx - a, r = sy - b, s = (b * sw + a) * 4, t = s + sw * 4;
        const lit = L / 170, knit = 1 + ((x * 7 + y * 13) % 5 - 2) * .004, o = q * 4;
        for (let n = 0; n < 3; n++) { const c0 = (src[s + n] * (1 - p) + src[s + 4 + n] * p) * (1 - r) + (src[t + n] * (1 - p) + src[t + 4 + n] * p) * r; d[o + n] = c0 * lit * knit + Math.max(0, lit - 1) * 46; }
        d[o + 3] = 255;
      }
      g.putImageData(im, 0, 0); return c;
    };
    const out = cv(W, H), g = out.getContext('2d'); g.scale(S, S); g.lineCap = 'round';
    const top = back ? 118 : NECK[1], body = shape.body(top), tor = shape.torso(top), put = (c, p) => { g.save(); g.clip(p); g.drawImage(c, 0, 0, 1000, 950); g.restore(); };
    put(layer(V, W, 0, false), body); put(layer(T, FW, (500 - side) * S, true), tor);
    if (!back) {
    // inside of the collar, seen over the front edge
    const back = new Path2D('M420 116C424 92 452 78 500 78C548 78 576 92 580 116C566 150 536 166 500 166C464 166 434 150 420 116Z'); g.fillStyle = inside; g.fill(back);
    { const s = g.createLinearGradient(0, 78, 0, 160); s.addColorStop(0, 'rgba(0,0,0,.18)'); s.addColorStop(1, 'rgba(0,0,0,.62)'); g.fillStyle = s; g.fill(back); }
    }
    const seam = (d, a = .34) => { const p = new Path2D(d); g.strokeStyle = `rgba(0,0,0,${a})`; g.lineWidth = 1.5; g.stroke(p); g.save(); g.translate(0, 1.5); g.strokeStyle = 'rgba(255,255,255,.13)'; g.lineWidth = 1; g.stroke(p); g.restore(); };
    const M = d => { let i = 0; return d.replace(/-?[\d.]+/g, v => i++ % 2 ? v : String(1000 - v)); }, two = (d, a) => { seam(d, a); seam(M(d), a); };
    g.save(); g.clip(body);
    two(`M713 380C672 330 622 236 574 118`); two('M880 480C850 508 808 528 764 534', .26); seam('M303 846C360 866 440 872 500 872C560 872 640 866 697 846', .26);
    if (!back) {
    // zip
    g.strokeStyle = 'rgba(0,0,0,.30)'; g.lineWidth = 1.2; for (const x of [493.5, 506.5]) { g.beginPath(); g.moveTo(x, 150); g.lineTo(x, 900); g.stroke(); }
    g.strokeStyle = trim; g.lineWidth = 4.4; g.lineCap = 'butt'; g.beginPath(); g.moveTo(500, 150); g.lineTo(500, 900); g.stroke(); g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 3; g.setLineDash([1.3, 1.5]); g.beginPath(); g.moveTo(500, 150); g.lineTo(500, 900); g.stroke(); g.setLineDash([]);
    } else { // three pockets
      seam('M309 640C360 652 440 657 500 657C560 657 640 652 691 640', .5); seam('M309 652C360 664 440 669 500 669C560 669 640 664 691 652', .22); for (const d of ['M432 655C431 720 430 800 428 890', 'M568 655C569 720 570 800 572 890']) seam(d, .36);
      const s = g.createLinearGradient(0, 640, 0, 700); s.addColorStop(0, 'rgba(0,0,0,.2)'); s.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = s; g.fill(new Path2D('M300 652C360 664 440 669 500 669C560 669 640 664 700 652V710H300Z'));
    }
    g.restore();
    // collar: a low stand-up band
    const band = new Path2D(back ? 'M424 104C446 92 472 87 500 87C528 87 554 92 576 104L586 132C560 144 532 150 500 150C468 150 440 144 414 132Z' : 'M420 116C434 146 464 160 500 160C536 160 566 146 580 116L585 128C587 134 586 140 582 146C564 176 534 192 500 192C466 192 436 176 418 146C414 140 413 134 415 128Z');
    g.fillStyle = collar; g.fill(band); g.save(); g.clip(band); { const s = g.createLinearGradient(414, 0, 586, 0); for (const [o, a] of [[0, .5], [.2, .16], [.42, 0], [.62, .04], [.85, .22], [1, .52]]) s.addColorStop(o, `rgba(0,0,0,${a})`); g.fillStyle = s; g.fillRect(400, 90, 200, 120); g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 2.4; g.stroke(new Path2D(back ? 'M424 105C446 93 472 88 500 88C528 88 554 93 576 105' : 'M420 117C434 147 464 161 500 161C536 161 566 147 580 117')); } g.restore();
    seam(back ? 'M414 132C440 144 468 150 500 150C532 150 560 144 586 132' : 'M418 146C436 176 466 192 500 192C534 192 564 176 582 146', .3);
    if (!back) {
    g.strokeStyle = trim; g.lineWidth = 4.4; g.lineCap = 'butt'; g.beginPath(); g.moveTo(500, 161); g.lineTo(500, 196); g.stroke(); g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1; for (const x of [494, 506]) { g.beginPath(); g.moveTo(x, 161); g.lineTo(x, 193); g.stroke(); }
    g.fillStyle = trim; g.beginPath(); g.roundRect(496.4, 164, 7.2, 24, 3.2); g.fill(); g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = .9; g.stroke();
    }
    if (mark) { g.font = `500 15px ${font}`; g.textAlign = 'left'; g.fillStyle = ink; if (back) { g.textAlign = 'center'; g.fillText(mark, 500, 706); } else g.fillText(mark, 562, 246); }
    return out;
  }
  // Four colourways. Quiet and Bold: the twelve colours of the film in that style (film.js). Night and Stone: one tone from light to dark, and the longest
  // month in colour.
  const tone = (a, b, n = 12) => { const v = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)), p = v(a), q = v(b); return Array.from({length: n}, (_, i) => '#' + p.map((x, k) => Math.round(x + (q[k] - x) * i / (n - 1)).toString(16).padStart(2, '0')).join('')); };
  const WAYS = {
    quiet: {name: 'Quiet', film: true}, bold: {name: 'Bold', film: true},
    night: {name: 'Night', paper: '#A9ADB2', text: '#141518', base: '#17191D', line: '#E9EAE8', run: '#FF6A3A', trim: '#8B8F96', tones: ['#474D58', '#121316'], best: '#FF6A3A', dots: ['#17191D', '#474D58', '#FF6A3A']},
    stone: {name: 'Stone', paper: '#6F7872', text: '#F4F4EF', base: '#D9D8D0', line: '#24262A', run: '#1F4BE0', trim: '#8E8E88', tones: ['#CBCAC1', '#8C8A80'], best: '#1F4BE0', dots: ['#D9D8D0', '#8C8A80', '#1F4BE0']},
  };
  const wayOf = key => { const s = WAYS[key].film && window.TrainFilm.STYLES[key]; return s ? {...WAYS[key], ...s.jersey, months: s.tones} : WAYS[key]; };
  // The design sheet, 1080 × 1920: front above, back below.
  function sheet(g, J, film, year, key = 'quiet') {
    const w = wayOf(key), best = film.months.reduce((a, m) => m.km > film.months[a].km ? m.m : a, 0), colors = w.tones ? tone(...w.tones).map((c, i) => i === best ? w.best : c) : w.months;
    const font = window.TrainFilm.FAM, plain = c => k => { k.fillStyle = c; k.fillRect(-500, 0, 2000, 950); }, common = {sleeve: plain(w.base), collar: w.base, inside: w.base, trim: w.trim, font, ink: w.line};
    const front = J.make({...common, mark: String(year), torso: (k, R) => { plain(w.base)(k); film.stripes(k, {x: R.x, y: 284, w: R.w, h: 640}, {colors, amp: 92, min: 21, foot: 84}); }});
    const rear = J.make({...common, back: true, mark: `${Math.round(film.stats.used.reduce((s, x) => s + film.stats.total(x), 0)).toLocaleString('en-US')} km`, torso: k => { plain(w.base)(k); film.routes(k, {x: 330, y: 220, w: 340, h: 380}, {ink: w.line, run: w.run, width: 2.6, alpha: 0.62}); }});
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = w.paper; g.fillRect(0, 0, 1080, 1920);
    const put = (c, y, s = 0.86) => { g.save(); g.shadowColor = 'rgba(0,0,0,.28)'; g.shadowBlur = 46; g.shadowOffsetY = 26; g.drawImage(c, 540 - 500 * s, y, 1000 * s, 950 * s); g.restore(); };
    put(front, 132); put(rear, 918);
    g.fillStyle = w.text; g.textBaseline = 'alphabetic'; const t = (s, x, y, px, al = 'left') => { g.font = `500 ${px}px ${font}`; if ('letterSpacing' in g) g.letterSpacing = `${-0.01 * px}px`; g.textAlign = al; g.fillText(s, x, y); };
    t(String(year), 56, 136, 44); t(w.name, 1024, 136, 44, 'right');
    const long = new Date(2026, best, 1).toLocaleDateString('en-GB', {month: 'long'});
    t(`Front: altitude, month by month${w.best ? `. ${long}, the longest, in colour` : ''}`, 56, 1804, 30); t(`Back: the roads around ${film.sheets[0].place || 'home'}`, 56, 1846, 30);
  }
  window.TrainJersey = {load, sheet, WAYS, wayOf, S, W, H, BODY, both, NECK};
})();
