// Cálculos puros (sem DOM), para poderem ser testados no Node.

export const ACTIVITY = [
  [1.2, 'Sedentário (pouco ou nenhum exercício)'],
  [1.375, 'Leve (1–3 treinos/semana)'],
  [1.55, 'Moderado (3–5 treinos/semana)'],
  [1.725, 'Alto (6–7 treinos/semana)'],
];

export const leanMass = (weight, bf) => weight * (1 - bf / 100);

// Mifflin-St Jeor (1990)
export const bmrMifflin = ({ sex, age, height, weight }) =>
  10 * weight + 6.25 * height - 5 * age + (sex === 'm' ? 5 : -161);

// Katch-McArdle: usa massa magra, então depende do % de gordura informado
export const bmrKatch = ({ weight, bf }) => 370 + 21.6 * leanMass(weight, bf);

export function targets(p) {
  const bmr = p.formula === 'katch' ? bmrKatch(p) : bmrMifflin(p);
  const tdee = bmr * p.activity;
  const kcal = tdee * (1 + p.adj / 100);
  const protein = p.protein * p.weight;
  const fat = p.fat * p.weight;
  const carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4);
  return { bmr, tdee, kcal, protein, fat, carbs };
}

// food: macros por 100 g -> macros para `g` gramas
export function macrosOf(food, g) {
  const f = g / 100;
  return { k: food.k * f, p: food.p * f, c: food.c * f, f: food.f * f };
}

export function sumMacros(list) {
  return list.reduce(
    (a, m) => ({ k: a.k + m.k, p: a.p + m.p, c: a.c + m.c, f: a.f + m.f }),
    { k: 0, p: 0, c: 0, f: 0 }
  );
}

// Séries com técnica guardam `parts` (cada parte com kg e reps); `reps` = total de repetições e `kg` = carga da 1ª parte.
export const setReps = (s) => (s.parts ? s.parts.reduce((a, p) => a + p.reps, 0) : s.reps);
export const setVolume = (s) => (s.parts ? s.parts.reduce((a, p) => a + p.kg * p.reps, 0) : s.kg * s.reps);
export const volume = (sets) => sets.reduce((a, s) => a + setVolume(s), 0);

// Dupla progressão simples (faixa 8–12 repetições):
// - se a melhor série na carga mais alta chegou a 12+ reps, sobe a carga e volta para 8;
// - senão, mantém a carga e tenta 1 repetição a mais.
export function suggestNext(sets, { lower = false, top = 12, bottom = 8 } = {}) {
  const straight = (sets || []).filter((s) => !s.tech); // técnicas (drop, rest-pause…) não entram na progressão
  if (!straight.length) return null;
  const maxKg = Math.max(...straight.map((s) => s.kg));
  const best = Math.max(...straight.filter((s) => s.kg === maxKg).map((s) => s.reps));
  if (best >= top) return { kg: maxKg + (lower ? 5 : 2.5), reps: bottom, up: true };
  return { kg: maxKg, reps: best + 1, up: false };
}

// Agrupa exercícios consecutivos unidos por "linkNext" (nome do exercício = unido ao PRÓXIMO da lista).
// Grupo de 1 = exercício normal; 2 = biset; 3 = tri-set; 4+ = giant set.
export function groupsOf(exercises, linkNext = []) {
  const links = new Set(linkNext);
  const out = [];
  let cur = [];
  exercises.forEach((x, i) => {
    cur.push(x);
    if (!(links.has(x) && i < exercises.length - 1)) { out.push(cur); cur = []; }
  });
  return out;
}
export const ssLabel = (n) => (n === 2 ? 'Biset' : n === 3 ? 'Tri-set' : 'Giant set');

export const TECHS = { drop: 'Drop set', rp: 'Rest-pause', cluster: 'Cluster', myo: 'Myo-reps', backoff: 'Back-off' };

const f1 = (n) => (Math.round(n * 10) / 10).toLocaleString('pt-BR');

// m:ss para o timer e para os descansos
export const fmtClock = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

// Texto curto de uma série, para "última vez" e rodadas
export function shortSet(s) {
  if (s.tech === 'drop' && s.parts) return s.parts.map((p) => `${f1(p.kg)}×${p.reps}`).join('→');
  if (s.parts) return `${f1(s.kg)}×(${s.parts.map((p) => p.reps).join('+')})`;
  return `${f1(s.kg)}×${s.reps}`;
}

// Texto completo de uma série na lista do dia
export function describeSet(s) {
  const ds = s.deadStop ? ' · dead stop' : '';
  if (s.tech === 'drop' && s.parts) return `Drop set: ${s.parts.map((p) => `${f1(p.kg)}×${p.reps}`).join(' → ')}${ds}`;
  if (s.parts) return `${TECHS[s.tech]} ${f1(s.kg)} kg: ${s.parts.map((p) => p.reps).join(' + ')} = ${setReps(s)} reps${ds}`;
  const base = `${f1(s.kg)} kg × ${s.reps}`;
  return (s.tech === 'backoff' ? `Back-off ${base}` : base) + ds;
}

// Resumo da meta de um exercício: "3×8–12 · RIR 1 · descanso 1:30 · Drop set"
export function goalText(g) {
  if (!g) return '';
  const out = [];
  const reps = g.repMin && g.repMax ? (g.repMin === g.repMax ? `${g.repMin}` : `${g.repMin}–${g.repMax}`) : g.repMin || g.repMax || '';
  if (g.sets && reps) out.push(`${g.sets}×${reps}`);
  else if (g.sets) out.push(`${g.sets} séries`);
  else if (reps) out.push(`${reps} reps`);
  if (g.rir != null) out.push(`RIR ${g.rir}`);
  if (g.rest) out.push(`descanso ${fmtClock(g.rest)}`);
  if (g.tech) out.push(TECHS[g.tech]);
  return out.join(' · ');
}
