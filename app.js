import { ACTIVITY, targets, macrosOf, sumMacros, suggestNext, volume, leanMass, bmrMifflin, bmrKatch, groupsOf, ssLabel } from './calc.js';
import { FOODS } from './foods.js';
import { DEFAULT_PLAN, DAYS, LOWER_RE } from './plan.js';

/* ---------- utilidades ---------- */
const KEY = 'hermes-fit-v1';
const today = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD no fuso local
const weekday = (d) => new Date(d + 'T12:00:00').getDay();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const n1 = (n) => (Math.round(n * 10) / 10).toLocaleString('pt-BR');
const n0 = (n) => Math.round(n).toLocaleString('pt-BR');
const num = (v) => { const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) ? x : NaN; };
const fmtDate = (d) => d.split('-').reverse().join('/');

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'value' || v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  if (attrs.value !== undefined) e.value = attrs.value; // depois dos <option>
  return e;
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1800);
}

/* ---------- estado ---------- */
const DEFAULT = {
  profile: { sex: 'm', age: 25, height: 175, weight: 75, bf: 20, activity: 1.55, formula: 'mifflin', adj: -10, protein: 2.0, fat: 0.8 },
  customFoods: [], plan: DEFAULT_PLAN, planSeen: false, workouts: [], meals: [], body: [],
};
// Garante o formato atual (também usado ao importar backups e ao migrar dados antigos).
function normalize(s) {
  const out = { ...structuredClone(DEFAULT), ...s, profile: { ...DEFAULT.profile, ...(s.profile || {}) } };
  if (!s.plan || !Array.isArray(s.plan.sessions)) {
    // dados antigos: o plano era fixo, e exercícios próprios ficavam em customExercises
    out.plan = structuredClone(DEFAULT_PLAN);
    for (const ce of s.customExercises || []) {
      const se = out.plan.sessions.find((x) => x.id === ce.session);
      if (se && !se.exercises.includes(ce.name)) se.exercises.push(ce.name);
    }
    out.planSeen = (s.workouts || []).length > 0;
  }
  out.plan.week = out.plan.week || {};
  for (const s of out.plan.sessions) s.linkNext = (s.linkNext || []).filter((n) => s.exercises.includes(n));
  delete out.customExercises;
  return out;
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s) return normalize(s);
  } catch { /* dados corrompidos: começa do zero */ }
  return structuredClone(DEFAULT);
}
let state = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast('Não consegui salvar (armazenamento cheio ou bloqueado)'); }
}

const defaultSession = (d) => {
  const id = state.plan.week[weekday(d)];
  return state.plan.sessions.some((s) => s.id === id) ? id : (state.plan.sessions[0]?.id ?? '');
};
const ui = {
  tab: 'treino', sub: '', focus: null, ss: {},
  date: today(), session: defaultSession(today()), ex: '', kg: '', reps: '', rir: '1',
  dietDate: today(), meal: 'Almoço', food: FOODS[0].id, grams: '',
  bodyDate: today(), bodyW: '', bodyBf: '',
};

const allFoods = () => [...FOODS, ...state.customFoods];

/* ---------- navegação ---------- */
const TABS = [['treino', '🏋️ Treino'], ['dieta', '🍽️ Dieta'], ['corpo', '📈 Corpo'], ['config', '⚙️ Dados']];
function renderNav() {
  const nav = document.getElementById('nav'); nav.replaceChildren();
  for (const [id, label] of TABS) nav.append(h('button', { class: ui.tab === id ? 'on' : '', onclick: () => { ui.tab = id; render(); window.scrollTo(0, 0); } }, label));
}
function render() {
  renderNav();
  const app = document.getElementById('app'); app.replaceChildren();
  ({ treino: viewTreino, dieta: viewDieta, corpo: viewCorpo, config: viewConfig })[ui.tab](app);
  if (ui.focus) { document.querySelector(ui.focus)?.focus(); ui.focus = null; }
}

/* ---------- treino ---------- */
const sessionName = (id) => state.plan.sessions.find((s) => s.id === id)?.name ?? id;
const sessionById = (id) => state.plan.sessions.find((s) => s.id === id);

function lastSets(ex, beforeDate) {
  const ws = state.workouts.filter((w) => w.date < beforeDate && w.sets.some((s) => s.ex === ex)).sort((a, b) => b.date.localeCompare(a.date));
  return ws.length ? { date: ws[0].date, sets: ws[0].sets.filter((s) => s.ex === ex) } : null;
}

function viewTreino(app) {
  if (ui.sub === 'plano') return viewPlano(app);
  const plan = state.plan;
  app.append(h('h1', {}, 'Treino'));

  if (!state.planSeen) {
    app.append(h('div', { class: 'card' }, h('h2', {}, 'Monte o seu treino'),
      h('p', { class: 'muted' }, 'Começamos com um modelo (Push, Pull, Legs, Torso e Limbs). Você pode editar sessões e exercícios, ou começar do zero.'),
      h('button', { class: 'primary', onclick: () => { state.planSeen = true; save(); ui.sub = 'plano'; render(); } }, 'Editar meu plano'),
      h('button', { class: 'primary', onclick: () => { state.plan = { sessions: [], week: {} }; state.planSeen = true; save(); ui.sub = 'plano'; render(); } }, 'Começar do zero'),
      h('button', { class: 'ghost', onclick: () => { state.planSeen = true; save(); render(); } }, 'Manter o modelo')));
  }

  if (!plan.sessions.length) {
    app.append(h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Você ainda não tem sessões de treino.'),
      h('button', { class: 'primary', onclick: () => { ui.sub = 'plano'; render(); } }, 'Criar minhas sessões')));
    historyCard(app);
    return;
  }

  if (!sessionById(ui.session)) ui.session = defaultSession(ui.date);
  const dow = weekday(ui.date);
  const exs = sessionById(ui.session).exercises;
  if (!exs.includes(ui.ex)) ui.ex = exs[0] ?? '';
  const groups = groupsOf(exs, sessionById(ui.session).linkNext);
  const linked = new Set(groups.filter((g) => g.length > 1).flat());
  const group = groups.find((g) => g.includes(ui.ex)) || [ui.ex];
  const w = state.workouts.find((x) => x.date === ui.date && x.session === ui.session);
  const last = ui.ex ? lastSets(ui.ex, ui.date) : null;
  const lower = LOWER_RE.test(ui.ex) || LOWER_RE.test(sessionName(ui.session));
  const sug = last ? suggestNext(last.sets, { lower }) : null;

  app.append(h('div', { class: 'card' },
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Data'), h('input', { type: 'date', value: ui.date, onchange: (e) => { ui.date = e.target.value || today(); ui.session = defaultSession(ui.date); render(); } })),
      h('div', {}, h('label', {}, 'Sessão'), h('select', { value: ui.session, onchange: (e) => { ui.session = e.target.value; render(); } },
        plan.sessions.map((s) => h('option', { value: s.id }, s.name))))),
    plan.week[dow] ? null : h('p', { class: 'muted' }, `${DAYS[dow]} é dia de descanso no seu plano. Você ainda pode registrar um treino.`),
    h('button', { class: 'ghost', onclick: () => { ui.sub = 'plano'; render(); } }, '✏️ Editar meu plano')));

  const kg = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'kg', value: ui.kg, oninput: (e) => (ui.kg = e.target.value) });
  const reps = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'reps', value: ui.reps, oninput: (e) => (ui.reps = e.target.value) });
  const rir = h('select', { value: ui.rir, onchange: (e) => (ui.rir = e.target.value) },
    ['0', '1', '2', '3', '4'].map((r) => h('option', { value: r }, r === '0' ? '0 (falha)' : r)));

  const rirOpts = () => ['0', '1', '2', '3', '4'].map((r) => h('option', { value: r }, r === '0' ? '0 (falha)' : r));
  const ssForm = (grp) => {
    for (const x of grp) ui.ss[x] = ui.ss[x] || { kg: '', reps: '', rir: '1' };
    return [
      h('div', { class: 'hint' }, `${ssLabel(grp.length)}: ${grp.join(' → ')}. Registre a rodada de uma vez; deixe as repetições em branco do que não fez.`),
      grp.map((x) => {
        const st = ui.ss[x];
        const lx = lastSets(x, ui.date);
        const sx = lx ? suggestNext(lx.sets, { lower: LOWER_RE.test(x) || LOWER_RE.test(sessionName(ui.session)) }) : null;
        return h('div', { style: 'margin-top:12px' },
          h('div', { style: 'font-weight:600' }, x),
          h('div', { class: 'muted' }, lx ? `Última vez (${fmtDate(lx.date)}): ${lx.sets.map((s) => `${n1(s.kg)}×${s.reps}`).join(' · ')}${sx ? ` → sugestão ${n1(sx.kg)}×${sx.reps}` : ''}` : 'Sem histórico ainda.'),
          h('div', { class: 'row' },
            h('div', {}, h('label', {}, 'Carga (kg)'), h('input', { type: 'text', inputmode: 'decimal', placeholder: 'kg', 'data-ss': x, value: st.kg, oninput: (e) => (st.kg = e.target.value) })),
            h('div', {}, h('label', {}, 'Repetições'), h('input', { type: 'text', inputmode: 'numeric', placeholder: 'reps', 'data-ssr': x, value: st.reps, oninput: (e) => (st.reps = e.target.value) })),
            h('div', {}, h('label', {}, 'RIR'), h('select', { value: st.rir, onchange: (e) => (st.rir = e.target.value) }, rirOpts()))));
      }),
      h('button', { class: 'primary', onclick: () => {
        const add = [];
        for (const x of grp) {
          const st = ui.ss[x], r = parseInt(st.reps, 10);
          if (!(r > 0)) continue;
          const k = num(st.kg);
          if (!(k >= 0)) return toast(`Informe a carga de ${x}`);
          add.push({ ex: x, kg: k, reps: r, rir: parseInt(st.rir, 10) });
        }
        if (!add.length) return toast('Preencha as repetições de ao menos um exercício');
        let wk = state.workouts.find((y) => y.date === ui.date && y.session === ui.session);
        if (!wk) { wk = { id: uid(), date: ui.date, session: ui.session, name: sessionName(ui.session), sets: [] }; state.workouts.push(wk); }
        wk.sets.push(...add);
        for (const x of grp) ui.ss[x].reps = '';
        save(); render(); toast('Rodada salva');
      } }, 'Adicionar rodada'),
    ];
  };

  app.append(h('div', { class: 'card' },
    h('h2', {}, 'Registrar série'),
    exs.length ? [
      h('label', {}, 'Exercício'),
      h('select', { value: ui.ex, onchange: (e) => { ui.ex = e.target.value; render(); } }, exs.map((x) => h('option', { value: x }, (linked.has(x) ? '🔗 ' : '') + x))),
      ...(group.length > 1 ? ssForm(group) : [
      last ? h('div', { class: 'hint' },
        `Última vez (${fmtDate(last.date)}): ` + last.sets.map((s) => `${n1(s.kg)}×${s.reps}`).join(' · '),
        sug ? h('div', {}, `Sugestão: ${n1(sug.kg)} kg × ${sug.reps}${sug.up ? ' (subir carga)' : ''}`) : null)
        : h('p', { class: 'muted' }, 'Sem histórico desse exercício ainda.'),
      h('div', { class: 'row' },
        h('div', {}, h('label', {}, 'Carga (kg)'), kg),
        h('div', {}, h('label', {}, 'Repetições'), reps),
        h('div', {}, h('label', {}, 'RIR'), rir)),
      h('button', { class: 'primary', onclick: () => {
        const k = num(ui.kg), r = parseInt(ui.reps, 10);
        if (!(k >= 0) || !(r > 0)) return toast('Preencha carga e repetições');
        let wk = state.workouts.find((x) => x.date === ui.date && x.session === ui.session);
        if (!wk) { wk = { id: uid(), date: ui.date, session: ui.session, name: sessionName(ui.session), sets: [] }; state.workouts.push(wk); }
        wk.sets.push({ ex: ui.ex, kg: k, reps: r, rir: parseInt(ui.rir, 10) });
        ui.reps = ''; save(); render(); toast('Série salva');
      } }, 'Adicionar série'),
      ]),
    ] : h('p', { class: 'muted' }, 'Esta sessão ainda não tem exercícios. Adicione no plano.'),
    h('details', {}, h('summary', { class: 'muted' }, 'Adicionar exercício a esta sessão'),
      (() => {
        const inp = h('input', { type: 'text', placeholder: 'Nome do exercício' });
        return h('div', {}, inp, h('button', { class: 'primary', onclick: () => {
          const name = inp.value.trim();
          if (!name || exs.some((x) => x.toLowerCase() === name.toLowerCase())) return toast('Nome vazio ou já existe');
          exs.push(name); ui.ex = name; save(); render();
        } }, 'Adicionar à sessão'));
      })())));

  // séries do dia, agrupadas por exercício
  const sets = w ? w.sets : [];
  const card = h('div', { class: 'card' }, h('h2', {}, `Séries de ${fmtDate(ui.date)} — ${sessionName(ui.session)}`));
  if (!sets.length) card.append(h('p', { class: 'muted' }, 'Nenhuma série registrada.'));
  const done = new Set();
  for (const ex of [...new Set(sets.map((s) => s.ex))]) {
    if (done.has(ex)) continue;
    const grp = groups.find((g) => g.length > 1 && g.includes(ex));
    if (grp) {
      grp.forEach((x) => done.add(x));
      const idx = Object.fromEntries(grp.map((x) => [x, sets.map((s, i) => (s.ex === x ? i : -1)).filter((i) => i >= 0)]));
      const rounds = Math.max(...grp.map((x) => idx[x].length));
      card.append(h('div', { class: 'muted', style: 'margin-top:8px;font-weight:600' }, `${ssLabel(grp.length)}: ${grp.join(' + ')}`));
      for (let r = 0; r < rounds; r++) {
        const used = grp.map((x) => idx[x][r]).filter((i) => i !== undefined);
        card.append(h('div', { class: 'item' },
          h('div', { class: 'l' }, `Rodada ${r + 1}: ` + grp.map((x) => (idx[x][r] === undefined ? `${x} —` : `${x} ${n1(sets[idx[x][r]].kg)}×${sets[idx[x][r]].reps}`)).join(' · ')),
          h('button', { class: 'ghost danger', 'aria-label': 'Remover rodada', onclick: () => {
            [...used].sort((a, b) => b - a).forEach((i) => w.sets.splice(i, 1));
            if (!w.sets.length) state.workouts = state.workouts.filter((x) => x !== w);
            save(); render();
          } }, '✕')));
      }
      continue;
    }
    done.add(ex);
    card.append(h('div', { class: 'muted', style: 'margin-top:8px;font-weight:600' }, ex));
    sets.forEach((s, i) => {
      if (s.ex !== ex) return;
      card.append(h('div', { class: 'item' },
        h('div', { class: 'l' }, `${n1(s.kg)} kg × ${s.reps}`, ' ', h('span', { class: 'tag' }, `RIR ${s.rir}`)),
        h('button', { class: 'ghost danger', 'aria-label': 'Remover série', onclick: () => { w.sets.splice(i, 1); if (!w.sets.length) state.workouts = state.workouts.filter((x) => x !== w); save(); render(); } }, '✕')));
    });
  }
  if (sets.length) card.append(h('p', { class: 'muted' }, `Volume total: ${n0(volume(sets))} kg`));
  app.append(card);

  historyCard(app);
}

function historyCard(app) {
  const hist = [...state.workouts].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  if (hist.length) app.append(h('div', { class: 'card' }, h('h2', {}, 'Histórico recente'),
    hist.map((x) => h('div', { class: 'item' },
      h('div', { class: 'l' }, `${fmtDate(x.date)} · ${x.name || sessionName(x.session)}`),
      h('div', { class: 'muted' }, `${x.sets.length} séries · ${n0(volume(x.sets))} kg`)))));
}

/* ---------- editor do plano ---------- */
function viewPlano(app) {
  const plan = state.plan;
  const persist = (focus) => { save(); ui.focus = focus || null; render(); };
  app.append(h('button', { class: 'ghost', onclick: () => { ui.sub = ''; render(); window.scrollTo(0, 0); } }, '← Voltar ao treino'));
  app.append(h('h1', {}, 'Meu plano'));

  app.append(h('div', { class: 'card' }, h('h2', {}, 'Semana'),
    plan.sessions.length ? [1, 2, 3, 4, 5, 6, 0].map((d) => h('div', { class: 'item' },
      h('div', { class: 'l', style: 'text-transform:capitalize' }, DAYS[d]),
      h('select', { style: 'width:auto;max-width:62%', value: plan.week[d] || '', onchange: (e) => { plan.week[d] = e.target.value || null; save(); } },
        h('option', { value: '' }, 'Descanso'), plan.sessions.map((s) => h('option', { value: s.id }, s.name)))))
      : h('p', { class: 'muted' }, 'Crie uma sessão para montar a semana.')));

  for (const s of plan.sessions) {
    const addInp = h('input', { type: 'text', placeholder: 'Novo exercício', 'data-add': s.id });
    const add = () => {
      const name = addInp.value.trim();
      if (!name) return;
      if (s.exercises.some((x) => x.toLowerCase() === name.toLowerCase())) return toast('Esse exercício já está na sessão');
      s.exercises.push(name); persist(`[data-add="${s.id}"]`);
    };
    addInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= s.exercises.length) return; [s.exercises[i], s.exercises[j]] = [s.exercises[j], s.exercises[i]]; persist(); };
    app.append(h('div', { class: 'card' },
      h('label', {}, 'Nome da sessão'),
      h('input', { type: 'text', value: s.name, onchange: (e) => { const v = e.target.value.trim(); if (v) { s.name = v; save(); } render(); } }),
      h('p', { class: 'muted' }, 'Toque em 🔗 para unir um exercício ao próximo da lista (biset, tri-set…). Use ↑ ↓ para organizar a ordem.'),
      s.exercises.length ? s.exercises.map((x, i) => {
        const grps = groupsOf(s.exercises, s.linkNext);
        const g = grps.find((q) => q.length > 1 && q.includes(x));
        const isLinked = (s.linkNext || []).includes(x) && i < s.exercises.length - 1;
        return h('div', { class: g ? 'item ss' : 'item' },
        h('div', { class: 'l' }, x, g && g[0] === x ? h('span', { class: 'tag', style: 'margin-left:6px' }, ssLabel(g.length)) : null),
        h('div', { class: 'fixed' },
          h('button', { class: isLinked ? 'ghost on' : 'ghost', disabled: i === s.exercises.length - 1, 'aria-label': isLinked ? 'Desfazer união com o próximo' : 'Unir com o próximo', onclick: () => {
            const set = new Set(s.linkNext || []); set.has(x) ? set.delete(x) : set.add(x); s.linkNext = [...set]; persist();
          } }, '🔗'),
          h('button', { class: 'ghost', disabled: i === 0, 'aria-label': 'Subir', onclick: () => move(i, -1) }, '↑'),
          h('button', { class: 'ghost', disabled: i === s.exercises.length - 1, 'aria-label': 'Descer', onclick: () => move(i, 1) }, '↓'),
          h('button', { class: 'ghost danger', 'aria-label': 'Remover exercício', onclick: () => { s.exercises.splice(i, 1); s.linkNext = (s.linkNext || []).filter((n) => n !== x); persist(); } }, '✕')));
      })
        : h('p', { class: 'muted' }, 'Nenhum exercício ainda.'),
      h('div', { class: 'row', style: 'margin-top:8px' }, addInp, h('button', { class: 'fixed', onclick: add }, 'Adicionar')),
      h('button', { class: 'ghost danger', style: 'margin-top:10px', onclick: () => {
        if (!confirm(`Excluir a sessão "${s.name}"? O histórico de treinos já registrados é mantido.`)) return;
        plan.sessions = plan.sessions.filter((x) => x.id !== s.id);
        for (const d of Object.keys(plan.week)) if (plan.week[d] === s.id) plan.week[d] = null;
        persist();
      } }, 'Excluir sessão')));
  }

  const nameInp = h('input', { type: 'text', placeholder: 'Ex.: Upper, Peito e tríceps, Full body' });
  const create = () => {
    const name = nameInp.value.trim();
    if (!name) return toast('Dê um nome à sessão');
    plan.sessions.push({ id: 's_' + uid(), name, exercises: [], linkNext: [] });
    const last = plan.sessions[plan.sessions.length - 1];
    persist(`[data-add="${last.id}"]`);
  };
  nameInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Nova sessão'), nameInp,
    h('button', { class: 'primary', onclick: create }, 'Criar sessão')));

  app.append(h('div', { class: 'card' }, h('h2', {}, 'Recomeçar'),
    h('p', { class: 'muted' }, 'O histórico de treinos já registrado é mantido nas duas opções.'),
    h('button', { onclick: () => { if (confirm('Trocar o seu plano pelo modelo Push / Pull / Legs / Torso / Limbs?')) { state.plan = structuredClone(DEFAULT_PLAN); persist(); } } }, 'Usar o modelo PPL + Torso + Limbs'),
    h('button', { class: 'ghost danger', style: 'margin-left:8px', onclick: () => { if (confirm('Apagar todas as sessões do plano e começar do zero?')) { state.plan = { sessions: [], week: {} }; persist(); } } }, 'Começar do zero')));
}

/* ---------- dieta ---------- */
function bar(label, val, target, unit) {
  const pct = target > 0 ? Math.min(100, (val / target) * 100) : 0;
  return h('div', {},
    h('div', { class: 'bar-h' }, h('span', {}, label), h('span', { class: 'muted' }, `${n0(val)} / ${n0(target)} ${unit}`)),
    h('div', { class: val > target * 1.05 ? 'bar over' : 'bar' }, h('i', { style: `width:${pct}%` })));
}

function viewDieta(app) {
  const p = state.profile;
  const t = targets(p);
  const foods = allFoods();
  const byId = Object.fromEntries(foods.map((f) => [f.id, f]));
  if (!byId[ui.food]) ui.food = foods[0].id;
  const day = state.meals.filter((m) => m.date === ui.dietDate && byId[m.foodId]);
  const tot = sumMacros(day.map((m) => macrosOf(byId[m.foodId], m.g)));

  app.append(h('h1', {}, 'Dieta'));
  app.append(h('div', { class: 'card' },
    h('label', {}, 'Dia'), h('input', { type: 'date', value: ui.dietDate, onchange: (e) => { ui.dietDate = e.target.value || today(); render(); } }),
    h('div', { style: 'margin-top:12px' }),
    bar('Calorias', tot.k, t.kcal, 'kcal'), bar('Proteína', tot.p, t.protein, 'g'),
    bar('Carboidrato', tot.c, t.carbs, 'g'), bar('Gordura', tot.f, t.fat, 'g')));

  const grams = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'g (pesado)', value: ui.grams, oninput: (e) => (ui.grams = e.target.value) });
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Adicionar alimento'),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Refeição'), h('select', { value: ui.meal, onchange: (e) => (ui.meal = e.target.value) },
        ['Café da manhã', 'Almoço', 'Lanche', 'Pré-treino', 'Pós-treino', 'Jantar', 'Ceia'].map((m) => h('option', { value: m }, m)))),
      h('div', {}, h('label', {}, 'Gramas'), grams)),
    h('label', {}, 'Alimento'),
    h('select', { value: ui.food, onchange: (e) => (ui.food = e.target.value) },
      [...foods].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((f) => h('option', { value: f.id }, f.name))),
    h('button', { class: 'primary', onclick: () => {
      const g = num(ui.grams);
      if (!(g > 0)) return toast('Informe as gramas');
      state.meals.push({ id: uid(), date: ui.dietDate, meal: ui.meal, foodId: ui.food, g });
      ui.grams = ''; save(); render(); toast('Adicionado');
    } }, 'Adicionar')));

  const list = h('div', { class: 'card' }, h('h2', {}, `Refeições de ${fmtDate(ui.dietDate)}`));
  if (!day.length) list.append(h('p', { class: 'muted' }, 'Nada registrado neste dia.'));
  for (const meal of [...new Set(day.map((m) => m.meal))]) {
    list.append(h('div', { class: 'muted', style: 'margin-top:8px;font-weight:600' }, meal));
    for (const m of day.filter((x) => x.meal === meal)) {
      const f = byId[m.foodId], mm = macrosOf(f, m.g);
      list.append(h('div', { class: 'item' },
        h('div', { class: 'l' }, `${f.name} — ${n0(m.g)} g`, h('div', { class: 'muted' }, `${n0(mm.k)} kcal · P ${n1(mm.p)} · C ${n1(mm.c)} · G ${n1(mm.f)}`)),
        h('button', { class: 'ghost danger', 'aria-label': 'Remover', onclick: () => { state.meals = state.meals.filter((x) => x.id !== m.id); save(); render(); } }, '✕')));
    }
  }
  app.append(list);

  app.append(profileCard(p, t));
  app.append(customFoodCard());
}

function profileCard(p, t) {
  const field = (label, key, opts = {}) => h('div', {}, h('label', {}, label),
    h('input', { type: 'text', inputmode: 'decimal', value: String(p[key]).replace('.', ','), onchange: (e) => {
      const v = num(e.target.value); if (Number.isFinite(v) && v >= (opts.min ?? 0)) { p[key] = v; save(); }
      render(); } }));
  const lbm = leanMass(p.weight, p.bf), mif = bmrMifflin(p), kat = bmrKatch(p);
  const sign = p.adj >= 0 ? '+' : '−';
  return h('div', { class: 'card' }, h('h2', {}, 'Meta e cálculo'),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Sexo'), h('select', { value: p.sex, onchange: (e) => { p.sex = e.target.value; save(); render(); } }, h('option', { value: 'm' }, 'Masculino'), h('option', { value: 'f' }, 'Feminino'))),
      field('Idade', 'age'), field('Altura (cm)', 'height')),
    h('div', { class: 'row' }, field('Peso (kg)', 'weight'), field('% gordura', 'bf')),
    h('label', {}, 'Nível de atividade'),
    h('select', { value: String(p.activity), onchange: (e) => { p.activity = parseFloat(e.target.value); save(); render(); } },
      ACTIVITY.map(([v, l]) => h('option', { value: String(v) }, `${String(v).replace('.', ',')} — ${l}`))),
    h('label', {}, 'Fórmula da TMB'),
    h('select', { value: p.formula, onchange: (e) => { p.formula = e.target.value; save(); render(); } },
      h('option', { value: 'mifflin' }, 'Mifflin-St Jeor (não depende do % de gordura)'),
      h('option', { value: 'katch' }, 'Katch-McArdle (usa massa magra)')),
    h('div', { class: 'row' }, field('Ajuste calórico (%)', 'adj', { min: -100 }), field('Proteína (g/kg)', 'protein'), field('Gordura (g/kg)', 'fat')),
    h('div', { class: 'hint' },
      `Meta: ${n0(t.kcal)} kcal · P ${n0(t.protein)} g · C ${n0(t.carbs)} g · G ${n0(t.fat)} g`),
    h('details', { style: 'margin-top:10px' }, h('summary', {}, 'Ver cada cálculo'),
      h('ol', { class: 'calc' },
        h('li', {}, `Massa magra = ${n1(p.weight)} × (1 − ${n1(p.bf)}/100) = ${n1(lbm)} kg`),
        h('li', {}, `TMB Mifflin-St Jeor = 10×${n1(p.weight)} + 6,25×${n0(p.height)} − 5×${n0(p.age)} ${p.sex === 'm' ? '+ 5' : '− 161'} = ${n0(mif)} kcal`),
        h('li', {}, `TMB Katch-McArdle = 370 + 21,6 × ${n1(lbm)} = ${n0(kat)} kcal`),
        h('li', {}, `Usada: ${p.formula === 'katch' ? 'Katch-McArdle' : 'Mifflin-St Jeor'} → ${n0(t.bmr)} kcal`),
        h('li', {}, `Gasto total = ${n0(t.bmr)} × ${String(p.activity).replace('.', ',')} = ${n0(t.tdee)} kcal`),
        h('li', {}, `Meta = ${n0(t.tdee)} × (1 ${sign} ${Math.abs(p.adj)}%) = ${n0(t.kcal)} kcal`),
        h('li', {}, `Proteína = ${String(p.protein).replace('.', ',')} g/kg × ${n1(p.weight)} kg = ${n0(t.protein)} g (${n0(t.protein * 4)} kcal)`),
        h('li', {}, `Gordura = ${String(p.fat).replace('.', ',')} g/kg × ${n1(p.weight)} kg = ${n0(t.fat)} g (${n0(t.fat * 9)} kcal)`),
        h('li', {}, `Carboidrato = (${n0(t.kcal)} − ${n0(t.protein * 4)} − ${n0(t.fat * 9)}) ÷ 4 = ${n0(t.carbs)} g`)),
      h('p', { class: 'muted' }, 'Referências usadas como ponto de partida (citadas de memória — confira as fontes antes de decidir): Mifflin et al., Am J Clin Nutr, 1990; equação de Katch-McArdle; Morton et al., Br J Sports Med, 2018 (proteína ≈ 1,6 g/kg como patamar de ganho, até ~2,2 g/kg no limite superior); Jäger et al., ISSN position stand, 2017 (1,4–2,0 g/kg). Déficit moderado com proteína alta e treino de força é a abordagem usual de recomposição, mas a resposta é individual: ajuste pelo peso e pelo desempenho nas próximas semanas.')));
}

function customFoodCard() {
  const f = { name: '', k: '', p: '', c: '', f: '' };
  const inp = (ph, key, text) => h('input', { type: 'text', inputmode: text ? 'text' : 'decimal', placeholder: ph, oninput: (e) => (f[key] = e.target.value) });
  return h('div', { class: 'card' }, h('details', {}, h('summary', {}, 'Cadastrar alimento (valores por 100 g)'),
    h('label', {}, 'Nome'), inp('Ex.: Iogurte grego', 'name', true),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'kcal'), inp('kcal', 'k')), h('div', {}, h('label', {}, 'Prot.'), inp('g', 'p')),
      h('div', {}, h('label', {}, 'Carb.'), inp('g', 'c')), h('div', {}, h('label', {}, 'Gord.'), inp('g', 'f'))),
    h('button', { class: 'primary', onclick: () => {
      const food = { id: 'c_' + uid(), name: f.name.trim(), k: num(f.k), p: num(f.p), c: num(f.c), f: num(f.f) };
      if (!food.name || [food.k, food.p, food.c, food.f].some((x) => !(x >= 0))) return toast('Preencha nome e os 4 valores');
      state.customFoods.push(food); ui.food = food.id; save(); render(); toast('Alimento cadastrado');
    } }, 'Salvar alimento'),
    state.customFoods.length ? h('div', {}, h('label', {}, 'Seus alimentos'), state.customFoods.map((x) => h('div', { class: 'item' },
      h('div', { class: 'l' }, x.name, h('div', { class: 'muted' }, `${n0(x.k)} kcal · P ${n1(x.p)} · C ${n1(x.c)} · G ${n1(x.f)}`)),
      h('button', { class: 'ghost danger', 'aria-label': 'Remover alimento', onclick: () => { state.customFoods = state.customFoods.filter((y) => y.id !== x.id); save(); render(); } }, '✕')))) : null));
}

/* ---------- corpo ---------- */
function chart(points, key, color) {
  const NS = 'http://www.w3.org/2000/svg';
  const pts = points.filter((x) => Number.isFinite(x[key]));
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 320 160'); svg.setAttribute('class', 'chart');
  if (pts.length < 2) return null;
  const vals = pts.map((x) => x[key]);
  const lo = Math.min(...vals) - 0.5, hi = Math.max(...vals) + 0.5;
  const X = (i) => 28 + (i / (pts.length - 1)) * 280, Y = (v) => 140 - ((v - lo) / (hi - lo)) * 120;
  const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  svg.append(mk('polyline', { points: pts.map((x, i) => `${X(i)},${Y(x[key])}`).join(' '), fill: 'none', stroke: color, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
  pts.forEach((x, i) => svg.append(mk('circle', { cx: X(i), cy: Y(x[key]), r: 3.5, fill: color })));
  svg.append(mk('text', { x: 2, y: 24, fill: '#8b95a8', 'font-size': 10 }, n1(hi)), mk('text', { x: 2, y: 140, fill: '#8b95a8', 'font-size': 10 }, n1(lo)),
    mk('text', { x: 28, y: 156, fill: '#8b95a8', 'font-size': 10 }, fmtDate(pts[0].date)),
    mk('text', { x: 308, y: 156, fill: '#8b95a8', 'font-size': 10, 'text-anchor': 'end' }, fmtDate(pts[pts.length - 1].date)));
  return svg;
}

function viewCorpo(app) {
  const sorted = [...state.body].sort((a, b) => a.date.localeCompare(b.date));
  app.append(h('h1', {}, 'Corpo'));
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Nova medida'),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Data'), h('input', { type: 'date', value: ui.bodyDate, onchange: (e) => (ui.bodyDate = e.target.value || today()) })),
      h('div', {}, h('label', {}, 'Peso (kg)'), h('input', { type: 'text', inputmode: 'decimal', value: ui.bodyW, oninput: (e) => (ui.bodyW = e.target.value) })),
      h('div', {}, h('label', {}, '% gordura'), h('input', { type: 'text', inputmode: 'decimal', value: ui.bodyBf, oninput: (e) => (ui.bodyBf = e.target.value) }))),
    h('button', { class: 'primary', onclick: () => {
      const w = num(ui.bodyW), bf = num(ui.bodyBf);
      if (!(w > 0)) return toast('Informe o peso');
      state.body = state.body.filter((x) => x.date !== ui.bodyDate);
      state.body.push({ date: ui.bodyDate, weight: w, bf: bf > 0 ? bf : null });
      const latest = [...state.body].sort((a, b) => b.date.localeCompare(a.date))[0];
      if (latest.date === ui.bodyDate) { state.profile.weight = w; if (bf > 0) state.profile.bf = bf; } // a meta da dieta acompanha a medida mais recente
      ui.bodyW = ''; ui.bodyBf = ''; save(); render(); toast('Medida salva');
    } }, 'Salvar')));

  const cw = chart(sorted.map((x) => ({ date: x.date, v: x.weight })), 'v', '#34d399');
  const cb = chart(sorted.filter((x) => x.bf).map((x) => ({ date: x.date, v: x.bf })), 'v', '#60a5fa');
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Peso (kg)'), cw || h('p', { class: 'muted' }, 'Registre ao menos 2 medidas para ver o gráfico.')));
  if (cb) app.append(h('div', { class: 'card' }, h('h2', {}, '% de gordura'), cb,
    h('p', { class: 'muted' }, 'Bioimpedância varia com hidratação e horário; compare sempre nas mesmas condições.')));
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Registros'),
    sorted.length ? [...sorted].reverse().map((x) => h('div', { class: 'item' },
      h('div', { class: 'l' }, `${fmtDate(x.date)} — ${n1(x.weight)} kg${x.bf ? ` · ${n1(x.bf)}%` : ''}`),
      h('button', { class: 'ghost danger', 'aria-label': 'Remover', onclick: () => { state.body = state.body.filter((y) => y.date !== x.date); save(); render(); } }, '✕')))
      : h('p', { class: 'muted' }, 'Nenhuma medida ainda.')));
}

/* ---------- dados ---------- */
function viewConfig(app) {
  app.append(h('h1', {}, 'Dados'));
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Instalar no celular'),
    h('p', { class: 'muted' }, 'iPhone: abra no Safari → botão Compartilhar → "Adicionar à Tela de Início". No PC: use o ícone de instalar na barra do Chrome/Edge.')));
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Backup'),
    h('p', { class: 'muted' }, 'Por enquanto os dados ficam só neste aparelho. Exporte um backup de vez em quando (e para levar do iPhone ao PC).'),
    h('button', { class: 'primary', onclick: () => {
      const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })), download: `hermes-fit-${today()}.json` });
      document.body.append(a); a.click(); a.remove(); toast('Backup exportado');
    } }, 'Exportar backup (JSON)'),
    h('label', {}, 'Importar backup (substitui os dados deste aparelho)'),
    h('input', { type: 'file', accept: 'application/json', onchange: async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const s = JSON.parse(await file.text());
        if (typeof s !== 'object' || !s || !Array.isArray(s.workouts) || !Array.isArray(s.meals)) throw new Error('formato');
        state = normalize(s);
        save(); render(); toast('Backup importado');
      } catch { toast('Arquivo inválido'); }
    } }),
    h('button', { class: 'ghost danger', style: 'margin-top:14px', onclick: () => {
      if (confirm('Apagar TODOS os dados deste aparelho?')) { state = structuredClone(DEFAULT); ui.session = defaultSession(ui.date); save(); render(); }
    } }, 'Apagar tudo')));
}

/* ---------- início ---------- */
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
