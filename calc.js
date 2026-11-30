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
// % de gordura estimada (Deurenberg, Weststrate & Seidell, Br J Nutr, 1991, fórmula para adultos; erro-padrão ~4,1 pontos):
// BF% = 1,20 × IMC + 0,23 × idade − 10,8 × (1 se homem, 0 se mulher) − 5,4
export const estimateBf = ({ sex, age, height, weight }) => {
  const bmi = weight / Math.pow(height / 100, 2);
  const v = 1.2 * bmi + 0.23 * age - 10.8 * (sex === 'm' ? 1 : 0) - 5.4;
  return Math.min(60, Math.max(3, v));
};
// valor usado nos cálculos: o informado pela pessoa (bfManual) ou a estimativa automática
export const bfOf = (p) => (p.bfManual && p.bf > 0 ? p.bf : estimateBf(p));
export const bmrKatch = (p) => 370 + 21.6 * leanMass(p.weight, bfOf(p));

// ---------- objetivos, faixas de referência e metas ----------
// Cada objetivo traz faixas de calorias (% sobre o gasto total), proteína e gordura, com 3 opções
// prontas (mínimo / recomendado / máximo da faixa) e a fonte. Em "Outro" a pessoa digita o valor livre.
const o = (k, label, v) => ({ k, label, v });
export const GOALS = {
  hyp: {
    label: 'Hipertrofia', short: 'ganhar massa', desc: 'Ganhar massa muscular, com superávit calórico moderado.',
    cal: { range: [5, 20], opts: [o('low', 'Conservador', 5), o('rec', 'Padrão', 10), o('high', 'Agressivo', 20)],
      src: 'Iraki et al., 2019: +10–20% acima da manutenção para iniciantes/intermediários e +5–10% para avançados (ganho-alvo de ~0,25–0,5% do peso por semana).' },
    protein: { base: 'bw', range: [1.6, 2.2], opts: [o('low', 'Mínimo', 1.6), o('rec', 'Recomendado', 1.9), o('high', 'Máximo', 2.2)],
      src: 'Morton et al., 2018: os ganhos de massa magra estabilizam em ~1,6 g/kg/dia, com limite superior do intervalo de confiança em 2,2 g/kg.' },
    fat: { unit: 'gkg', range: [0.5, 1.5], opts: [o('low', 'Mínimo', 0.5), o('rec', 'Recomendado', 1.0), o('high', 'Máximo', 1.5)],
      src: 'Iraki et al., 2019: 0,5–1,5 g/kg/dia; o restante das calorias vai para carboidratos (pelo menos 3–5 g/kg).' },
    rateRange: [0.25, 0.5], rateLabel: 'ganho',
  },
  cut: {
    label: 'Redução de peso', short: 'perder gordura', desc: 'Perder gordura preservando o máximo de massa muscular.',
    cal: { range: [-25, -15], opts: [o('low', 'Suave', -15), o('rec', 'Padrão', -20), o('high', 'Rápido', -25)],
      src: 'Helms et al., 2014: déficit que gere perda de ~0,5–1% do peso por semana para preservar massa magra. O app mostra a perda estimada de cada opção.' },
    protein: { base: 'lbm', range: [2.3, 3.1], opts: [o('low', 'Mínimo', 2.3), o('rec', 'Recomendado', 2.7), o('high', 'Máximo', 3.1)],
      src: 'Helms et al., 2014 e ISSN (Jäger et al., 2017): 2,3–3,1 g/kg de massa magra em déficit, em quem treina força.' },
    fat: { unit: 'pct', range: [15, 30], opts: [o('low', 'Mínimo', 15), o('rec', 'Recomendado', 25), o('high', 'Máximo', 30)],
      src: 'Helms et al., 2014: 15–30% das calorias; o restante vai para carboidratos.' },
    rateRange: [0.5, 1], rateLabel: 'perda',
  },
  both: {
    label: 'Ambos (recomposição)', short: 'perder gordura e ganhar massa', desc: 'Perder gordura e ganhar músculo ao mesmo tempo, com déficit pequeno.',
    cal: { range: [-15, -5], opts: [o('low', 'Suave', -5), o('rec', 'Padrão', -10), o('high', 'Forte', -15)],
      src: 'Faixa prática adaptada: a recomposição em treinados costuma combinar treino de força progressivo, proteína alta e balanço energético modesto (Barakat et al., 2020).' },
    protein: { base: 'lbm', range: [2.3, 3.1], opts: [o('low', 'Mínimo', 2.3), o('rec', 'Recomendado', 2.7), o('high', 'Máximo', 3.1)],
      src: 'Como há déficit, usa a referência de ISSN (Jäger et al., 2017) e Helms et al., 2014: 2,3–3,1 g/kg de massa magra.' },
    fat: { unit: 'pct', range: [15, 30], opts: [o('low', 'Mínimo', 15), o('rec', 'Recomendado', 25), o('high', 'Máximo', 30)],
      src: 'Helms et al., 2014: 15–30% das calorias; o restante vai para carboidratos.' },
    rateRange: [0, 0.5], rateLabel: 'perda',
  },
  maint: {
    label: 'Manutenção', short: 'manter o peso', desc: 'Manter peso e composição corporal, com treino e boa alimentação.',
    cal: { range: [-5, 5], opts: [o('low', 'Déficit leve', -5), o('rec', 'Manter', 0), o('high', 'Superávit leve', 5)],
      src: 'Faixa prática: manter as calorias perto do gasto total estimado (±5%).' },
    protein: { base: 'bw', range: [1.4, 2.0], opts: [o('low', 'Mínimo', 1.4), o('rec', 'Recomendado', 1.7), o('high', 'Máximo', 2.0)],
      src: 'ISSN (Jäger et al., 2017): 1,4–2,0 g/kg/dia é suficiente para a maioria de quem treina.' },
    fat: { unit: 'pct', range: [20, 35], opts: [o('low', 'Mínimo', 20), o('rec', 'Recomendado', 25), o('high', 'Máximo', 35)],
      src: 'IOM (faixa de distribuição aceitável de macronutrientes): 20–35% das calorias.' },
    rateRange: null, rateLabel: '',
  },
};

export const defaultSel = () => ({ cal: { k: 'rec' }, protein: { k: 'rec' }, fat: { k: 'rec' } });

// Perfis antigos tinham adj / protein / fat soltos; viram objetivo "Ambos" com os valores antigos.
export function migrateProfile(p = {}) {
  const out = { ...p };
  if (!out.goal) {
    out.goal = 'both'; out.sel = defaultSel();
    if (typeof p.adj === 'number') {
      const m = GOALS.both.cal.opts.find((x) => x.v === p.adj);
      out.sel.cal = m ? { k: m.k } : { k: 'other', v: p.adj };
    }
    if (typeof p.protein === 'number') out.sel.protein = { k: 'other', v: p.protein }; // g/kg de peso
    if (typeof p.fat === 'number') out.sel.fat = { k: 'other', v: p.fat };             // g/kg de peso
  }
  delete out.adj; delete out.protein; delete out.fat;
  if (!GOALS[out.goal]) out.goal = 'both';
  out.sel = { ...defaultSel(), ...(out.sel || {}) };
  return out;
}

// Valor numérico de uma escolha: opção pronta (valor da faixa) ou "other" (valor livre)
export function selValue(goalKey, kind, sel) {
  const g = (GOALS[goalKey] || GOALS.both)[kind];
  if (sel && sel.k === 'other') return Number(sel.v);
  return (g.opts.find((x) => x.k === (sel && sel.k)) || g.opts.find((x) => x.k === 'rec')).v;
}

export function targets(p) {
  const goal = GOALS[p.goal] ? p.goal : 'both';
  const G = GOALS[goal];
  const sel = p.sel || defaultSel();
  const bmr = p.formula === 'katch' ? bmrKatch(p) : bmrMifflin(p);
  const tdee = bmr * p.activity;
  const lbm = leanMass(p.weight, bfOf(p));

  const adj = selValue(goal, 'cal', sel.cal);
  const kcal = tdee * (1 + adj / 100);

  const pv = selValue(goal, 'protein', sel.protein);
  const protein = sel.protein && sel.protein.k === 'other' ? pv * p.weight : pv * (G.protein.base === 'lbm' ? lbm : p.weight);

  const fv = selValue(goal, 'fat', sel.fat);
  const fat = sel.fat && sel.fat.k === 'other' ? fv * p.weight : G.fat.unit === 'pct' ? (kcal * fv) / 100 / 9 : fv * p.weight;

  const carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4);
  const weekly = ((kcal - tdee) * 7) / 7700; // kg/semana, estimativa (7700 kcal ≈ 1 kg de massa corporal)
  return { goal, bmr, tdee, lbm, adj, kcal, protein, fat, carbs, weekly, weeklyPct: (weekly / p.weight) * 100 };
}

// Gramas (proteína/gordura) ou kcal de uma opção pronta, para mostrar nos botões
export function presetAmount(p, kind, v, kcal) {
  const G = GOALS[p.goal] || GOALS.both;
  if (kind === 'protein') return v * (G.protein.base === 'lbm' ? leanMass(p.weight, bfOf(p)) : p.weight);
  if (kind === 'fat') return G.fat.unit === 'pct' ? (kcal * v) / 100 / 9 : v * p.weight;
  return kcal;
}

// ---------- água ----------
// Faixa de água TOTAL (bebidas + alimentos) = 1,0 a 1,4 mL por kcal de gasto: ~1 mL/kcal (NRC, citado por Sawka et al.)
// até ~1,4 mL/kcal (razão entre a ingestão adequada do IOM, 3,7 L, e o gasto de ~2.600–2.800 kcal de homens adultos).
// Só ~81% da água total vem de líquidos (IOM, 2005); a meta é a do TOPO da faixa.
export const WATER = { low: 1.0, high: 1.4, fluidShare: 0.81, refillPerKg: 1500, preMlPerKg: [5, 7], maxLossPct: 2 };
const round50 = (x) => Math.round(x / 50) * 50;
export function waterPlan(tdee) {
  return { totalLow: tdee * WATER.low, totalHigh: tdee * WATER.high,
    low: round50(tdee * WATER.low * WATER.fluidShare), high: round50(tdee * WATER.high * WATER.fluidShare) };
}
// ACSM (2007): repor ~1,25–1,5 L por kg perdido no treino (usamos o topo, 1,5 L) e evitar perder mais de 2% do peso.
export function sweatRefill(pre, post) {
  if (!(pre > 0) || !(post > 0)) return { loss: 0, pct: 0, ml: 0, over: false };
  const loss = Math.max(0, pre - post);
  return { loss, pct: (loss / pre) * 100, ml: Math.round((loss * WATER.refillPerKg) / 10) * 10, over: (loss / pre) * 100 > WATER.maxLossPct };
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


// ---------- séries fixas e progressão ----------
export const DEFAULT_SETS = 3;
export const setsOf = (g) => (g && g.sets > 0 ? g.sets : DEFAULT_SETS);

// Progressão por dupla progressão, olhando só o último treino do exercício (séries normais; técnicas ficam de fora):
//  - todas as séries na carga de trabalho bateram o topo da faixa de repetições → sobe a carga e volta ao piso da faixa;
//  - todas ficaram abaixo do piso da faixa → reduz a carga;
//  - senão mantém a carga e pede +1 repetição por série (sem passar do topo); série que foi à falha (RIR 0) repete as mesmas reps;
//    se o RIR de todas foi 3 ou mais (sobrou muito), pede +2.
// Retorna { kg, reps: [meta por série], up, down, why } ou null sem histórico.
export function suggestSets(sets, { lower = false, repMin = 8, repMax = 12, nSets = DEFAULT_SETS, inc } = {}) {
  const straight = (sets || []).filter((s) => !s.tech);
  if (!straight.length) return null;
  const step = inc > 0 ? inc : lower ? 5 : 2.5;
  const L = Math.max(...straight.map((s) => s.kg));
  const at = straight.filter((s) => s.kg === L);
  const best = Math.max(...at.map((s) => s.reps));
  const fewer = at.length < nSets ? ` (você fez ${at.length} de ${nSets} séries; tente completar todas)` : '';
  const k1 = (n) => (Math.round(n * 100) / 100).toLocaleString('pt-BR');
  if (at.every((s) => s.reps >= repMax)) {
    const kg = Math.round((L + step) * 100) / 100;
    return { kg, reps: Array(nSets).fill(repMin), up: true, down: false,
      why: `Todas as séries com ${k1(L)} kg chegaram a ${repMax}+ repetições. Suba para ${k1(kg)} kg e recomece em ${repMin} repetições.${fewer}` };
  }
  if (best < repMin) {
    const kg = Math.max(0, Math.round((L - step) * 100) / 100);
    return { kg, reps: Array(nSets).fill(repMin), up: false, down: true,
      why: `Com ${k1(L)} kg o melhor resultado foi ${best} repetições, abaixo do mínimo da faixa (${repMin}). Reduza para ${k1(kg)} kg e busque ${repMin}.` };
  }
  const easy = at.every((s) => s.rir >= 3);
  const reps = Array.from({ length: nSets }, (_, i) => {
    const s = at[Math.min(i, at.length - 1)];
    const add = s.rir === 0 ? 0 : easy ? 2 : 1;
    return Math.min(repMax, s.reps + add);
  });
  return { kg: L, reps, up: false, down: false,
    why: `Mantenha ${k1(L)} kg e tente ${easy ? '+2' : '+1'} repetição por série até chegar a ${repMax} em todas${easy ? ' (sobrou muito: RIR 3+)' : ''}; série que foi à falha repete as mesmas repetições.${fewer}` };
}

export const fmtDur = (ms) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m} min`;
};
export const fmtLive = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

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
