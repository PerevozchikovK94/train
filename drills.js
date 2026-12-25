// Drills with pictures: a hip-and-pelvis warm-up before a run, and swim technique drills. Each has one cue and what it's for.
// The warm-up is a common practice, not a proven injury shield — the guide says so (rule 101: show the strength of evidence).
// Swim drills come in threes, rotating week to week, so the «Техника» part of a swim isn't the same three every time (rule 15).
(function () {
  const EX = {
    // before a run: ~8 min, all on the floor or standing, no jumps (safe with a healed pelvic injury, rule 52)
    leg_swing: {set: 'warm', ru: 'Махи ногой вперёд-назад', en: 'Leg swings', dose: ['10 на каждую ногу', '10 each leg'],
      cue: ['Корпус ровный, мах от бедра; амплитуда растёт с каждым разом', 'Torso tall, swing from the hip; let the range grow each time'],
      why: ['Разогревает сгибатели и разгибатели бедра в той амплитуде, что нужна в беге', 'Warms the hip flexors and extensors through the range running needs']},
    glute_bridge: {set: 'warm', ru: 'Ягодичный мост', en: 'Glute bridge', dose: ['10 раз, пауза 2 с вверху', '10 reps, 2 s hold at the top'],
      cue: ['Поднимай таз ягодицами, а не поясницей — рёбра вниз', 'Lift with the glutes, not the lower back — ribs down'],
      why: ['Включает ягодицы — они толкают в беге и разгружают поясницу', 'Wakes up the glutes — they drive the stride and spare the lower back']},
    side_leg_raise: {set: 'warm', ru: 'Отведение ноги лёжа на боку', en: 'Side-lying leg raise', dose: ['12 на каждую ногу', '12 each leg'],
      cue: ['Носок смотрит вперёд, не вверх; нога идёт чуть назад', 'Toes point forward, not up; the leg moves slightly back'],
      why: ['Средняя ягодичная держит таз ровно, когда стоишь на одной ноге — а бег из этого и состоит', 'The glute medius keeps the pelvis level on one leg — which is all running is']},
    bird_dog: {set: 'warm', ru: 'Птица-собака', en: 'Bird dog', dose: ['6 на сторону, пауза 2 с', '6 each side, 2 s hold'],
      cue: ['Спина как стол: таз не поворачивается, когда нога уходит назад', 'Back flat as a table: the pelvis doesn’t rotate as the leg goes back'],
      why: ['Учит держать таз и поясницу неподвижно, пока работают руки и ноги', 'Teaches a still pelvis and lower back while the limbs move']},
    dead_bug: {set: 'warm', ru: 'Мёртвый жук', en: 'Dead bug', dose: ['8 на сторону', '8 each side'],
      cue: ['Поясница прижата к полу всё время — выдох на движение', 'Lower back pressed to the floor the whole time — breathe out as you move'],
      why: ['Кор против разгибания — то же, что держит корпус ровно на усталости', 'Anti-extension core — what keeps the trunk steady late in a run']},
    march: {set: 'warm', ru: 'Марш с высоким коленом', en: 'High-knee march', dose: ['30 с', '30 s'],
      cue: ['Стоишь высоко, опорная нога прямая, колено до уровня бедра', 'Stand tall, standing leg straight, knee up to hip height'],
      why: ['Переход от пола к бегу: баланс на одной ноге и ритм', 'The bridge from the floor to running: one-leg balance and rhythm']},
    calf_single: {set: 'warm', ru: 'Подъёмы на носок на одной ноге', en: 'Single-leg calf raise', dose: ['10 на каждую ногу', '10 each leg'],
      cue: ['Вверх до конца, вниз за 2 с; рукой только касаться стены', 'All the way up, 2 s down; the hand only touches the wall'],
      why: ['Икры и ахилл принимают удар первыми — их стоит разбудить', 'Calves and the Achilles take the landing first — worth waking them']},
    // swim technique: 2 × 50 m each, easy, 20 s rest
    catch_up: {set: 'swim', ru: '«Догонялка»', en: 'Catch-up', dose: ['2 × 50 м', '2 × 50 m'],
      cue: ['Рука ждёт впереди, пока другая не «догонит» её, — только потом гребок', 'One hand waits in front until the other catches up — only then pull'],
      why: ['Длинный гребок и время на скольжение вместо «мельницы»', 'A long stroke and time to glide instead of windmilling']},
    fingertip_drag: {set: 'swim', ru: 'Пальцы по воде', en: 'Fingertip drag', dose: ['2 × 50 м', '2 × 50 m'],
      cue: ['На проносе локоть высоко, кончики пальцев скользят по поверхности', 'On the recovery keep the elbow high, fingertips trail along the surface'],
      why: ['Расслабленный пронос с высоким локтем бережёт плечи', 'A relaxed high-elbow recovery is easier on the shoulders']},
    side_kick: {set: 'swim', ru: 'На боку с ногами', en: 'Side kick', dose: ['2 × 50 м', '2 × 50 m'],
      cue: ['Нижняя рука вытянута, ухо на ней; вдох — только поворотом головы', 'Bottom arm stretched out, ear on it; breathe by turning the head only'],
      why: ['Баланс и вращение корпуса — основа вдоха без подъёма головы', 'Balance and body rotation — the base of breathing without lifting the head']},
    kick_board: {set: 'swim', ru: 'Ноги с доской', en: 'Kick with a board', dose: ['2 × 50 м', '2 × 50 m'],
      cue: ['Работают ноги от бедра, колени почти прямые, стопы расслаблены', 'Kick from the hip, knees nearly straight, ankles loose'],
      why: ['Ровная работа ног поднимает ноги к поверхности — меньше сопротивления', 'A steady kick lifts the legs to the surface — less drag']},
    streamline: {set: 'swim', ru: 'Скольжение в «стрелочке»', en: 'Streamline glide', dose: ['4 × толчок от бортика', '4 × push off the wall'],
      cue: ['Руки за головой, ладонь на ладони, руки прижаты к ушам — скользи до остановки', 'Arms over the head, hand on hand, biceps on the ears — glide until you stop'],
      why: ['Самое обтекаемое положение: с него начинается каждый отрезок', 'The most streamlined position: every length starts from it']},
  };
  const WARM = ['leg_swing', 'glute_bridge', 'side_leg_raise', 'bird_dog', 'dead_bug', 'march', 'calf_single'];
  const SWIM = ['catch_up', 'side_kick', 'fingertip_drag', 'kick_board', 'streamline'];
  const name = (id, L) => EX[id] ? L(EX[id].ru, EX[id].en) : id;
  // ctx: {pain} — with pain at the injury site the march goes (one-leg loading), the floor work stays.
  function warm(ctx = {}) { return ctx.pain ? WARM.filter(x => x !== 'march') : WARM.slice(); }
  // ctx: {idx} — the week number; after a long break (gap ≥ 14 days) one more drill: technique first (rule 15).
  function swim(ctx = {}) {
    const n = ctx.gap != null && ctx.gap >= 14 ? 4 : 3, i0 = ((ctx.idx || 0) % SWIM.length + SWIM.length) % SWIM.length;
    return Array.from({length: n}, (_, i) => SWIM[(i0 + i) % SWIM.length]);
  }
  const api = {EX, WARM, SWIM, name, warm, swim};
  if (typeof window !== 'undefined') window.TrainDrills = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
