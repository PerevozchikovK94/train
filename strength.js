// Strength sessions: which exercises, sets, reps and RIR for one gym session — from the plan's goal and sports, the
// block phase, the time there is, the equipment, the day after, the gap since the last one and the injury flag.
// Every choice carries the number of the rule it comes from (rules.ts §H, research notes 04). No weights: the load is
// set by reps in reserve. Pure functions; the app passes the context and `L` for the language.
(function () {
  // need: 0 — nothing (a step, a wall, the floor), 1 — dumbbells, 2 — a gym (barbell, cables, a box)
  const LVL = {none: 0, db: 1, gym: 2};
  const EX = {
    back_squat: {pattern: 'squat', need: 2, deepHip: true, ru: 'Присед со штангой', en: 'Back squat',
      cues: [['Штанга на верх спины, стопы на ширине плеч, носки чуть врозь', 'Bar on the upper back, feet shoulder-width, toes slightly out'], ['Вниз — таз назад и вниз, колени идут по линии носков', 'Down: hips back and down, knees track over the toes'], ['Вверх — мощно, грудь и таз поднимаются вместе', 'Up: drive hard, chest and hips rise together']],
      fault: ['Колени заваливаются внутрь или пятки отрываются', 'Knees cave in or heels lift']},
    goblet_squat: {pattern: 'squat', need: 1, deepHip: true, ru: 'Гоблет-присед', en: 'Goblet squat',
      cues: [['Гантель вертикально у груди, локти вниз', 'Dumbbell upright at the chest, elbows down'], ['Садись между пяток, спина ровная', 'Sit down between the heels, back straight'], ['Внизу локти касаются коленей изнутри — и вверх', 'At the bottom elbows touch the knees from inside — then up']],
      fault: ['Округлённая спина и гантель уходит от груди', 'Rounded back, the dumbbell drifts off the chest']},
    pause_squat: {pattern: 'squat', need: 0, deepHip: true, ru: 'Присед с паузой', en: 'Pause squat',
      cues: [['Руки вперёд для баланса', 'Arms forward for balance'], ['Внизу пауза 2–3 с, без расслабления', 'Hold 2–3 s at the bottom, stay tight'], ['Вверх — быстро', 'Up — fast']],
      fault: ['«Падать» вниз без контроля', 'Dropping into the bottom without control']},
    rdl: {pattern: 'hinge', need: 2, ru: 'Румынская тяга', en: 'Romanian deadlift',
      cues: [['Колени чуть согнуты и почти не двигаются', 'Knees soft and nearly still'], ['Таз назад, штанга скользит по бёдрам до середины голени', 'Hips back, the bar slides down the thighs to mid-shin'], ['Вверх — толкни таз вперёд, сожми ягодицы', 'Up: push the hips forward, squeeze the glutes']],
      fault: ['Округлённая поясница; тянуть спиной, а не тазом', 'Rounded lower back; lifting with the back, not the hips']},
    db_rdl: {pattern: 'hinge', need: 1, ru: 'Румынская тяга с гантелями', en: 'Dumbbell Romanian deadlift',
      cues: [['Гантели у бёдер, колени мягкие', 'Dumbbells at the thighs, knees soft'], ['Таз назад до натяжения задней поверхности бедра', 'Hips back until the hamstrings stretch'], ['Вверх — таз вперёд, спина ровная', 'Up: hips forward, back flat']],
      fault: ['Гантели уходят от ног вперёд', 'Dumbbells drifting away from the legs']},
    sl_rdl: {pattern: 'hinge', need: 0, single: true, ru: 'Тяга на одной ноге', en: 'Single-leg Romanian deadlift',
      cues: [['Опорное колено мягкое, свободная нога уходит назад', 'Standing knee soft, the free leg reaches back'], ['Корпус и нога — одна линия, таз ровно', 'Torso and leg in one line, hips level'], ['С гантелью в руке — тяжелее; можно держаться за стену', 'Holding a dumbbell makes it harder; a hand on the wall is fine']],
      fault: ['Таз раскрывается в сторону', 'The hip opens out to the side']},
    sl_bridge: {pattern: 'hinge', need: 0, single: true, ru: 'Ягодичный мост на одной ноге', en: 'Single-leg glute bridge',
      cues: [['Пятка опорной ноги ближе к ягодицам', 'Heel of the working leg close to the glutes'], ['Подними таз до прямой линии плечо–колено', 'Lift the hips to a straight shoulder–knee line'], ['Вверху пауза 1–2 с, таз не перекашивается', 'Hold 1–2 s at the top, hips level']],
      fault: ['Прогиб в пояснице вместо работы ягодиц', 'Arching the lower back instead of using the glutes']},
    split_squat: {pattern: 'single', need: 1, deepHip: true, ru: 'Болгарский сплит-присед', en: 'Bulgarian split squat',
      cues: [['Задняя нога на скамье, передняя — на шаг вперёд', 'Rear foot on a bench, front foot a stride ahead'], ['Опускайся вертикально, колено идёт по линии носка', 'Lower straight down, the knee tracks over the toes'], ['Вверх через пятку передней ноги', 'Up through the front heel']],
      fault: ['Слишком короткий шаг — колено далеко за носком', 'Too short a stance — the knee far past the toes']},
    step_up: {pattern: 'single', need: 0, ru: 'Зашагивание на тумбу', en: 'Step-up',
      cues: [['Тумба или ступенька — колено под 90° или чуть выше', 'Box or step — knee at about 90° or a bit higher'], ['Толкайся верхней ногой, нижняя не помогает', 'Push through the top leg, the bottom one doesn’t help'], ['Вниз медленно, 2–3 с', 'Step down slowly, 2–3 s']],
      fault: ['Отталкиваться нижней ногой', 'Bouncing off the bottom leg']},
    rev_lunge: {pattern: 'single', need: 0, deepHip: true, ru: 'Обратный выпад', en: 'Reverse lunge',
      cues: [['Шаг назад, заднее колено почти касается пола', 'Step back, the rear knee almost touches the floor'], ['Корпус вертикально, вес на передней ноге', 'Torso upright, weight on the front leg'], ['Вернись толчком передней пятки', 'Return by pushing through the front heel']],
      fault: ['Колено передней ноги заваливается внутрь', 'Front knee caving in']},
    calf_stand: {pattern: 'calf', need: 1, ru: 'Подъёмы на носки стоя', en: 'Standing calf raise',
      cues: [['Носки на краю ступеньки, пятки свободны', 'Balls of the feet on a step, heels free'], ['Вверх до конца, пауза 1 с', 'All the way up, hold 1 s'], ['Вниз медленно, ниже уровня ступеньки', 'Down slowly, below the step']],
      fault: ['Пружинить внизу и сокращать амплитуду', 'Bouncing at the bottom, cutting the range']},
    calf_seated: {pattern: 'calf', need: 1, ru: 'Подъёмы на носки сидя', en: 'Seated calf raise',
      cues: [['Колени под 90°, вес на коленях (гантель или тренажёр)', 'Knees at 90°, weight on the knees (dumbbell or machine)'], ['Так работает камбаловидная — главная мышца для бега', 'This works the soleus — the key calf muscle for running'], ['Медленно вниз, пауза вверху', 'Slow down, pause at the top']],
      fault: ['Слишком лёгкий вес — нужен такой, чтобы 10–12 было трудно', 'Too light — pick a load where 10–12 is hard']},
    calf_single: {pattern: 'calf', need: 0, ru: 'Подъёмы на носок на одной ноге', en: 'Single-leg calf raise',
      cues: [['Рука на стене только для равновесия', 'A hand on the wall only for balance'], ['Вверх до конца, вниз 2–3 с', 'All the way up, 2–3 s down'], ['Колено прямое; с согнутым — больше камбаловидной', 'Knee straight; with a bent knee it hits the soleus more']],
      fault: ['Помогать рукой', 'Pulling with the hand']},
    pogo: {pattern: 'plyo', need: 0, impact: true, ru: 'Пого-прыжки', en: 'Pogo hops',
      cues: [['Мелкие быстрые прыжки на носках, колени почти прямые', 'Small quick hops on the balls of the feet, knees nearly straight'], ['Земля — как горячая: минимум времени касания', 'Hot floor: as little ground time as possible'], ['Остановись, если прыжки стали тяжёлыми или шумными', 'Stop when the hops get heavy or loud']],
      fault: ['Приземляться на пятки', 'Landing on the heels']},
    a_skip: {pattern: 'plyo', need: 0, impact: true, ru: 'Скиппинг (A-skip)', en: 'A-skip',
      cues: [['Колено вверх до бедра параллельно полу', 'Knee up until the thigh is level'], ['Стопа «загребает» под себя, касание на носок', 'Foot strikes down under you, land on the forefoot'], ['Ритм важнее высоты; руки работают как в беге', 'Rhythm over height; arms as in running']],
      fault: ['Наклон корпуса назад', 'Leaning back']},
    box_jump: {pattern: 'plyo', need: 2, impact: true, ru: 'Запрыгивание на тумбу', en: 'Box jump',
      cues: [['Тумба 40–60 см; мах руками и прыжок', 'Box 40–60 cm; swing the arms and jump'], ['Приземляйся мягко, в полуприсед', 'Land softly in a half squat'], ['Вниз — шагом, не прыжком', 'Step down, don’t jump down']],
      fault: ['Слишком высокая тумба и приземление в глубокий присед', 'A box so high you land in a deep squat']},
    lat_pulldown: {pattern: 'pull', need: 2, upper: true, ru: 'Тяга верхнего блока', en: 'Lat pulldown',
      cues: [['Хват чуть шире плеч, корпус слегка назад', 'Grip just wider than the shoulders, lean back slightly'], ['Тяни к верху груди, локти вниз', 'Pull to the upper chest, elbows down'], ['Вверх под контролем, плечи не к ушам', 'Up under control, shoulders away from the ears']],
      fault: ['Раскачиваться корпусом', 'Swinging the torso']},
    db_row: {pattern: 'pull', need: 1, upper: true, ru: 'Тяга гантели в наклоне', en: 'Dumbbell row',
      cues: [['Наклон с ровной спиной, свободная рука на колене или скамье', 'Hinge with a flat back, free hand on the knee or a bench'], ['Тяни гантель к тазу, локоть вдоль корпуса', 'Pull the dumbbell to the hip, elbow along the body'], ['Пауза вверху, вниз медленно', 'Pause at the top, lower slowly']],
      fault: ['Тянуть плечом к уху', 'Shrugging the shoulder up']},
    inverted_row: {pattern: 'pull', need: 0, upper: true, ru: 'Тяга лёжа под столом', en: 'Inverted row',
      cues: [['Крепкий стол или низкая перекладина, тело прямое', 'A sturdy table or low bar, body straight'], ['Тяни грудь к краю, лопатки сводятся', 'Pull the chest to the edge, shoulder blades together'], ['Чем вертикальнее тело — тем легче', 'The more upright the body, the easier']],
      fault: ['Провисший таз', 'Sagging hips']},
    db_press: {pattern: 'push', need: 1, upper: true, ru: 'Жим гантелей лёжа', en: 'Dumbbell bench press',
      cues: [['Лопатки сведены, стопы на полу', 'Shoulder blades together, feet on the floor'], ['Опускай до уровня груди, локти под 45°', 'Lower to chest level, elbows at about 45°'], ['Вверх — мощно', 'Press up hard']],
      fault: ['Локти в стороны под 90°', 'Elbows flared to 90°']},
    pushup: {pattern: 'push', need: 0, upper: true, ru: 'Отжимания', en: 'Push-ups',
      cues: [['Ладони под плечами, тело — одна линия', 'Hands under the shoulders, body in one line'], ['Грудь почти до пола, локти под 45°', 'Chest nearly to the floor, elbows at about 45°'], ['Тяжело — руки на скамью; легко — пауза внизу', 'Too hard: hands on a bench; too easy: pause at the bottom']],
      fault: ['Провисший таз', 'Sagging hips']},
    pallof: {pattern: 'core', need: 1, ru: 'Паллоф-пресс', en: 'Pallof press',
      cues: [['Блок или резина сбоку на уровне груди', 'Cable or band to the side at chest height'], ['Выжми руки вперёд и не дай корпусу повернуться', 'Press the hands out and don’t let the torso turn'], ['Пауза 2 с с прямыми руками', 'Hold 2 s with straight arms']],
      fault: ['Поворачиваться за тросом', 'Rotating towards the cable']},
    side_plank: {pattern: 'core', need: 0, ru: 'Боковая планка', en: 'Side plank',
      cues: [['Локоть под плечом, тело — прямая линия', 'Elbow under the shoulder, body in a straight line'], ['Таз вверх, не провисать', 'Hips up, don’t sag'], ['Тяжело — с коленей', 'Too hard: from the knees']],
      fault: ['Таз уходит назад', 'Hips drifting back']},
    dead_bug: {pattern: 'core', need: 0, ru: 'Мёртвый жук', en: 'Dead bug',
      cues: [['Поясница прижата к полу всё время', 'Lower back pressed to the floor the whole time'], ['Разноимённые рука и нога уходят к полу', 'Opposite arm and leg reach towards the floor'], ['Медленно, выдох на опускании', 'Slow, breathe out as you lower']],
      fault: ['Поясница отрывается от пола', 'Lower back lifting off']},
    y_raise: {pattern: 'shoulder', need: 0, upper: true, ru: 'Y-подъёмы лёжа', en: 'Prone Y raise',
      cues: [['Лёжа на животе, руки буквой Y, большие пальцы вверх', 'Face down, arms in a Y, thumbs up'], ['Подними руки за счёт лопаток, не поясницы', 'Lift the arms with the shoulder blades, not the lower back'], ['Пауза 2 с вверху; можно с бутылками воды', 'Hold 2 s at the top; water bottles add load']],
      fault: ['Задирать голову', 'Cranking the head up']},
  };
  // rules the session cites (numbers and grades as in rules.ts)
  const R = {
    13: ['B', 'Мало ударной нагрузки (вел и плавание) — прыжки и тяжёлая силовая нужны костям.', 'Little impact (cycling and swimming) — jumps and heavy lifting are what bones need.'],
    14: ['C', 'Бегунам 35+ — тяжёлые подъёмы на носки, сидя и стоя.', 'Runners over 35: heavy calf raises, seated and standing.'],
    35: ['A/B', 'После паузы до 3–4 недель — та же программа; веса меньше максимум на 5–10%.', 'After a break of up to 3–4 weeks: the same program, loads at most 5–10% lighter.'],
    52: ['C/B', 'После травмы костей ног или таза прыжки — только с допуском врача.', 'After a bone injury in the legs or pelvis, jumps only with your doctor’s clearance.'],
    77: ['C', 'Лёгкая неделя: меньше подходов, вес тот же.', 'Easy week: fewer sets, the same load.'],
    78: ['A', 'Подводка: объём падает, интенсивность остаётся.', 'Taper: volume drops, intensity stays.'],
    79: ['A', 'Тяжело и мало: 2–4 упражнения × 2–3 подхода × 4–8 повторов, 1–3 в запасе, вверх — взрывно.', 'Heavy and short: 2–4 exercises × 2–3 sets × 4–8 reps, 1–3 in reserve, lift explosively.'],
    80: ['B', 'Поддержание: тот же вес, меньше подходов.', 'Maintenance: the same load, fewer sets.'],
    81: ['A/B', 'С выносливостью — в разные дни; в один день — с разносом от 6 ч.', 'Keep it apart from endurance work: different days, or 6 h apart.'],
    84: ['C', 'Не накануне длинной или старта.', 'Not the day before a long session or a race.'],
    85: ['A', 'Новый блок или пауза 2–3 недели — 1–2 подхода, чтобы не было сильной крепатуры.', 'New block or a 2–3 week break: 1–2 sets to keep soreness down.'],
    90: ['A/B', 'При скалодроме тяги в зале не нужны — их делают стены.', 'With climbing in the week the wall does the pulling.'],
    95: ['B', 'К походам — медленные спуски со ступеньки.', 'For hikes: slow step-downs.'],
  };
  const has = (ctx, sp) => (ctx.sports || []).includes(sp);
  // dose by phase and block step (rules 79, 80, 85, 77, 78)
  function dose(ctx) {
    const ph = ctx.phase || 'base';
    if (ph === 'taper') return {sets: 2, reps: '4–6', rir: '3', rule: 78, light: true};
    if (ph === 'deload') return {sets: 2, reps: '5–6', rir: '3', rule: 77, light: true};
    if (ph === 'peak' || ph === 'keep') return {sets: 2, reps: '4–6', rir: '2', rule: 80};
    if (ph === 'return' || ctx.goal === 'back') return {sets: 2, reps: '8', rir: '3', rule: 85};
    if (ph === 'build') return {sets: 3, reps: '4–6', rir: '1–2', rule: 79};
    const b = ctx.block || 1;
    return b === 1 ? {sets: 2, reps: '6–8', rir: '2–3', rule: 85} : b === 2 ? {sets: 3, reps: '5–6', rir: '2', rule: 79} : {sets: 3, reps: '4–6', rir: '1–2', rule: 79};
  }
  // which movements: A days squat-led, B days single-leg-led; then what the sports ask for; core always last
  function patterns(ctx, n, noJump) {
    const B = ctx.idx % 2 === 1, run = has(ctx, 'run'), climb = has(ctx, 'climb'), swim = has(ctx, 'swim');
    const lowImpact = !run && (has(ctx, 'bike') || swim);
    const list = [B ? 'single' : 'squat', 'hinge'];
    if (run) list.push('calf');
    if ((run || lowImpact) && !noJump) list.push('plyo');
    if (swim) list.push(climb ? 'shoulder' : 'pull');
    if (climb) list.push('push');
    if (has(ctx, 'hike') || has(ctx, 'bike')) list.push(B ? 'squat' : 'single');
    for (const p of ['single', 'squat', 'pull', 'push', 'calf']) if (!(p === 'pull' && climb)) list.push(p);
    const uniq = [...new Set(list)].filter(p => !(noJump && p === 'plyo')).slice(0, Math.max(2, n - 1));
    return [...uniq, 'core'];
  }
  function options(pattern, ctx) {
    const lvl = LVL[ctx.equip] ?? 2;
    return Object.keys(EX).filter(id => EX[id].pattern === pattern && EX[id].need <= lvl && !(ctx.pain && EX[id].deepHip) && !(ctx.health && EX[id].impact));
  }
  // the default for a movement: the most loadable one the equipment allows; B days take the next one when there is one
  function pick(pattern, ctx) {
    const sw = ctx.swap?.[pattern], opts = options(pattern, ctx);
    if (sw && opts.includes(sw)) return sw;
    if (!opts.length) return pattern === 'squat' || pattern === 'single' ? (options('single', {...ctx, pain: true})[0] || 'step_up') : null;
    if (pattern === 'core') return opts.includes(ctx.idx % 2 ? 'dead_bug' : 'pallof') ? (ctx.idx % 2 ? 'dead_bug' : 'pallof') : ctx.idx % 2 ? 'dead_bug' : 'side_plank';
    if (pattern === 'calf' && has(ctx, 'run') && ctx.idx % 2 && opts.includes('calf_seated')) return 'calf_seated';
    if (pattern === 'plyo') return ctx.idx % 2 ? (opts.includes('box_jump') && ctx.phase === 'build' ? 'box_jump' : 'a_skip') : 'pogo';
    const byNeed = opts.slice().sort((a, b) => EX[b].need - EX[a].need);
    if (pattern === 'hinge' && ctx.idx % 2 && has(ctx, 'run') && opts.includes('sl_rdl')) return 'sl_rdl';
    return byNeed[0];
  }
  const count = min => min <= 30 ? 3 : min <= 45 ? 4 : min <= 60 ? 5 : 6;
  function build(ctx, L = (ru) => ru) {
    ctx = {idx: 0, min: 60, equip: 'gym', sports: [], ...ctx};
    const d = {...dose(ctx)}, notes = [], noJump = !!(ctx.health || d.light || ctx.nextHard);
    const n = count(ctx.min);
    let mainRule = d.rule;
    if (ctx.gap != null && ctx.gap >= 14) { d.sets = 2; d.rir = '3'; mainRule = 85; notes.push(35); }
    if (ctx.nextHard) { d.sets = Math.max(1, d.sets - 1); notes.push(84); }
    if (ctx.health && (has(ctx, 'run') || has(ctx, 'bike'))) notes.push(52);
    if (has(ctx, 'climb')) notes.push(90);
    if (has(ctx, 'run') && (ctx.age == null || ctx.age >= 35)) notes.push(14);
    if (!has(ctx, 'run') && (has(ctx, 'bike') || has(ctx, 'swim')) && !noJump) notes.push(13);
    if (has(ctx, 'hike')) notes.push(95);
    const items = [];
    for (const p of patterns(ctx, n, noJump)) {
      const id = pick(p, ctx); if (!id || items.some(x => x.id === id)) continue;
      const E = EX[id], main = p === 'squat' || p === 'single' || p === 'hinge';
      const per = E.single || p === 'single' ? L(' на ногу', ' a leg') : '';
      let it;
      if (p === 'plyo') it = {sets: d.sets >= 3 ? 3 : 2, reps: id === 'a_skip' ? L('15 м', '15 m') : id === 'box_jump' ? '5' : '15–20', rir: null, rest: 60, rule: noJump ? 52 : 79};
      else if (p === 'core') it = {sets: 2, reps: id === 'side_plank' ? L('30 с на сторону', '30 s a side') : id === 'pallof' ? L('8 на сторону', '8 a side') : L('6 на сторону', '6 a side'), rir: null, rest: 45, rule: 79};
      else if (p === 'calf') it = {sets: d.sets, reps: '8–12', rir: d.rir, rest: 60, rule: 14};
      else if (p === 'shoulder') it = {sets: 2, reps: '10–12', rir: '2–3', rest: 45, rule: 79};
      else it = {sets: main ? d.sets : Math.max(1, d.sets - 1), reps: d.reps + per, rir: d.rir, rest: main ? 120 : 90, rule: main ? mainRule : 79};
      items.push({id, pattern: p, ...it, alts: options(p, ctx).length});
    }
    // plyometrics first while fresh, core last (rule 79)
    items.sort((a, b) => (a.pattern === 'plyo' ? -1 : a.pattern === 'core' ? 1 : 0) - (b.pattern === 'plyo' ? -1 : b.pattern === 'core' ? 1 : 0));
    const rules = [...new Set([mainRule, 81, ...notes])];
    return {items, rules, dose: d, letter: ctx.idx % 2 ? 'B' : 'A', summary: summary(items, L)};
  }
  function summary(items, L) {
    const main = items.filter(x => x.pattern !== 'core'), m = main.find(x => x.rir) || main[0];
    return main.map((x, i) => { const n = name(x.id, L); return i ? n[0].toLowerCase() + n.slice(1) : n; }).join(', ') + (m ? ` — ${m.sets} × ${String(m.reps).replace(/ .*/, '')}${m.rir ? ', RIR ' + m.rir : ''}` : '');
  }
  const name = (id, L) => EX[id] ? L(EX[id].ru, EX[id].en) : id;
  const rule = (no, L) => R[no] ? {no, grade: R[no][0], text: L(R[no][1], R[no][2])} : null;
  const api = {EX, R, LVL, build, options, pick, name, rule, dose, patterns};
  if (typeof window !== 'undefined') window.TrainStrength = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
