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

export const volume = (sets) => sets.reduce((a, s) => a + s.kg * s.reps, 0);

// Dupla progressão simples (faixa 8–12 repetições):
// - se a melhor série na carga mais alta chegou a 12+ reps, sobe a carga e volta para 8;
// - senão, mantém a carga e tenta 1 repetição a mais.
export function suggestNext(sets, { lower = false, top = 12, bottom = 8 } = {}) {
  if (!sets || !sets.length) return null;
  const maxKg = Math.max(...sets.map((s) => s.kg));
  const best = Math.max(...sets.filter((s) => s.kg === maxKg).map((s) => s.reps));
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
