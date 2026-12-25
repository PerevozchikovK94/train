// Exercise pictures for the strength guide: a side-view stick figure in two poses (start → end), drawn from a few
// points per pose — hip, torso angle, where the feet and hands go; knees and elbows come from two-segment IK, so
// every limb keeps its length. The figure faces right, the floor is y = 60 in a 64×64 box. In the app the two poses
// morph into each other (SMIL on the path `d`, same commands in both); `frame` gives one still pose.
(function () {
  const TH = 13, SH = 13, TO = 16, UA = 8, FA = 7, NECK = 2.2, HEAD = 6.5, HR = 4;
  const rad = a => a * Math.PI / 180, r1 = n => Math.round(n * 10) / 10;
  const up = (p, a, l) => [p[0] + l * Math.sin(rad(a)), p[1] - l * Math.cos(rad(a))];
  // knee or elbow between a and b: of the two solutions take the one on side `bend` (x+ x- y+ y-)
  function ik(a, b, l1, l2, bend) {
    let dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 0.01;
    const max = l1 + l2 - 0.01, min = Math.abs(l1 - l2) + 0.01;
    if (d > max) { b = [a[0] + dx / d * max, a[1] + dy / d * max]; d = max; dx = b[0] - a[0]; dy = b[1] - a[1]; }
    if (d < min) d = min;
    const k = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
    const px = a[0] + k * dx / d, py = a[1] + k * dy / d, nx = -dy / d, ny = dx / d;
    const c1 = [px + h * nx, py + h * ny], c2 = [px - h * nx, py - h * ny];
    const ax = bend[0] === 'x' ? 0 : 1, s = bend[1] === '+' ? 1 : -1;
    return [(c1[ax] - c2[ax]) * s >= 0 ? c1 : c2, b];
  }
  function solve(f) {
    const hip = f.hip, sh = up(hip, f.to, TO), hd = f.hd ?? f.to;
    const neck = up(sh, hd, NECK), head = up(sh, hd, HEAD);
    const handAt = typeof f.hand === 'function' ? f.hand(sh) : f.hand;
    const [k1, a1] = ik(hip, f.foot, TH, SH, f.kb || 'x+');
    const t1 = f.toe || [a1[0] + (f.tf?.[0] ?? 3.5), a1[1] + (f.tf?.[1] ?? 0)];
    const leg2 = f.foot2 ? ik(hip, f.foot2, TH, SH, f.kb2 || 'x+') : null;
    const t2 = leg2 ? (f.toe2 || [leg2[1][0] + (f.tf2?.[0] ?? 3.5), leg2[1][1] + (f.tf2?.[1] ?? 0)]) : null;
    const [el, hand] = ik(sh, handAt, UA, FA, f.eb || 'y+');
    return {hip, sh, neck, head, k1, a1, t1, leg2, t2, el, hand, to: f.to};
  }
  const P = pts => 'M' + pts.map(p => r1(p[0]) + ' ' + r1(p[1])).join(' L');
  // one pose → the shapes that move (same structure for every pose of an exercise)
  function shapes(f, props) {
    const j = solve(f), out = {body: P([j.t1, j.a1, j.k1, j.hip, j.sh, j.neck]), arm: P([j.sh, j.el, j.hand]), head: j.head};
    if (j.leg2) out.leg = P([j.hip, j.leg2[0], j.leg2[1], j.t2]);
    const at = w => w === 'sh' ? [j.sh[0] - 5.5 * Math.cos(rad(j.to ?? 0)), j.sh[1] + 1.5] : w === 'knee' ? [j.k1[0], j.k1[1] - 2.5] : w === 'hip' ? [j.hip[0] + 2, j.hip[1] - 2] : j.hand;
    out.props = (props || []).map(p => p.t === 'plate' || p.t === 'db' ? {...p, c: at(p.at)} : p.t === 'cable' ? {...p, b: j.hand} : p);
    return out;
  }
  const SPLINE = 'keyTimes="0;0.5;1" calcMode="spline" keySplines="0.45 0 0.55 1;0.45 0 0.55 1"';
  const anim = (attr, a, b, dur) => a === b ? '' : `<animate attributeName="${attr}" values="${a};${b};${a}" dur="${dur}s" repeatCount="indefinite" ${SPLINE}/>`;
  function svg(id, {frame = null, size = 64, cls = ''} = {}) {
    const E = POSES[id]; if (!E) return '';
    const fr = E.f.length === 1 ? [E.f[0], E.f[0]] : E.f;
    const A = shapes(fr[frame === 1 ? 1 : 0], E.props), B = shapes(fr[frame === 0 ? 0 : 1], E.props), dur = E.dur || 2.6, still = frame != null || A.body === B.body && A.arm === B.arm;
    const path = (k, w) => A[k] ? `<path d="${(frame === 1 ? B : A)[k]}" stroke-width="${w}">${still ? '' : anim('d', A[k], B[k], dur)}</path>` : '';
    const circ = (a, b, r, extra = '') => `<circle cx="${r1(a[0])}" cy="${r1(a[1])}" r="${r}" ${extra}>${still ? '' : anim('cx', r1(a[0]), r1(b[0]), dur) + anim('cy', r1(a[1]), r1(b[1]), dur)}</circle>`;
    const fixed = (E.props || []).map(p => p.t === 'box' ? `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="1.5" class="sv-prop"/>`
      : p.t === 'water' ? `<path d="M2 ${p.y} ${Array.from({length: 8}, (_, i) => `Q${r1(5.75 + i * 7.5)} ${p.y - 1.6} ${r1(9.5 + i * 7.5)} ${p.y}`).join(' ')}" class="sv-water"/>`
      : p.t === 'line' ? `<path d="${P(p.pts)}" class="sv-prop"/>` : '').join('');
    const moving = A.props.map((p, i) => {
      const q = B.props[i];
      if (p.t === 'plate') return circ(frame === 1 ? q.c : p.c, q.c, p.r || 5.5, 'class="sv-plate"');
      if (p.t === 'db') return circ(frame === 1 ? q.c : p.c, q.c, 2.6, 'class="sv-db"');
      if (p.t === 'cable') { const a = frame === 1 ? q.b : p.b; return `<path d="${P([p.from, a])}" class="sv-cable">${still ? '' : anim('d', P([p.from, p.b]), P([p.from, q.b]), dur)}</path>`; }
      return '';
    }).join('');
    const h0 = frame === 1 ? B.head : A.head;
    return `<svg class="sv ${cls}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">`
      + `${E.props?.some(p => p.t === 'water') ? '' : '<path d="M4 60.8 L60 60.8" class="sv-floor"/>'}${fixed}${path('leg', 2.6)}${path('body', 3)}${moving}${path('arm', 2.6)}`
      + `${circ(h0, B.head, HR, 'fill="currentColor" stroke="none"')}</svg>`;
  }

  // ---------- poses (facing right; floor y = 60) ----------
  const stand = {hip: [32, 34], to: 0, foot: [32, 60]};
  const hang = sh => [sh[0] + 1, sh[1] + 14.6];
  const POSES = {
    back_squat: {props: [{t: 'plate', at: 'sh', r: 5}], f: [
      {...stand, hand: sh => [sh[0] - 5, sh[1] + 1], eb: 'y+'},
      {hip: [23.5, 46.5], to: 40, foot: [32, 60], hand: sh => [sh[0] - 5, sh[1] + 1], eb: 'y+'}]},
    goblet_squat: {props: [{t: 'db'}], f: [
      {...stand, hand: sh => [sh[0] + 5, sh[1] + 5], eb: 'y+'},
      {hip: [24, 47], to: 24, foot: [32, 60], hand: sh => [sh[0] + 5, sh[1] + 5], eb: 'y+'}]},
    pause_squat: {f: [
      {...stand, hand: sh => [sh[0] + 14, sh[1] + 3], eb: 'y+'},
      {hip: [24, 47], to: 32, foot: [32, 60], hand: sh => [sh[0] + 14.5, sh[1] + 1], eb: 'y+'}]},
    rdl: {props: [{t: 'plate'}], f: [
      {...stand, hand: hang},
      {hip: [26, 35.5], to: 74, foot: [32, 60], hand: sh => [sh[0] + 0.5, sh[1] + 15]}]},
    db_rdl: {props: [{t: 'db'}], f: [
      {...stand, hand: hang},
      {hip: [26, 35.5], to: 74, foot: [32, 60], hand: sh => [sh[0] + 0.5, sh[1] + 15]}]},
    sl_rdl: {props: [{t: 'db'}], f: [
      {...stand, foot2: [30, 59], tf2: [3.5, 0], hand: hang},
      {hip: [29, 34.5], to: 78, foot: [33, 60], foot2: [4, 32], kb2: 'y+', tf2: [0, 3], hand: sh => [sh[0], sh[1] + 15]}]},
    sl_bridge: {f: [
      {hip: [31, 56.5], to: -97, hd: -100, foot: [44, 60], kb: 'y-', foot2: [55, 47], kb2: 'y-', tf2: [2.5, -2.5], hand: [27, 59.5], eb: 'y-'},
      {hip: [31, 46], to: -132, hd: -104, foot: [44, 60], kb: 'y-', foot2: [56, 35], kb2: 'y-', tf2: [2.5, -2.5], hand: [27, 59.5], eb: 'y-'}]},
    split_squat: {props: [{t: 'box', x: 6, y: 46, w: 13, h: 14}, {t: 'db'}], f: [
      {hip: [30, 34.5], to: 6, foot: [39, 60], foot2: [14, 46], kb2: 'y+', toe2: [11, 46], hand: hang},
      {hip: [27, 44.5], to: 12, foot: [38.5, 60], foot2: [14, 46], kb2: 'y+', toe2: [11, 46], hand: hang}]},
    step_up: {props: [{t: 'box', x: 34, y: 47, w: 18, h: 13}], f: [
      {hip: [29, 34], to: 4, foot: [29, 60], foot2: [40, 47], kb2: 'x+', hand: hang},
      {hip: [40, 21.5], to: 4, foot: [40, 47], foot2: [45, 36], kb2: 'y-', tf2: [3, 1], hand: hang}]},
    rev_lunge: {f: [
      {...stand, foot2: [31, 60], hand: sh => [sh[0] - 1, sh[1] + 14.5]},
      {hip: [29, 45], to: 4, foot: [37, 60], foot2: [11, 60], kb2: 'y+', toe2: [8, 60], hand: sh => [sh[0] - 1, sh[1] + 14.5]}]},
    calf_stand: {props: [{t: 'box', x: 26, y: 56, w: 14, h: 4}, {t: 'plate', at: 'sh', r: 5}], f: [
      {hip: [31, 30], to: 0, foot: [31, 56], toe: [35, 56], hand: sh => [sh[0] - 5, sh[1] + 1]},
      {hip: [31, 26.5], to: 0, foot: [31.5, 52.5], toe: [35.5, 56], hand: sh => [sh[0] - 5, sh[1] + 1]}]},
    calf_seated: {props: [{t: 'box', x: 10, y: 47, w: 20, h: 13}, {t: 'plate', at: 'knee', r: 5}], f: [
      {hip: [24, 46.5], to: 0, foot: [37, 60], kb: 'y-', toe: [41, 60], hand: [36, 42.5]},
      {hip: [24, 46.5], to: 0, foot: [37, 56.5], kb: 'y-', toe: [41, 60], hand: [36, 39.5]}]},
    calf_single: {props: [{t: 'line', pts: [[54, 8], [54, 60]]}], f: [
      {...stand, foot2: [26, 53], kb2: 'x+', tf2: [3, 1], hand: [52, 25]},
      {hip: [32, 30.5], to: 0, foot: [32.5, 56.5], toe: [36, 60], foot2: [26, 49.5], kb2: 'x+', tf2: [3, 1], hand: [52, 22]}]},
    pogo: {dur: 0.9, f: [
      {hip: [32, 35], to: 4, foot: [32.5, 60], hand: sh => [sh[0] - 3, sh[1] + 14]},
      {hip: [32, 29], to: 2, foot: [32.5, 55], toe: [35, 57.5], hand: sh => [sh[0] + 2, sh[1] + 14]}]},
    a_skip: {dur: 1.4, f: [
      {...stand, foot2: [31, 60], hand: sh => [sh[0] + 4, sh[1] + 14]},
      {hip: [32, 32], to: 2, foot: [32.5, 58], toe: [35, 60], foot2: [42, 45], kb2: 'y-', tf2: [3, 0], hand: sh => [sh[0] - 6, sh[1] + 12]}]},
    box_jump: {dur: 1.8, props: [{t: 'box', x: 40, y: 44, w: 18, h: 16}], f: [
      {hip: [20, 46], to: 42, foot: [27, 60], hand: sh => [sh[0] - 11, sh[1] + 9], eb: 'y-'},
      {hip: [42, 32.5], to: 32, foot: [49, 44], hand: sh => [sh[0] + 13, sh[1] + 3]}]},
    lat_pulldown: {props: [{t: 'box', x: 18, y: 47, w: 16, h: 13}, {t: 'cable', from: [36, 2]}], f: [
      {hip: [26, 46.5], to: -8, foot: [40, 60], kb: 'y-', hand: sh => [sh[0] + 4, sh[1] - 14.5], eb: 'x-'},
      {hip: [26, 46.5], to: -14, foot: [40, 60], kb: 'y-', hand: sh => [sh[0] + 4, sh[1] - 2], eb: 'y+'}]},
    db_row: {props: [{t: 'db'}], f: [
      {hip: [25, 36], to: 68, foot: [32, 60], hand: sh => [sh[0], sh[1] + 15]},
      {hip: [25, 36], to: 68, foot: [32, 60], hand: sh => [sh[0] - 5, sh[1] + 5], eb: 'y-'}]},
    inverted_row: {props: [{t: 'line', pts: [[38, 30], [62, 30]]}, {t: 'line', pts: [[59, 30], [59, 60]]}], f: [
      {hip: [31.5, 50.5], to: 68.5, foot: [8, 60], kb: 'y-', toe: [8, 56.5], hand: [50, 30.5]},
      {hip: [30.3, 45.8], to: 57, foot: [8, 60], kb: 'y-', toe: [8, 56.5], hand: [50, 30.5], eb: 'y+'}]},
    db_press: {props: [{t: 'box', x: 10, y: 46.5, w: 32, h: 3}, {t: 'line', pts: [[14, 49.5], [14, 60]]}, {t: 'line', pts: [[38, 49.5], [38, 60]]}, {t: 'db'}], f: [
      {hip: [36, 44], to: -90, hd: -90, foot: [48, 60], kb: 'y-', hand: sh => [sh[0] + 1, sh[1] - 15]},
      {hip: [36, 44], to: -90, hd: -90, foot: [48, 60], kb: 'y-', hand: sh => [sh[0] + 1.5, sh[1] - 5], eb: 'y+'}]},
    pushup: {f: [
      {hip: [29.3, 50.7], to: 68.8, hd: 72, foot: [5, 60], kb: 'y+', toe: [7.5, 60], hand: [44, 60]},
      {hip: [30.6, 55.6], to: 80.5, hd: 82, foot: [5, 60], kb: 'y+', toe: [7.5, 60], hand: [44, 60], eb: 'y-'}]},
    side_plank: {f: [
      {hip: [28.5, 55], to: 79, hd: 82, foot: [3, 60], kb: 'y+', toe: [6, 60], hand: [51, 60], eb: 'y+'}]},
    pallof: {props: [{t: 'line', pts: [[4, 14], [4, 60]]}, {t: 'cable', from: [4, 28]}], f: [
      {hip: [32, 35], to: 0, foot: [33, 60], foot2: [29, 60], hand: sh => [sh[0] + 3, sh[1] + 7], eb: 'y+'},
      {hip: [32, 35], to: 0, foot: [33, 60], foot2: [29, 60], hand: sh => [sh[0] + 14.5, sh[1] + 2.5]}]},
    dead_bug: {f: [
      {hip: [36, 56.5], to: -90, hd: -92, foot: [48.5, 43.5], kb: 'y-', tf: [0, -3], hand: sh => [sh[0], sh[1] - 15]},
      {hip: [36, 56.5], to: -90, hd: -92, foot: [61, 54], kb: 'y-', tf: [2, -3], hand: sh => [sh[0] - 14.5, sh[1] - 3], eb: 'y-'}]},
    y_raise: {f: [
      {hip: [36, 57.5], to: -90, hd: -86, foot: [62, 58.5], kb: 'y-', tf: [0, 2.5], hand: sh => [sh[0] - 14.5, sh[1] + 2], eb: 'y+'},
      {hip: [36, 57.5], to: -88, hd: -82, foot: [62, 58.5], kb: 'y-', tf: [0, 2.5], hand: sh => [sh[0] - 14, sh[1] - 5], eb: 'y+'}]},
    // ---------- warm-up before a run: hips and pelvis ----------
    leg_swing: {dur: 1.6, f: [
      {hip: [31, 34], to: 0, foot: [31, 60], foot2: [49.5, 56], kb2: 'x+', tf2: [3, -1.5], hand: hang},
      {hip: [31, 34], to: 2, foot: [31, 60], foot2: [12.5, 56], kb2: 'x+', tf2: [2.5, 1.5], hand: sh => [sh[0] + 3, sh[1] + 14.5]}]},
    glute_bridge: {f: [
      {hip: [31, 56.5], to: -97, hd: -100, foot: [44, 60], kb: 'y-', hand: [27, 59.5], eb: 'y-'},
      {hip: [31, 46], to: -132, hd: -104, foot: [44, 60], kb: 'y-', hand: [27, 59.5], eb: 'y-'}]},
    side_leg_raise: {f: [
      {hip: [29, 57], to: 90, hd: 96, foot: [3.5, 57.5], kb: 'y+', tf: [-0.5, -3], foot2: [1, 55.5], kb2: 'y-', tf2: [-0.5, -3], hand: [52, 60], eb: 'y-'},
      {hip: [29, 57], to: 90, hd: 96, foot: [3.5, 57.5], kb: 'y+', tf: [-0.5, -3], foot2: [5, 41], kb2: 'y-', tf2: [-1.5, -2.5], hand: [52, 60], eb: 'y-'}]},
    bird_dog: {dur: 3, f: [
      {hip: [25, 44], to: 90, hd: 100, foot: [13, 59.5], kb: 'y+', tf: [-3, 0.5], foot2: [13, 59.5], kb2: 'y+', tf2: [-3, 0.5], hand: [42, 60]},
      {hip: [25, 44], to: 90, hd: 96, foot: [13, 59.5], kb: 'y+', tf: [-3, 0.5], foot2: [-1, 43], kb2: 'y-', tf2: [-1.5, -2.5], hand: sh => [sh[0] + 15, sh[1] - 1]}]},
    march: {dur: 2.2, f: [
      {...stand, foot2: [31, 60], hand: sh => [sh[0] + 3, sh[1] + 14.5]},
      {hip: [32, 34], to: 0, foot: [32, 60], foot2: [43, 46], kb2: 'y-', tf2: [3, 0], hand: sh => [sh[0] - 6, sh[1] + 12]}]},
    // ---------- swim drills: a side view at the surface (water line y = 30) ----------
    catch_up: {props: [{t: 'water', y: 31}], f: [
      {hip: [27, 34], to: 90, hd: 96, foot: [2, 33.5], kb: 'y+', tf: [-3, 0.5], hand: sh => [sh[0] + 15, sh[1] + 0.5]},
      {hip: [27, 34], to: 90, hd: 96, foot: [2, 36.5], kb: 'y+', tf: [-3, 0.5], hand: sh => [sh[0] + 2, sh[1] + 14.8], eb: 'x+'}]},
    fingertip_drag: {props: [{t: 'water', y: 31}], f: [
      {hip: [27, 34], to: 90, hd: 96, foot: [2, 34], kb: 'y+', tf: [-3, 0.5], hand: sh => [sh[0] - 14.5, sh[1] - 0.5], eb: 'y-'},
      {hip: [27, 34], to: 90, hd: 96, foot: [2, 35], kb: 'y+', tf: [-3, 0.5], hand: sh => [sh[0] + 9, sh[1] - 1], eb: 'y-'}]},
    side_kick: {dur: 0.9, props: [{t: 'water', y: 31}], f: [
      {hip: [27, 34], to: 90, hd: 84, foot: [2, 31], kb: 'y+', tf: [-3, 0.5], hand: sh => [sh[0] + 15, sh[1] + 0.5]},
      {hip: [27, 34], to: 90, hd: 84, foot: [2, 38.5], kb: 'y+', tf: [-3, -0.5], hand: sh => [sh[0] + 15, sh[1] + 0.5]}]},
    kick_board: {dur: 0.9, props: [{t: 'water', y: 31}, {t: 'box', x: 52, y: 31.5, w: 11, h: 2.6}], f: [
      {hip: [26, 34], to: 88, hd: 62, foot: [1.5, 32], kb: 'y+', tf: [-3, 0.5], hand: [55, 31.5]},
      {hip: [26, 34], to: 88, hd: 62, foot: [1.5, 38.5], kb: 'y+', tf: [-3, -0.5], hand: [55, 31.5]}]},
    streamline: {props: [{t: 'water', y: 31}], f: [
      {hip: [27, 35], to: 90, hd: 92, foot: [1.5, 35.5], kb: 'y+', tf: [-3, 0], hand: sh => [sh[0] + 15, sh[1] - 1.5]}]},
  };
  const api = {svg, ids: Object.keys(POSES)};
  if (typeof window !== 'undefined') window.TrainStrengthSVG = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
