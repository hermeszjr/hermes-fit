import { ACTIVITY, GOALS, estimateBf, bfOf, defaultSel, selValue, migrateProfile, presetAmount, WATER, waterPlan, sweatRefill, targets, macrosOf, sumMacros, suggestNext, suggestSets, setsOf, DEFAULT_SETS, fmtDur, fmtLive, volume, leanMass, bmrMifflin, bmrKatch, groupsOf, ssLabel, TECHS, describeSet, shortSet, goalText, fmtClock } from './calc.js';
import { FOODS } from './foods.js';
import { TACO_RAW } from './foods-taco.js';
import { parseProtocol, toPlan, toSel, checkTaco, promptText, TEMPLATE } from './protocol.js';
import { DEFAULT_PLAN, DAYS, LOWER_RE } from './plan.js';
import * as sb from './sync.js';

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
  profile: { sex: 'm', age: 25, height: 175, weight: 75, bf: 0, bfManual: false, activity: 1.55, formula: 'mifflin', goal: 'both', sel: defaultSel() },
  customFoods: [], plan: DEFAULT_PLAN, planSeen: false, settings: { rest: 90, auto: true, cup: 250, waterSel: { k: 'top' } }, workouts: [], meals: [], body: [], water: {}, protocols: [], dietProto: null,
};
// Garante o formato atual (também usado ao importar backups e ao migrar dados antigos).
function normalize(s) {
  const out = { ...structuredClone(DEFAULT), ...s, profile: { ...structuredClone(DEFAULT.profile), ...migrateProfile(s.profile || {}), ...(s.profile && s.profile.bf > 0 && s.profile.bfManual === undefined ? { bfManual: true } : {}) }, settings: { ...DEFAULT.settings, ...(s.settings || {}) } };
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
  for (const s of out.plan.sessions) {
    s.linkNext = (s.linkNext || []).filter((n) => s.exercises.includes(n));
    s.goals = s.goals || {};
    for (const k of Object.keys(s.goals)) if (!s.exercises.includes(k)) delete s.goals[k];
    for (const x of s.exercises) { s.goals[x] = s.goals[x] || {}; if (!(s.goals[x].sets > 0)) s.goals[x].sets = DEFAULT_SETS; } // número de séries sempre definido
  }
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
/* ---------- conta e sincronização ---------- */
const SYNC_KEY = 'hermes-fit-sync', WELCOME_KEY = 'hermes-fit-welcome';
const syncMeta = () => { try { return JSON.parse(localStorage.getItem(SYNC_KEY) || '{}'); } catch { return {}; } };
const setMeta = (m) => localStorage.setItem(SYNC_KEY, JSON.stringify({ ...syncMeta(), ...m }));
let quiet = false, pushT = null, syncing = false;
const sync = { st: sb.getAuth() ? 'pending' : 'off', at: null, err: '', conflict: null, adopted: false };
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast('Não consegui salvar (armazenamento cheio ou bloqueado)'); }
  if (!quiet) { setMeta({ mod: Date.now() }); schedulePush(); }
}
function schedulePush() {
  if (!sb.getAuth()) return;
  sync.st = 'pending'; clearTimeout(pushT); pushT = setTimeout(() => syncNow(), 1500);
}
// sem dados próprios ainda (instalação nova): pode receber os dados da conta sem perguntar
const isFresh = () => !state.workouts.length && !state.meals.length && !state.body.length && !state.protocols.length && !Object.keys(state.water).length && !state.planSeen;
function adopt(remote) {
  quiet = true; state = normalize(remote.data); ui.session = defaultSession(ui.date); ui.ex = ''; save(); quiet = false;
  setMeta({ at: remote.updated_at, syncedMod: syncMeta().mod || 0 }); sync.adopted = true; sync.conflict = null;
}
function renderIfIdle() {
  const a = document.activeElement;
  if (a && ['INPUT', 'SELECT', 'TEXTAREA'].includes(a.tagName)) return;
  render();
}
async function syncNow() {
  if (!sb.getAuth() || syncing) return;
  syncing = true; sync.err = '';
  try {
    const m = syncMeta(), mod = m.mod || 0, dirty = mod > (m.syncedMod || 0);
    const remote = await sb.pull();
    if (!sb.getAuth()) { sync.st = 'off'; return; }
    if (!remote) { setMeta({ at: await sb.push(state), syncedMod: mod }); }
    else if (!m.at) { // primeira ligação desta conta com este aparelho
      if (isFresh()) adopt(remote);
      else if (JSON.stringify(normalize(structuredClone(remote.data))) === JSON.stringify(state)) setMeta({ at: remote.updated_at, syncedMod: mod });
      else sync.conflict = { remote };
    } else if (remote.updated_at !== m.at) { // há novidade na conta
      if (!dirty) adopt(remote); else sync.conflict = { remote };
    } else if (dirty) { setMeta({ at: await sb.push(state), syncedMod: mod }); }
    sync.st = sync.conflict ? 'conflict' : 'ok'; sync.at = Date.now();
  } catch (e) { sync.st = e.offline ? 'offline' : 'error'; sync.err = sb.friendly(e); }
  finally {
    syncing = false;
    const m2 = syncMeta(); if (sync.st === 'ok' && (m2.mod || 0) > (m2.syncedMod || 0)) schedulePush();
    if (ui.tab === 'config' || sync.conflict || sync.adopted || ui.welcome) { sync.adopted ? render() : renderIfIdle(); }
  }
}
const resolveConflict = async (useRemote) => {
  const c = sync.conflict; if (!c) return; sync.conflict = null;
  if (useRemote) adopt(c.remote);
  else { try { setMeta({ at: await sb.push(state), syncedMod: syncMeta().mod || 0 }); } catch (e) { sync.st = e.offline ? 'offline' : 'error'; sync.err = sb.friendly(e); render(); return; } }
  sync.st = 'ok'; sync.at = Date.now(); render(); toast(useRemote ? 'Dados da conta carregados' : 'Conta atualizada com os dados deste aparelho');
};

const defaultSession = (d) => {
  const id = state.plan.week[weekday(d)];
  return state.plan.sessions.some((s) => s.id === id) ? id : (state.plan.sessions[0]?.id ?? '');
};
const ui = {
  welcome: (localStorage.getItem(KEY) === null && !localStorage.getItem(WELCOME_KEY)) ? { step: 'start' } : null,
  tab: 'treino', sub: '', focus: null, ss: {}, tech: 'normal', parts: null, dead: false, openGoal: null,
  date: today(), session: defaultSession(today()), ex: '', kg: '', reps: '', rir: '1', extra: {},
  dietDate: today(), meal: 'Almoço', food: FOODS[0].id, grams: '', q: '', off: null,
  bodyDate: today(), bodyW: '', bodyBf: '', waterDate: today(), openDiet: null, protoOpen: null,
};

const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const TACO = TACO_RAW.map(([n, name, k, p, c, f]) => ({ id: 'taco:' + n, name, k, p, c, f, src: 'TACO' }));
const tacoById = new Map(TACO.map((x) => [x.id, x]));
const foodById = (id) => tacoById.get(id) || state.customFoods.find((x) => x.id === id) || FOODS.find((x) => x.id === id);
function searchFoods(q) {
  const terms = fold(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const pool = [...state.customFoods, ...FOODS.map((x) => ({ ...x, src: 'Básico' })), ...TACO];
  return pool.map((x) => ({ x, n: fold(x.name) })).filter(({ n }) => terms.every((t) => n.includes(t)))
    .sort((a, b) => (b.n.startsWith(terms[0]) - a.n.startsWith(terms[0])) || a.n.length - b.n.length).slice(0, 8).map((r) => r.x);
}

// alimentos da TACO mais parecidos com um texto (palavras em comum; ignora plural e acento), do mais próximo ao menos
function closestTaco(q, max = 8) {
  const stem = (w) => w.replace(/(es|s)$/, '');
  const ws = [...new Set(fold(q).split(/[^a-z0-9]+/).filter((w) => w.length >= 3).map(stem))];
  if (!ws.length) return [];
  return TACO.map((x) => { const nw = fold(x.name).split(/[^a-z0-9]+/).filter(Boolean).map(stem); const hit = ws.filter((w) => nw.some((n) => n === w || (w.length >= 4 && (n.startsWith(w) || w.startsWith(n) && n.length >= 4)))).length;
    return { x, s: hit / ws.length + hit / (nw.length + 1) * 0.5 - (fold(x.name).startsWith(ws[0]) ? 0 : 0.05) }; })
    .filter((r) => r.s > 0.3).sort((a, b) => b.s - a.s).slice(0, max).map((r) => r.x);
}

/* ---------- busca na internet (Open Food Facts) ---------- */
// Base colaborativa e aberta de produtos embalados. Limite do serviço: ~10 buscas por minuto, então só busca ao tocar no botão.
const OFF = 'https://world.openfoodfacts.org';
let lastOff = 0;
const offFood = (p) => {
  const n = p.nutriments || {};
  const k = n['energy-kcal_100g'] ?? (n.energy_100g != null ? n.energy_100g / 4.184 : null);
  if (!p.product_name || !Number.isFinite(k) || k < 0) return null;
  const brand = (p.brands || '').split(',')[0].trim();
  return { id: 'off:' + p.code, name: p.product_name.trim() + (brand ? ` — ${brand}` : ''), k: Math.round(k), p: +(n.proteins_100g || 0).toFixed(1), c: +(n.carbohydrates_100g || 0).toFixed(1), f: +(n.fat_100g || 0).toFixed(1), src: 'Open Food Facts' };
};
async function offSearch(q) {
  const code = q.replace(/\s/g, '');
  const fields = 'code,product_name,brands,nutriments';
  const url = /^\d{8,14}$/.test(code)
    ? `${OFF}/api/v2/product/${code}.json?fields=${fields}`
    : `${OFF}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=12&lc=pt&fields=${fields}`;
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const list = data.product ? [data.product] : data.products || [];
    return list.map(offFood).filter(Boolean);
  } finally { clearTimeout(to); }
}


/* ---------- primeiro acesso / conta ---------- */
function finishWelcome(openProto) {
  localStorage.setItem(WELCOME_KEY, '1'); ui.welcome = null; ui.tab = 'treino'; ui.sub = '';
  if (openProto) { state.planSeen = true; save(); ui.sub = 'protocolo'; }
  render(); document.getElementById('app').scrollTop = 0;
}
function viewWelcome(app) {
  const w = ui.welcome, set = (o) => { Object.assign(w, o); render(); };
  const back = w.overlay ? h('button', { class: 'ghost', 'data-w-back': '1', onclick: () => { ui.welcome = null; render(); } }, '← Voltar') : null;
  const msg = w.msg ? h('p', { class: w.err ? 'hint err' : 'hint', 'data-w-msg': '1' }, w.msg) : null;
  const wrap = (...k) => app.append(h('div', { class: 'welcome' }, h('div', { class: 'logo' }, '💪'), h('h1', {}, 'Hermes Fit'), ...k));
  const input = (label, attrs) => h('div', {}, h('label', {}, label), h('input', attrs));
  const val = (n) => document.querySelector(`[data-w-in="${n}"]`).value.trim();
  const run = async (fn) => {
    if (w.busy) return; w.busy = true; w.msg = ''; w.err = false;
    try { await fn(); } catch (e) { w.msg = sb.friendly(e); w.err = true; }
    w.busy = false; render();
  };

  if (w.step === 'start') return wrap(back,
    h('p', { class: 'muted' }, 'Treino, dieta, água e corpo em um só lugar, com progressão automática e o protocolo do seu coach.'),
    h('div', { class: 'card' }, h('b', {}, 'Com conta'), h('p', { class: 'muted', style: 'margin:4px 0 12px' }, 'Seus dados ficam guardados e aparecem em qualquer aparelho.'),
      h('button', { class: 'primary', 'data-w': 'signup', onclick: () => set({ step: 'auth', mode: 'signup', msg: '' }) }, 'Criar conta'),
      h('button', { class: 'ghost', 'data-w': 'login', style: 'margin-top:8px', onclick: () => set({ step: 'auth', mode: 'login', msg: '' }) }, 'Já tenho conta · Entrar')),
    w.overlay ? null : h('div', { class: 'card' }, h('b', {}, 'Sem conta'), h('p', { class: 'muted', style: 'margin:4px 0 12px' }, 'Os dados ficam só neste aparelho. Você pode criar uma conta depois, em Dados.'),
      h('button', { class: 'ghost', 'data-w': 'local', onclick: () => set({ step: 'how', msg: '' }) }, 'Usar sem conta')));

  if (w.step === 'auth' || w.step === 'forgot') {
    const signup = w.mode === 'signup', forgot = w.step === 'forgot';
    return wrap(h('h2', {}, forgot ? 'Recuperar senha' : signup ? 'Criar conta' : 'Entrar'),
      h('form', { onsubmit: (e) => { e.preventDefault(); run(async () => {
        const email = val('email').toLowerCase(); w.email = email;
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('valid email');
        if (forgot) { await sb.recover(email); w.msg = 'Se existir uma conta com este e-mail, enviamos um link para criar uma nova senha.'; return; }
        const pw = val('pw');
        if (signup && pw.length < 8) throw new Error('weak');
        if (signup) {
          const r = await sb.signUp(email, pw);
          if (r.needsConfirm) { w.step = 'confirm'; return; }
        } else await sb.signIn(email, pw);
        setMeta({ at: null, syncedMod: 0 }); sync.st = 'pending'; sync.adopted = false;
        await syncNow();
        if (sync.adopted) return finishWelcome(false);
        if (w.overlay || sync.conflict) { ui.welcome = null; localStorage.setItem(WELCOME_KEY, '1'); toast(signup ? 'Conta criada! Seus dados estão guardados.' : 'Conectado'); return; }
        w.step = 'how';
      }); } },
        input('E-mail', { type: 'email', 'data-w-in': 'email', autocomplete: 'email', inputmode: 'email', autocapitalize: 'none', value: w.email || '', required: true }),
        forgot ? null : input('Senha', { type: 'password', 'data-w-in': 'pw', autocomplete: signup ? 'new-password' : 'current-password', placeholder: signup ? 'mínimo 8 caracteres' : '', required: true }),
        msg,
        h('button', { class: 'primary', type: 'submit', 'data-w-go': '1', disabled: w.busy ? true : null, style: 'margin-top:12px' }, w.busy ? 'Aguarde…' : forgot ? 'Enviar link' : signup ? 'Criar conta' : 'Entrar')),
      !forgot && !signup ? h('button', { class: 'ghost', 'data-w': 'forgot', style: 'margin-top:8px', onclick: () => set({ step: 'forgot', msg: '' }) }, 'Esqueci minha senha') : null,
      h('button', { class: 'ghost', style: 'margin-top:8px', onclick: () => set(forgot ? { step: 'auth', mode: 'login', msg: '' } : { mode: signup ? 'login' : 'signup', msg: '' }) },
        forgot ? '← Voltar para entrar' : signup ? 'Já tenho conta · Entrar' : 'Não tenho conta · Criar'),
      h('button', { class: 'ghost', style: 'margin-top:8px', onclick: () => set({ step: 'start', msg: '' }) }, '← Voltar'));
  }

  if (w.step === 'confirm') return wrap(h('h2', {}, 'Confirme seu e-mail'),
    h('p', { class: 'muted' }, `Enviamos um link para ${w.email}. Toque nele para confirmar e depois volte aqui para entrar. Se não achar, olhe a caixa de spam.`),
    h('button', { class: 'primary', 'data-w': 'confirmed', onclick: () => set({ step: 'auth', mode: 'login', msg: '' }) }, 'Já confirmei · Entrar'));

  if (w.step === 'newpw') return wrap(h('h2', {}, 'Nova senha'),
    h('form', { onsubmit: (e) => { e.preventDefault(); run(async () => {
      const pw = val('pw'); if (pw.length < 8) throw new Error('weak');
      await sb.setPassword(pw); toast('Senha alterada'); setMeta({ at: null, syncedMod: 0 }); await syncNow(); finishWelcome(false);
    }); } }, input('Nova senha', { type: 'password', 'data-w-in': 'pw', autocomplete: 'new-password', placeholder: 'mínimo 8 caracteres', required: true }), msg,
      h('button', { class: 'primary', type: 'submit', style: 'margin-top:12px' }, 'Salvar senha')));

  if (w.step === 'data') {
    const p = state.profile;
    const f = (label, key, ph) => h('div', {}, h('label', {}, label), h('input', { type: 'text', inputmode: 'decimal', 'data-w-in': key, value: String(p[key]).replace('.', ','), placeholder: ph }));
    return wrap(h('h2', {}, 'Seus dados'),
      h('p', { class: 'muted' }, 'Servem para calcular calorias, água e % de gordura. Dá para mudar depois na aba Dieta.'),
      h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Sexo'), h('select', { 'data-w-in': 'sex', value: p.sex }, h('option', { value: 'm' }, 'Masculino'), h('option', { value: 'f' }, 'Feminino'))), f('Idade', 'age', 'anos')),
      h('div', { class: 'row' }, f('Altura (cm)', 'height', 'cm'), f('Peso (kg)', 'weight', 'kg')),
      h('label', {}, 'Objetivo'), h('select', { 'data-w-in': 'goal', value: p.goal }, Object.entries(GOALS).map(([k, g]) => h('option', { value: k }, g.label))),
      msg,
      h('button', { class: 'primary', 'data-w': 'data-next', style: 'margin-top:12px', onclick: () => {
        const v = (k) => num(document.querySelector(`[data-w-in="${k}"]`).value);
        const age = v('age'), height = v('height'), weight = v('weight');
        if (!(age >= 10 && age <= 100 && height >= 100 && height <= 230 && weight >= 30 && weight <= 300)) { set({ msg: 'Confira idade, altura e peso.', err: true }); return; }
        const goal = document.querySelector('[data-w-in="goal"]').value;
        Object.assign(p, { sex: document.querySelector('[data-w-in="sex"]').value, age, height, weight });
        if (p.goal !== goal) { p.goal = goal; p.sel = defaultSel(); }
        save(); finishWelcome(false);
      } }, 'Continuar'));
  }

  // 'how': como começar
  return wrap(h('h2', {}, 'Como você quer começar?'),
    h('p', { class: 'muted' }, 'Escolha o caminho mais direto para você. Dá para mudar depois.'),
    h('div', { class: 'card' }, h('b', {}, 'Seguir pelos cálculos do app'),
      h('p', { class: 'muted', style: 'margin:4px 0 12px' }, 'O app calcula calorias, macros e água com os seus dados e traz um plano de treino pronto para você editar.'),
      h('button', { class: 'primary', 'data-w': 'how-app', onclick: () => set({ step: 'data', msg: '' }) }, 'Usar os cálculos do app')),
    h('div', { class: 'card' }, h('b', {}, 'Já tenho um protocolo do meu coach'),
      h('p', { class: 'muted', style: 'margin:4px 0 12px' }, 'Você vai direto para a tela de importar o protocolo, com o passo a passo e o arquivo de instruções para o Claude.'),
      h('button', { class: 'ghost', 'data-w': 'how-proto', onclick: () => finishWelcome(true) }, 'Tenho um protocolo')));
}
function accountCard() {
  const a = sb.getAuth();
  if (!a) return h('div', { class: 'card', 'data-account': 'off' }, h('h2', {}, 'Conta'),
    h('p', { class: 'muted' }, 'Você está usando sem conta: seus dados ficam só neste aparelho. Com uma conta, eles ficam guardados e aparecem em qualquer aparelho.'),
    h('button', { class: 'primary', 'data-acc': 'signup', onclick: () => { ui.welcome = { step: 'auth', mode: 'signup', overlay: true }; render(); } }, 'Criar conta e guardar meus dados'),
    h('button', { class: 'ghost', 'data-acc': 'login', style: 'margin-top:8px', onclick: () => { ui.welcome = { step: 'auth', mode: 'login', overlay: true }; render(); } }, 'Já tenho conta · Entrar'));
  const hh = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const status = { ok: sync.at ? `✓ Sincronizado às ${hh(sync.at)}` : '✓ Conectado', pending: 'Sincronizando…', offline: 'Sem conexão: sincroniza quando a internet voltar.', error: sync.err || 'Não consegui sincronizar agora.', conflict: 'Escolha qual versão manter (aviso no topo).' }[sync.st] || '';
  return h('div', { class: 'card', 'data-account': 'on' }, h('h2', {}, 'Conta'),
    h('p', {}, 'Conectado como ', h('b', {}, a.user.email)), h('p', { class: 'muted', 'data-sync-status': sync.st }, status),
    h('button', { class: 'ghost', 'data-acc': 'sync', onclick: () => { sync.st = 'pending'; render(); syncNow(); } }, 'Sincronizar agora'),
    h('button', { class: 'ghost danger', 'data-acc': 'out', style: 'margin-top:8px', onclick: () => {
      if (!confirm('Sair da conta? Seus dados continuam neste aparelho, mas deixam de ser sincronizados.')) return;
      sb.signOut(); localStorage.removeItem(SYNC_KEY); sync.st = 'off'; sync.conflict = null; render(); toast('Você saiu da conta'); } }, 'Sair da conta'));
}

/* ---------- navegação ---------- */
const TABS = [['treino', '🏋️ Treino'], ['dieta', '🍽️ Dieta'], ['agua', '💧 Água'], ['corpo', '📈 Corpo'], ['config', '⚙️ Dados']];
function renderNav() {
  const nav = document.getElementById('nav'); nav.replaceChildren();
  for (const [id, label] of TABS) { const i = label.indexOf(' '); nav.append(h('button', { class: ui.tab === id ? 'on' : '', onclick: () => { ui.tab = id; render(); document.getElementById('app').scrollTop = 0; } }, h('span', { class: 'ni' }, label.slice(0, i)), ' ', h('small', {}, label.slice(i + 1)))); }
}
function render() {
  renderNav();
  const app = document.getElementById('app'); app.replaceChildren();
  if (ui.welcome) { document.getElementById('nav').replaceChildren(); return viewWelcome(app); }
  if (sync.conflict) app.append(h('div', { class: 'card', 'data-conflict': '1' }, h('h2', {}, '⚠️ Dados diferentes na conta e neste aparelho'),
    h('p', { class: 'muted' }, 'A sua conta tem dados que este aparelho não tem, e este aparelho tem mudanças que a conta não tem. Escolha qual versão manter.'),
    h('button', { class: 'primary', 'data-conflict-remote': '1', onclick: () => resolveConflict(true) }, 'Usar os dados da conta'),
    h('button', { class: 'ghost danger', 'data-conflict-local': '1', style: 'margin-top:8px', onclick: () => { if (confirm('Os dados da conta serão substituídos pelos deste aparelho. Continuar?')) resolveConflict(false); } }, 'Usar os dados deste aparelho (substitui a conta)')));
  ({ treino: viewTreino, dieta: viewDieta, agua: viewAgua, corpo: viewCorpo, config: viewConfig })[ui.tab](app);
  if (ui.focus) { document.querySelector(ui.focus)?.focus(); ui.focus = null; }
}

/* ---------- timer de descanso ---------- */
const timerEl = document.getElementById('timer');
let timer = null, timerText = null, audioCtx = null;

function unlockAudio() { // o iOS só libera áudio depois de um toque do usuário
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* sem áudio: segue só com o visual */ }
}
function beep() {
  try {
    if (!audioCtx) return;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 880; g.gain.value = 0.25;
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); setTimeout(() => o.stop(), 220);
  } catch { /* ignora */ }
}
const elapsed = () => Math.min(timer.dur, Math.round((Date.now() - timer.startedAt) / 1000));
function recordRest(secs) {
  if (!timer?.set) return;
  timer.set.rest = secs; save();
  // mostra o descanso na lista, sem tirar o foco se a pessoa estiver digitando
  const a = document.activeElement;
  if (ui.tab === 'treino' && !(a && ['INPUT', 'SELECT', 'TEXTAREA'].includes(a.tagName))) render();
}
function startTimer(dur, set) {
  unlockAudio();
  if (timer && !timer.done) recordRest(elapsed());
  timer = { dur, end: Date.now() + dur * 1000, startedAt: Date.now(), set, done: false };
  renderTimer();
}
function stopTimer() { if (timer && !timer.done) recordRest(elapsed()); timer = null; renderTimer(); }
function renderTimer() {
  timerEl.replaceChildren(); timerText = null;
  if (!timer) return;
  timerText = h('span', { class: 'tt' }, '');
  timerEl.append(timerText);
  if (timer.done) timerEl.append(h('div', { class: 'fixed' }, h('button', { onclick: stopTimer }, 'Ok')));
  else timerEl.append(h('div', { class: 'fixed' },
    h('button', { onclick: () => { timer.end -= 15000; timer.dur = Math.max(5, timer.dur - 15); tick(); } }, '−15'),
    h('button', { onclick: () => { timer.end += 15000; timer.dur += 15; tick(); } }, '+15'),
    h('button', { onclick: stopTimer }, 'Parar')));
  tick();
}
function tick() {
  if (!timer || !timerText) return;
  if (timer.done) { timerText.textContent = '✅ Descanso concluído'; return; }
  const left = Math.ceil((timer.end - Date.now()) / 1000);
  if (left <= 0) {
    timer.done = true; recordRest(timer.dur);
    beep(); setTimeout(beep, 350); setTimeout(beep, 700);
    try { navigator.vibrate?.([250, 120, 250]); } catch { /* iOS não vibra */ }
    renderTimer(); toast('Descanso concluído');
    return;
  }
  timerText.textContent = `⏱ ${fmtClock(left)}`;
}
setInterval(tick, 250);
document.addEventListener('visibilitychange', tick); // ao voltar para o app, o tempo restante é recalculado

/* ---------- treino ---------- */
const sessionName = (id) => state.plan.sessions.find((s) => s.id === id)?.name ?? id;
const sessionById = (id) => state.plan.sessions.find((s) => s.id === id);

function lastSets(ex, beforeDate) {
  const ws = state.workouts.filter((w) => w.date < beforeDate && w.sets.some((s) => s.ex === ex)).sort((a, b) => b.date.localeCompare(a.date));
  return ws.length ? { date: ws[0].date, sets: ws[0].sets.filter((s) => s.ex === ex) } : null;
}
const rirOpts = () => ['0', '1', '2', '3', '4'].map((r) => h('option', { value: r }, r === '0' ? '0 (falha)' : r));
const TECH_OPTS = [['normal', 'Normal'], ['drop', 'Drop set'], ['rp', 'Rest-pause'], ['cluster', 'Cluster'], ['myo', 'Myo-reps'], ['backoff', 'Back-off']];
const partLabel = (tech, i) => (tech === 'cluster' ? `Bloco ${i + 1} (reps)` : i === 0 ? (tech === 'myo' ? 'Ativação (reps)' : 'Série (reps)') : `Mini-série ${i} (reps)`);

function timerCard() {
  return h('div', { class: 'card' }, h('h2', {}, 'Descanso'),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Padrão (segundos)'), h('input', { type: 'text', inputmode: 'numeric', 'data-rest': '1', value: String(state.settings.rest), onchange: (e) => {
        const v = parseInt(e.target.value, 10); if (v >= 5 && v <= 1800) { state.settings.rest = v; save(); } render(); } })),
      h('div', {}, h('label', {}, 'Iniciar ao salvar série'), h('select', { value: state.settings.auto ? '1' : '0', onchange: (e) => { state.settings.auto = e.target.value === '1'; save(); } },
        h('option', { value: '1' }, 'Sim'), h('option', { value: '0' }, 'Não')))),
    h('div', { class: 'chips' }, [30, 60, 90, 120, 180, 240].map((sec) =>
      h('button', { class: 'chip', onclick: () => { state.settings.rest = sec; save(); startTimer(sec, null); render(); } }, fmtClock(sec)))),
    h('p', { class: 'muted' }, 'Toque num tempo para definir o padrão e iniciar agora. Se o exercício tiver descanso na meta, ele vale no lugar do padrão. O tempo descansado fica salvo na série.'));
}

let woTick = null;
function viewTreino(app) {
  if (ui.sub === 'plano') return viewPlano(app);
  if (ui.sub === 'protocolo') return viewProtocolo(app);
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
  const sess = sessionById(ui.session);
  const exs = sess.exercises;
  if (!exs.includes(ui.ex)) ui.ex = exs[0] ?? '';
  const groups = groupsOf(exs, sess.linkNext);
  const linked = new Set(groups.filter((g) => g.length > 1).flat());
  const group = groups.find((g) => g.includes(ui.ex)) || [ui.ex];
  const w = state.workouts.find((x) => x.date === ui.date && x.session === ui.session);
  const goal = sess.goals[ui.ex];

  const getWorkout = () => {
    let wk = state.workouts.find((x) => x.date === ui.date && x.session === ui.session);
    if (!wk) { wk = { id: uid(), date: ui.date, session: ui.session, name: sessionName(ui.session), sets: [] }; state.workouts.push(wk); }
    return wk;
  };
  const doneN = (ex) => (w ? w.sets.filter((s) => s.ex === ex).length : 0);
  const metaLine = (ex) => {
    const g = sess.goals[ex] || {}, N = setsOf(g), n = doneN(ex);
    return `Meta: ${goalText({ ...g, sets: N })} · hoje ${n}/${N}${n >= N ? ' ✓' : ''}`;
  };
  const sugOf = (ex, sets) => {
    const g = sess.goals[ex] || {};
    return suggestSets(sets, { lower: LOWER_RE.test(ex) || LOWER_RE.test(sessionName(ui.session)), repMin: g.repMin || 8, repMax: g.repMax || 12, nSets: setsOf(g), inc: g.inc });
  };
  const tgtOf = (sug, n) => (sug ? sug.reps[Math.min(n, sug.reps.length - 1)] : null);
  const repsTxt = (r) => (r.every((x) => x === r[0]) ? `${r.length}×${r[0]}` : r.join(' · ') + ' reps');
  const goEx = (x) => { ui.ex = x; ui.tech = 'normal'; ui.parts = null; ui.kg = ''; ui.reps = ''; render(); };
  const dropEmpty = () => { if (w && !w.sets.length && !w.start) state.workouts = state.workouts.filter((x) => x !== w); };

  /* início e fim do treino */
  const hhmm = (iso) => new Date(iso).toTimeString().slice(0, 5);
  const startWorkout = () => { const wk = getWorkout(); wk.start = new Date().toISOString(); delete wk.end; save(); render(); toast('Treino iniciado'); };
  const finishWorkout = () => { const wk = getWorkout(); wk.end = new Date().toISOString(); if (!wk.start) wk.start = wk.end; save(); render(); toast(`Treino finalizado · ${fmtDur(new Date(wk.end) - new Date(wk.start))} · ${n0(volume(wk.sets))} kg de volume`); };
  const setTime = (which, val) => {
    const wk = getWorkout(); if (!val) return;
    const d = new Date(`${ui.date}T${val}:00`);
    if (isNaN(d)) return;
    const next = { start: wk.start, end: wk.end, [which]: d.toISOString() };
    if (next.start && next.end && new Date(next.end) <= new Date(next.start)) return toast('O fim precisa ser depois do início');
    Object.assign(wk, next); save(); render();
  };
  const running = w && w.start && !w.end;
  clearInterval(woTick);
  const woCard = (h('div', { class: 'card', 'data-wo': '1' }, h('h2', {}, 'Cronômetro do treino'),
    !w || !w.start
      ? [h('p', { class: 'muted' }, 'Toque quando começar para registrar o horário de início.'), h('button', { class: 'primary', 'data-wo-start': '1', onclick: startWorkout }, '▶️ Iniciar treino')]
      : running
        ? [h('div', { class: 'big', 'data-wo-clock': '1', style: 'font-size:34px;font-weight:700;color:var(--acc)' }, fmtLive(Date.now() - new Date(w.start))),
            h('p', { class: 'muted' }, `Início às ${hhmm(w.start)}`), h('button', { class: 'primary', 'data-wo-end': '1', onclick: finishWorkout }, '🏁 Finalizar treino')]
        : [h('div', { class: 'hint', 'data-wo-done': '1' }, `✅ Treino finalizado · ${hhmm(w.start)} às ${hhmm(w.end)} · duração ${fmtDur(new Date(w.end) - new Date(w.start))}`),
            h('button', { class: 'ghost', 'data-wo-reopen': '1', onclick: () => { delete w.end; save(); render(); } }, 'Reabrir treino')],
    w && w.start ? h('details', { style: 'margin-top:8px' }, h('summary', { class: 'muted' }, 'Ajustar horários'),
      h('div', { class: 'row' },
        h('div', {}, h('label', {}, 'Início'), h('input', { type: 'time', 'data-wo-t': 'start', value: hhmm(w.start), onchange: (e) => setTime('start', e.target.value) })),
        w.end ? h('div', {}, h('label', {}, 'Fim'), h('input', { type: 'time', 'data-wo-t': 'end', value: hhmm(w.end), onchange: (e) => setTime('end', e.target.value) })) : null)) : null));
  if (running) woTick = setInterval(() => {
    const el = document.querySelector('[data-wo-clock]');
    if (!el) return clearInterval(woTick);
    el.textContent = fmtLive(Date.now() - new Date(w.start));
  }, 1000);

  /* meta de séries concluída: mais uma série ou próximo exercício */
  const donePanel = (grp) => {
    const N = Math.max(...grp.map((x) => setsOf(sess.goals[x]))), n = Math.max(...grp.map(doneN));
    const key = `${ui.date}|${ui.session}|${grp[0]}`, extra = ui.extra[key] || 0;
    if (n < N + extra) return null;
    const gi = groups.findIndex((g) => g.includes(ui.ex)), next = groups[gi + 1] ? groups[gi + 1][0] : null;
    const unit = grp.length > 1 ? 'rodada' : 'série';
    return h('div', { 'data-done': '1' },
      h('div', { class: 'hint' }, `✓ ${grp.join(' + ')}: ${n}/${N} ${unit}s concluídas`),
      h('button', { 'data-more': '1', onclick: () => { ui.extra[key] = extra + 1; render(); } }, `➕ Fazer mais ${grp.length > 1 ? 'uma' : 'uma'} ${unit}`),
      next ? h('button', { class: 'primary', 'data-next': '1', onclick: () => goEx(next) }, `➡️ Próximo exercício: ${next}`)
        : [h('p', { class: 'muted' }, 'Esse foi o último exercício da sessão.'), running ? h('button', { class: 'primary', 'data-finish-inline': '1', onclick: finishWorkout }, '🏁 Finalizar treino') : null]);
  };
  const deadBox = (get, set) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: get(), onchange: (e) => set(e.target.checked) }), 'Dead stop');

  app.append(h('div', { class: 'card' },
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Data'), h('input', { type: 'date', value: ui.date, onchange: (e) => { ui.date = e.target.value || today(); ui.session = defaultSession(ui.date); render(); } })),
      h('div', {}, h('label', {}, 'Sessão'), h('select', { value: ui.session, onchange: (e) => { ui.session = e.target.value; render(); } },
        plan.sessions.map((s) => h('option', { value: s.id }, s.name))))),
    plan.week[dow] ? null : h('p', { class: 'muted' }, `${DAYS[dow]} é dia de descanso no seu plano. Você ainda pode registrar um treino.`),
    h('details', { 'data-prog': '1' }, h('summary', { class: 'muted' }, '💡 Progressão para hoje'),
      exs.map((x) => { const l = lastSets(x, ui.date), s = l ? sugOf(x, l.sets) : null;
        return h('div', { class: 'muted' }, `• ${x}: ` + (s ? `${n1(s.kg)} kg · ${repsTxt(s.reps)}${s.up ? ' ⬆ subir carga' : s.down ? ' ⬇ reduzir carga' : ''}` : 'sem histórico (escolha uma carga)')); })),
    h('button', { class: 'ghost', onclick: () => { ui.sub = 'plano'; render(); } }, '✏️ Editar meu plano')));

  app.append(woCard);

  /* rodada de biset / tri-set / giant set */
  const ssForm = (grp) => {
    for (const x of grp) ui.ss[x] = ui.ss[x] || { kg: '', reps: '', rir: '1', dead: false };
    return [
      h('div', { class: 'hint' }, `${ssLabel(grp.length)}: ${grp.join(' → ')}. Registre a rodada de uma vez; deixe as repetições em branco do que não fez.`),
      grp.map((x) => {
        const st = ui.ss[x];
        const lx = lastSets(x, ui.date);
        const sx = lx ? sugOf(x, lx.sets) : null;
        if (sx && st.kg === '') st.kg = String(sx.kg).replace('.', ',');
        if (sx && st.reps === '') st.reps = String(tgtOf(sx, doneN(x)));
        return h('div', { style: 'margin-top:12px' },
          h('div', { style: 'font-weight:600' }, x),
          metaLine(x) ? h('div', { class: 'muted' }, metaLine(x)) : null,
          h('div', { class: 'muted' }, lx ? `Última vez (${fmtDate(lx.date)}): ${lx.sets.map(shortSet).join(' · ')}${sx ? ` → sugestão ${n1(sx.kg)}×${tgtOf(sx, doneN(x))}${sx.up ? ' (subir carga)' : sx.down ? ' (reduzir carga)' : ''}` : ''}` : 'Sem histórico ainda.'),
          h('div', { class: 'row' },
            h('div', {}, h('label', {}, 'Carga (kg)'), h('input', { type: 'text', inputmode: 'decimal', placeholder: 'kg', 'data-ss': x, value: st.kg, oninput: (e) => (st.kg = e.target.value) })),
            h('div', {}, h('label', {}, 'Repetições'), h('input', { type: 'text', inputmode: 'numeric', placeholder: 'reps', 'data-ssr': x, value: st.reps, oninput: (e) => (st.reps = e.target.value) })),
            h('div', {}, h('label', {}, 'RIR'), h('select', { value: st.rir, onchange: (e) => (st.rir = e.target.value) }, rirOpts()))),
          deadBox(() => st.dead, (v) => (st.dead = v)));
      }),
      h('button', { class: 'primary', onclick: () => {
        const add = [];
        for (const x of grp) {
          const st = ui.ss[x], r = parseInt(st.reps, 10);
          if (!(r > 0)) continue;
          const k = num(st.kg);
          if (!(k >= 0)) return toast(`Informe a carga de ${x}`);
          const set = { ex: x, kg: k, reps: r, rir: parseInt(st.rir, 10) };
          if (st.dead) set.deadStop = true;
          add.push(set);
        }
        if (!add.length) return toast('Preencha as repetições de ao menos um exercício');
        getWorkout().sets.push(...add);
        for (const x of grp) ui.ss[x].reps = '';
        save();
        if (state.settings.auto) startTimer(Math.max(state.settings.rest, ...grp.map((x) => sess.goals[x]?.rest || 0)), add[add.length - 1]);
        render(); toast('Rodada salva');
      } }, 'Adicionar rodada'),
    ];
  };

  /* série simples ou com técnica */
  const singleForm = () => {
    const last = ui.ex ? lastSets(ui.ex, ui.date) : null;
    const sug = last ? sugOf(ui.ex, last.sets) : null;
    const tech = ui.tech;
    if (sug && (tech === 'normal' || tech === 'backoff')) {
      if (ui.kg === '') ui.kg = String(sug.kg).replace('.', ',');
      if (ui.reps === '') ui.reps = String(tgtOf(sug, doneN(ui.ex)));
    }
    const wantLen = { drop: 2, rp: 3, myo: 4, cluster: 4 }[tech];
    if (wantLen && !ui.parts) ui.parts = Array.from({ length: wantLen }, () => ({ kg: '', reps: '' }));
    const kgInp = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'kg', value: ui.kg, oninput: (e) => (ui.kg = e.target.value) });
    const rirSel = h('select', { value: ui.rir, onchange: (e) => (ui.rir = e.target.value) }, rirOpts());
    const partBtns = (addLabel) => h('div', { class: 'row', style: 'margin-top:8px' },
      h('button', { onclick: () => { ui.parts.push({ kg: '', reps: '' }); render(); } }, addLabel),
      h('button', { class: 'ghost', disabled: ui.parts.length <= 2, onclick: () => { ui.parts.pop(); render(); } }, 'Remover última'));
    let fields;
    if (tech === 'normal' || tech === 'backoff') {
      fields = h('div', { class: 'row' },
        h('div', {}, h('label', {}, 'Carga (kg)'), kgInp),
        h('div', {}, h('label', {}, 'Repetições'), h('input', { type: 'text', inputmode: 'numeric', placeholder: 'reps', value: ui.reps, oninput: (e) => (ui.reps = e.target.value) })),
        h('div', {}, h('label', {}, 'RIR'), rirSel));
    } else if (tech === 'drop') {
      fields = [
        ui.parts.map((p, i) => h('div', { class: 'row' },
          h('div', {}, h('label', {}, i === 0 ? 'Série principal (kg)' : `Redução ${i} (kg)`), h('input', { type: 'text', inputmode: 'decimal', placeholder: 'kg', 'data-pk': i, value: p.kg, oninput: (e) => (p.kg = e.target.value) })),
          h('div', {}, h('label', {}, 'Repetições'), h('input', { type: 'text', inputmode: 'numeric', placeholder: 'reps', 'data-pr': i, value: p.reps, oninput: (e) => (p.reps = e.target.value) })))),
        partBtns('+ Redução'),
        h('label', {}, 'RIR (da última parte)'), rirSel,
      ];
    } else {
      fields = [
        h('label', {}, 'Carga (kg) — a mesma em todas as partes'), kgInp,
        ui.parts.map((p, i) => h('div', {}, h('label', {}, partLabel(tech, i)),
          h('input', { type: 'text', inputmode: 'numeric', placeholder: 'reps', 'data-pr': i, value: p.reps, oninput: (e) => (p.reps = e.target.value) }))),
        partBtns(tech === 'cluster' ? '+ Bloco' : '+ Mini-série'),
        h('label', {}, 'RIR (da última parte)'), rirSel,
      ];
    }
    return [
      metaLine(ui.ex) ? h('div', { class: 'hint' }, metaLine(ui.ex)) : null,
      last ? h('div', { class: 'muted', style: 'margin-top:8px' },
        `Última vez (${fmtDate(last.date)}): ` + last.sets.map(shortSet).join(' · '),
        sug ? [h('div', {}, `Sugestão: ${n1(sug.kg)} kg × ${tgtOf(sug, doneN(ui.ex))}${sug.up ? ' (subir carga)' : sug.down ? ' (reduzir carga)' : ''}`),
          h('div', {}, `Séries de hoje: ${n1(sug.kg)} kg · ${repsTxt(sug.reps)}`), h('div', { 'data-why': '1' }, sug.why)] : null)
        : h('p', { class: 'muted' }, 'Sem histórico desse exercício ainda.'),
      h('label', {}, 'Técnica'),
      h('select', { 'data-tech': '1', value: tech, onchange: (e) => { ui.tech = e.target.value; ui.parts = null; render(); } }, TECH_OPTS.map(([v, l]) => h('option', { value: v }, l))),
      fields,
      deadBox(() => ui.dead, (v) => (ui.dead = v)),
      h('button', { class: 'primary', onclick: () => {
        const rir = parseInt(ui.rir, 10);
        let set;
        if (tech === 'normal' || tech === 'backoff') {
          const k = num(ui.kg), r = parseInt(ui.reps, 10);
          if (!(k >= 0) || !(r > 0)) return toast('Preencha carga e repetições');
          set = { ex: ui.ex, kg: k, reps: r, rir };
          if (tech === 'backoff') set.tech = 'backoff';
        } else if (tech === 'drop') {
          const parts = [];
          for (const p of ui.parts) {
            if (p.kg === '' && p.reps === '') continue;
            const k = num(p.kg), r = parseInt(p.reps, 10);
            if (!(k >= 0) || !(r > 0)) return toast('Preencha carga e repetições de cada parte');
            parts.push({ kg: k, reps: r });
          }
          if (parts.length < 2) return toast('Informe a série principal e ao menos uma redução');
          set = { ex: ui.ex, kg: parts[0].kg, reps: parts.reduce((a, p) => a + p.reps, 0), rir, tech: 'drop', parts };
        } else {
          const k = num(ui.kg);
          const reps = ui.parts.map((p) => parseInt(p.reps, 10)).filter((r) => r > 0);
          if (!(k >= 0)) return toast('Informe a carga');
          if (reps.length < 2) return toast('Informe as repetições de ao menos 2 partes');
          set = { ex: ui.ex, kg: k, reps: reps.reduce((a, r) => a + r, 0), rir, tech, parts: reps.map((r) => ({ kg: k, reps: r })) };
        }
        if (ui.dead) set.deadStop = true;
        getWorkout().sets.push(set);
        if (tech === 'drop') ui.kg = String(set.parts[0].kg).replace('.', ',');
        ui.reps = ''; ui.parts = null;
        save();
        if (state.settings.auto) startTimer(goal?.rest || state.settings.rest, set);
        render(); toast('Série salva');
      } }, 'Adicionar série'),
    ];
  };

  app.append(h('div', { class: 'card' },
    h('h2', {}, 'Registrar série'),
    exs.length ? [
      h('label', {}, 'Exercício'),
      h('select', { value: ui.ex, onchange: (e) => goEx(e.target.value) },
        exs.map((x) => h('option', { value: x }, (linked.has(x) ? '🔗 ' : '') + x + ` (${doneN(x)}/${setsOf(sess.goals[x])}${doneN(x) >= setsOf(sess.goals[x]) ? ' ✓' : ''})`))),
      ...(donePanel(group) ? [donePanel(group)] : group.length > 1 ? ssForm(group) : singleForm()),
    ] : h('p', { class: 'muted' }, 'Esta sessão ainda não tem exercícios. Adicione no plano.'),
    h('details', {}, h('summary', { class: 'muted' }, 'Adicionar exercício a esta sessão'),
      (() => {
        const inp = h('input', { type: 'text', placeholder: 'Nome do exercício' });
        return h('div', {}, inp, h('button', { class: 'primary', onclick: () => {
          const name = inp.value.trim();
          if (!name || exs.some((x) => x.toLowerCase() === name.toLowerCase())) return toast('Nome vazio ou já existe');
          exs.push(name); sess.goals[name] = { sets: DEFAULT_SETS }; ui.ex = name; ui.kg = ''; ui.reps = ''; save(); render();
        } }, 'Adicionar à sessão'));
      })())));

  app.append(timerCard());

  // séries do dia, agrupadas por exercício (grupos aparecem por rodada)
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
          h('div', { class: 'l' }, `Rodada ${r + 1}: ` + grp.map((x) => (idx[x][r] === undefined ? `${x} —` : `${x} ${shortSet(sets[idx[x][r]])}${sets[idx[x][r]].deadStop ? ' (dead stop)' : ''}`)).join(' · ')),
          h('button', { class: 'ghost danger', 'aria-label': 'Remover rodada', onclick: () => {
            [...used].sort((a, b) => b - a).forEach((i) => w.sets.splice(i, 1));
            dropEmpty();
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
        h('div', { class: 'l' }, describeSet(s),
          s.rest ? h('span', { class: 'tag' }, `⏱ ${fmtClock(s.rest)}`) : null,
          h('span', { class: 'tag' }, `RIR ${s.rir}`)),
        h('button', { class: 'ghost danger', 'aria-label': 'Remover série', onclick: () => { w.sets.splice(i, 1); dropEmpty(); save(); render(); } }, '✕')));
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
      h('div', { class: 'muted' }, `${x.sets.length} séries · ${n0(volume(x.sets))} kg${x.start && x.end ? ` · ⏱ ${fmtDur(new Date(x.end) - new Date(x.start))}` : ''}`)))));
}

/* ---------- editor do plano ---------- */
// Meta de um exercício: séries, faixa de reps, RIR, descanso e técnica planejada (tudo opcional)
function goalBox(s, x) {
  const key = `${s.id}|${x}`;
  const g0 = s.goals[x] || {};
  const label = () => '🎯 ' + goalText({ ...(s.goals[x] || {}), sets: setsOf(s.goals[x]) });
  const sum = h('summary', { class: 'muted' }, label());
  const upd = (prop, val) => {
    const g = (s.goals[x] = s.goals[x] || {});
    if (val == null) delete g[prop]; else g[prop] = val;
    let swapped = false;
    if (g.repMin && g.repMax && g.repMin > g.repMax) { [g.repMin, g.repMax] = [g.repMax, g.repMin]; swapped = true; }
    if (!Object.keys(g).length) delete s.goals[x];
    save();
    if (swapped) { ui.openGoal = key; render(); } else sum.textContent = label();
  };
  const numField = (lab, prop, ph, min = 1) => h('div', {}, h('label', {}, lab),
    h('input', { type: 'text', inputmode: 'numeric', placeholder: ph, 'data-goal': prop, value: g0[prop] != null ? String(g0[prop]) : '',
      onchange: (e) => { const v = parseInt(e.target.value, 10); upd(prop, v >= min ? v : null); } }));
  return h('details', { class: 'goal', open: ui.openGoal === key },
    sum,
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Séries (fixo)'),
        h('input', { type: 'text', inputmode: 'numeric', placeholder: String(DEFAULT_SETS), 'data-goal': 'sets', value: String(setsOf(g0)), onchange: (e) => { const v = parseInt(e.target.value, 10); upd('sets', v >= 1 && v <= 20 ? v : DEFAULT_SETS); e.target.value = String(v >= 1 && v <= 20 ? v : DEFAULT_SETS); } })),
      numField('Reps mín', 'repMin', '8'), numField('Reps máx', 'repMax', '12')),
    h('div', {}, h('label', {}, 'Salto de carga na progressão (kg)'),
      h('input', { type: 'text', inputmode: 'decimal', placeholder: 'padrão 2,5 (5 em pernas)', 'data-goal': 'inc', value: g0.inc != null ? String(g0.inc).replace('.', ',') : '',
        onchange: (e) => { const v = num(e.target.value); upd('inc', v > 0 && v <= 50 ? v : null); } })),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'RIR'), h('select', { 'data-goal': 'rir', value: g0.rir != null ? String(g0.rir) : '', onchange: (e) => upd('rir', e.target.value === '' ? null : parseInt(e.target.value, 10)) },
        h('option', { value: '' }, '—'), ['0', '1', '2', '3', '4'].map((r) => h('option', { value: r }, r)))),
      numField('Descanso (s)', 'rest', '90', 5)),
    h('label', {}, 'Técnica planejada'),
    h('select', { 'data-goal': 'tech', value: g0.tech || '', onchange: (e) => upd('tech', e.target.value || null) },
      h('option', { value: '' }, '—'), Object.entries(TECHS).map(([v, l]) => h('option', { value: v }, l))));
}

function viewPlano(app) {
  const plan = state.plan;
  const persist = (focus) => { save(); ui.focus = focus || null; render(); };
  app.append(h('button', { class: 'ghost', onclick: () => { ui.sub = ''; render(); document.getElementById('app').scrollTop = 0; } }, '← Voltar ao treino'));
  app.append(h('h1', {}, 'Meu plano'));
  app.append(h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Recebeu um protocolo de treino e dieta do seu coach? Importe e use como seu plano.'),
    h('button', { 'data-open-proto': '1', onclick: () => { ui.sub = 'protocolo'; render(); document.getElementById('app').scrollTop = 0; } }, '📋 Protocolo do coach')));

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
      s.exercises.push(name); (s.goals[name] = s.goals[name] || {}).sets = DEFAULT_SETS; ui.openGoal = `${s.id}|${name}`; persist(`[data-add="${s.id}"]`); // já abre a meta para preencher
    };
    addInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= s.exercises.length) return; [s.exercises[i], s.exercises[j]] = [s.exercises[j], s.exercises[i]]; persist(); };
    app.append(h('div', { class: 'card' },
      h('label', {}, 'Nome da sessão'),
      h('input', { type: 'text', value: s.name, onchange: (e) => { const v = e.target.value.trim(); if (v) { s.name = v; save(); } render(); } }),
      h('p', { class: 'muted' }, 'Toque em 🔗 para unir um exercício ao próximo da lista (biset, tri-set…). Use ↑ ↓ para organizar a ordem e 🎯 para definir a meta de cada exercício.'),
      s.exercises.length ? s.exercises.map((x, i) => {
        const grps = groupsOf(s.exercises, s.linkNext);
        const g = grps.find((q) => q.length > 1 && q.includes(x));
        const isLinked = (s.linkNext || []).includes(x) && i < s.exercises.length - 1;
        return h('div', { class: 'exwrap' },
          h('div', { class: g ? 'item ss' : 'item' },
            h('div', { class: 'l' }, x, g && g[0] === x ? h('span', { class: 'tag' }, ssLabel(g.length)) : null),
            h('div', { class: 'fixed' },
              h('button', { class: isLinked ? 'ghost on' : 'ghost', disabled: i === s.exercises.length - 1, 'aria-label': isLinked ? 'Desfazer união com o próximo' : 'Unir com o próximo', onclick: () => {
                const set = new Set(s.linkNext || []); set.has(x) ? set.delete(x) : set.add(x); s.linkNext = [...set]; persist();
              } }, '🔗'),
              h('button', { class: 'ghost', disabled: i === 0, 'aria-label': 'Subir', onclick: () => move(i, -1) }, '↑'),
              h('button', { class: 'ghost', disabled: i === s.exercises.length - 1, 'aria-label': 'Descer', onclick: () => move(i, 1) }, '↓'),
              h('button', { class: 'ghost danger', 'aria-label': 'Remover exercício', onclick: () => {
                s.exercises.splice(i, 1); s.linkNext = (s.linkNext || []).filter((n) => n !== x); delete s.goals[x]; persist();
              } }, '✕'))),
          goalBox(s, x));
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
    plan.sessions.push({ id: 's_' + uid(), name, exercises: [], linkNext: [], goals: {} });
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
/* protocolo de dieta ativo: as metas e as refeições dele valem no lugar do cálculo do app */
function activeDiet() { const p = state.protocols.find((x) => x.id === state.dietProto); return p && p.dieta ? p : null; }
function effTargets(t) {
  const p = activeDiet(); if (!p) return t;
  const d = p.dieta, kcal = d.kcal || t.kcal, protein = d.proteina_g || t.protein, fat = d.gordura_g || t.fat;
  return { ...t, kcal, protein, fat, carbs: d.carbo_g || Math.max(0, (kcal - protein * 4 - fat * 9) / 4) };
}
function dietPlanCard() {
  const p = activeDiet(); if (!p) return null;
  const date = ui.dietDate;
  const logged = (r, i) => state.meals.filter((m) => m.date === date && m.meal === r.nome && m.foodId === 'taco:' + i.taco);
  const card = h('div', { class: 'card', 'data-diet-plan': p.id }, h('h2', {}, 'Dieta do protocolo'),
    h('div', { class: 'muted' }, `${p.nome}${p.coach ? ` · ${p.coach}` : ''} — o que comer em cada refeição`));
  for (const r of p.dieta.refeicoes) {
    const reg = r.itens.filter((i) => i.taco && i.gramas && tacoById.get('taco:' + i.taco));
    const m = sumMacros(reg.map((i) => macrosOf(tacoById.get('taco:' + i.taco), i.gramas)));
    const pending = reg.filter((i) => !logged(r, i).length);
    card.append(h('div', { class: 'item', style: 'display:block', 'data-plan-meal': r.nome },
      h('div', { class: 'l' }, h('b', {}, r.nome), r.horario ? h('span', { class: 'tag' }, r.horario) : null,
        reg.length ? h('div', { class: 'muted' }, `${n0(m.k)} kcal · P ${n1(m.p)} · C ${n1(m.c)} · G ${n1(m.f)}`) : null),
      r.itens.map((i, ix) => {
        const tf = i.taco && tacoById.get('taco:' + i.taco), ok = tf && i.gramas, done = ok && logged(r, i).length;
        const key = r.nome + '|' + ix, fixing = ui.tacoFix && ui.tacoFix.key === key;
        const q = fixing ? ui.tacoFix.q : '';
        const cands = fixing ? closestTaco(q) : [];
        return h('div', { style: 'padding:6px 0;border-top:1px solid var(--line)', 'data-plan-row': key },
          h('div', { class: 'item', style: 'padding:0;border:0' },
            h('div', { class: 'l' }, h('b', { 'data-qty': '1', style: 'color:var(--acc)' }, i.gramas ? `${n0(i.gramas)} g` : 'Quantidade no obs.'), ` ${i.alimento}`, i.obs ? h('div', { class: 'muted' }, i.obs) : null,
              tf ? h('div', { class: 'muted' }, `TACO: ${tf.name}${i.gramas ? ` · ${n0(tf.k * i.gramas / 100)} kcal` : ''}`) : h('div', { class: 'muted' }, 'sem dados da TACO: não entra na conta')),
            ok ? h('button', { class: done ? 'ghost' : '', 'data-plan-item': i.taco, onclick: () => {
              if (done) state.meals = state.meals.filter((x) => !logged(r, i).some((y) => y.id === x.id));
              else state.meals.push({ id: uid(), date, meal: r.nome, foodId: 'taco:' + i.taco, g: i.gramas });
              save(); render(); } }, done ? '✓ Feito' : 'Comi') : null),
          h('button', { class: 'ghost', 'data-taco-find': key, style: 'margin-top:6px', onclick: () => {
            ui.tacoFix = fixing ? null : { key, q: i.alimento }; render(); } }, fixing ? 'Fechar busca' : tf ? '🔎 Trocar na TACO' : '🔎 Procurar na TACO'),
          fixing ? h('div', { 'data-taco-box': '1' },
            h('input', { type: 'text', 'data-taco-q': '1', value: q, placeholder: 'Ex.: arroz, frango grelhado',
              oninput: (e) => { ui.tacoFix.q = e.target.value; const box = e.target.closest('[data-taco-box]'); const pos = e.target.selectionStart; render(); const n = document.querySelector('[data-taco-q]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } } }),
            cands.length ? h('p', { class: 'muted' }, 'Mais parecidos primeiro. Toque para usar no lugar:') : h('p', { class: 'muted' }, 'Nada parecido. Tente outra palavra (ex.: só "arroz").'),
            cands.map((x) => h('button', { class: 'opt', 'data-taco-pick': x.id, onclick: () => {
              i.taco = +x.id.slice(5); ui.tacoFix = null; save(); render(); toast('Alimento trocado'); } },
              h('span', {}, h('b', {}, x.name), h('div', { class: 'muted' }, i.gramas
                ? `${n0(x.k * i.gramas / 100)} kcal · P ${n1(x.p * i.gramas / 100)} · C ${n1(x.c * i.gramas / 100)} · G ${n1(x.f * i.gramas / 100)} em ${n0(i.gramas)} g`
                : `${n0(x.k)} kcal · P ${n1(x.p)} · C ${n1(x.c)} · G ${n1(x.f)} por 100 g`))))) : null);
      }),
      r.observacoes ? h('div', { class: 'muted' }, r.observacoes) : null,
      pending.length > 1 ? h('button', { class: 'ghost', 'data-plan-all': r.nome, onclick: () => {
        for (const i of pending) state.meals.push({ id: uid(), date, meal: r.nome, foodId: 'taco:' + i.taco, g: i.gramas });
        save(); render(); toast('Refeição registrada'); } }, 'Comi tudo desta refeição') : null));
  }
  card.append(h('button', { class: 'ghost', 'data-diet-off': '1', onclick: () => { state.dietProto = null; save(); render(); toast('Voltou ao cálculo do app'); } }, 'Voltar ao cálculo do app'));
  return card;
}
function bar(label, val, target, unit) {
  const pct = target > 0 ? Math.min(100, (val / target) * 100) : 0;
  return h('div', {},
    h('div', { class: 'bar-h' }, h('span', {}, label), h('span', { class: 'muted' }, `${n0(val)} / ${n0(target)} ${unit}`)),
    h('div', { class: val > target * 1.05 ? 'bar over' : 'bar' }, h('i', { style: `width:${pct}%` })));
}

function viewDieta(app) {
  const p = state.profile;
  const t0 = targets(p), t = effTargets(t0);
  if (!foodById(ui.food)) ui.food = FOODS[0].id;
  const day = state.meals.filter((m) => m.date === ui.dietDate && foodById(m.foodId));
  const tot = sumMacros(day.map((m) => macrosOf(foodById(m.foodId), m.g)));

  app.append(h('h1', {}, 'Dieta'));
  app.append(h('div', { class: 'card' },
    h('label', {}, 'Dia'), h('input', { type: 'date', value: ui.dietDate, onchange: (e) => { ui.dietDate = e.target.value || today(); render(); } }),
    h('div', { style: 'margin-top:12px' }),
    bar('Calorias', tot.k, t.kcal, 'kcal'), bar('Proteína', tot.p, t.protein, 'g'),
    bar('Carboidrato', tot.c, t.carbs, 'g'), bar('Gordura', tot.f, t.fat, 'g'),
    activeDiet() ? h('div', { class: 'hint', 'data-diet-src': '1' }, `Metas do protocolo "${activeDiet().nome}" (no lugar do cálculo do app).`) : null));
  const plan = dietPlanCard(); if (plan) app.append(plan);
  else { const cand = state.protocols.find((x) => x.dieta && x.dieta.refeicoes.length);
    if (cand) app.append(h('div', { class: 'card' }, h('div', { class: 'hint', style: 'margin-top:0' }, `O protocolo "${cand.nome}" tem dieta com as quantidades de cada refeição.`),
      h('button', { 'data-diet-on': cand.id, style: 'margin-top:8px', onclick: () => { state.dietProto = cand.id; save(); render(); } }, 'Ver e usar a dieta do protocolo'))); }

  const grams = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'g (pesado)', value: ui.grams, oninput: (e) => (ui.grams = e.target.value) });
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Adicionar alimento'),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Refeição'), h('select', { value: ui.meal, onchange: (e) => (ui.meal = e.target.value) },
        [...new Set([...(activeDiet() ? activeDiet().dieta.refeicoes.map((r) => r.nome) : []), 'Café da manhã', 'Almoço', 'Lanche', 'Pré-treino', 'Pós-treino', 'Jantar', 'Ceia'])].map((m) => h('option', { value: m }, m)))),
      h('div', {}, h('label', {}, 'Gramas'), grams)),
    foodPicker(grams),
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
      const f = foodById(m.foodId), mm = macrosOf(f, m.g);
      list.append(h('div', { class: 'item' },
        h('div', { class: 'l' }, `${f.name} — ${n0(m.g)} g`, h('div', { class: 'muted' }, `${n0(mm.k)} kcal · P ${n1(mm.p)} · C ${n1(mm.c)} · G ${n1(mm.f)}`)),
        h('button', { class: 'ghost danger', 'aria-label': 'Remover', onclick: () => { state.meals = state.meals.filter((x) => x.id !== m.id); save(); render(); } }, '✕')));
    }
  }
  app.append(list);

  if (activeDiet()) {
    app.append(h('details', { class: 'card', 'data-calc-hidden': '1' }, h('summary', {}, 'Dados pessoais e cálculo do app'),
      h('p', { class: 'muted' }, 'Você está usando o protocolo, então o cálculo do app não é usado nas metas. Estes dados só servem para água e % de gordura.'), profileCard(p, t0)));
  } else app.append(profileCard(p, t0));
  app.append(customFoodCard());
}

function foodPicker(gramsInput) {
  const box = h('div', {});
  const pick = (food) => {
    if (!foodById(food.id)) state.customFoods.push(food); // produtos da internet ficam salvos para reaproveitar
    ui.food = food.id; ui.q = ''; ui.off = null; save(); draw();
  };
  const row = (x, extra) => h('button', { class: 'opt', 'data-food-res': x.id, onclick: () => pick(x) },
    h('span', {}, h('b', {}, x.name), h('div', { class: 'muted' }, `${x.src || 'Meu'} · ${n0(x.k)} kcal · P ${n1(x.p)} · C ${n1(x.c)} · G ${n1(x.f)} por 100 g`)), extra || null);
  function draw() {
    const sel = foodById(ui.food), res = searchFoods(ui.q);
    box.replaceChildren(...[
      h('label', {}, 'Alimento (busque pelo nome ou digite um código de barras)'),
      h('input', { type: 'text', 'data-fsearch': '1', placeholder: 'Ex.: frango, tapioca, 7891000100103', value: ui.q,
        oninput: (e) => { ui.q = e.target.value; ui.off = null; draw(); const i = box.querySelector('[data-fsearch]'); i.focus(); i.setSelectionRange(ui.q.length, ui.q.length); } }),
      ui.q.trim() ? h('div', { 'data-results': '1' },
        res.length ? res.map((x) => row(x)) : h('p', { class: 'muted' }, 'Nada encontrado na TACO nem nos seus alimentos.'),
        h('button', { class: 'ghost', 'data-offsearch': '1', onclick: async () => {
          if (Date.now() - lastOff < 6000) return toast('Aguarde alguns segundos entre as buscas');
          lastOff = Date.now(); ui.off = { s: 'load' }; draw();
          try { ui.off = { s: 'ok', items: await offSearch(ui.q.trim()) }; }
          catch { ui.off = { s: 'err' }; }
          draw();
        } }, '🌐 Buscar na internet (Open Food Facts)'),
        ui.off && ui.off.s === 'load' ? h('p', { class: 'muted' }, 'Buscando…') : null,
        ui.off && ui.off.s === 'err' ? h('p', { class: 'muted' }, '⚠️ Não foi possível buscar agora (sem conexão ou serviço indisponível). Use a TACO ou cadastre o alimento manualmente.') : null,
        ui.off && ui.off.s === 'ok' ? (ui.off.items.length ? [h('p', { class: 'muted' }, 'Dados colaborativos de rótulos: confira com a embalagem. Toque para usar.'), ui.off.items.map((x) => row(x))] : h('p', { class: 'muted' }, 'Nenhum produto com calorias encontrado.')) : null) : null,
      sel ? h('div', { class: 'hint', 'data-selected': '1' }, h('b', {}, sel.name), h('div', {}, `${sel.src || 'Meu'} · ${n0(sel.k)} kcal por 100 g`), h('div', { 'data-preview': '1' }, previewText(sel))) : null].filter(Boolean));
  }
  const previewText = (sel) => { const g = num(ui.grams); if (!(g > 0)) return 'Informe as gramas para ver o total.'; const m = macrosOf(sel, g); return `${n0(g)} g = ${n0(m.k)} kcal · P ${n1(m.p)} · C ${n1(m.c)} · G ${n1(m.f)}`; };
  gramsInput.addEventListener('input', () => { const el = box.querySelector('[data-preview]'); const sel = foodById(ui.food); if (el && sel) el.textContent = previewText(sel); });
  draw();
  return box;
}

const sgn = (v) => (v > 0 ? '+' : v < 0 ? '−' : '');
const pctTxt = (v) => `${sgn(v)}${n1(Math.abs(v))}%`;

function profileCard(p, t) {
  const G = GOALS[t.goal];
  const field = (label, key) => h('div', {}, h('label', {}, label),
    h('input', { type: 'text', inputmode: 'decimal', value: String(p[key]).replace('.', ','), onchange: (e) => {
      const v = num(e.target.value); if (Number.isFinite(v) && v >= 0) { p[key] = v; save(); }
      render(); } }));
  const bfv = bfOf(p), lbm = leanMass(p.weight, bfv), mif = bmrMifflin(p), kat = bmrKatch(p);
  const baseLbl = G.protein.base === 'lbm' ? 'de massa magra' : 'de peso';
  const rangeBW = (kind) => G[kind].range.map((x) => presetAmount(p, kind, x, t.kcal) / p.weight);

  // caixa expansível: faixa de referência, opções prontas (mínimo / recomendado / máximo) e "Outro" livre
  const box = (kind, title, summary, optText, other) => {
    const spec = G[kind];
    const sel = p.sel[kind];
    const isOther = sel.k === 'other';
    const set = (s) => { p.sel[kind] = s; ui.openDiet = kind; save(); render(); };
    return h('details', { class: 'dbox', open: ui.openDiet === kind, 'data-box': kind,
      ontoggle: (e) => { if (e.target.open) ui.openDiet = kind; else if (ui.openDiet === kind) ui.openDiet = null; } },
      h('summary', {}, h('b', {}, title), ' · ', summary),
      h('p', { class: 'muted' }, spec.src),
      spec.opts.map((op) => h('button', { class: !isOther && sel.k === op.k ? 'opt on' : 'opt', 'data-opt': `${kind}:${op.k}`, onclick: () => set({ k: op.k }) },
        h('b', {}, op.label), h('span', { class: 'muted' }, optText(op)))),
      h('button', { class: isOther ? 'opt on' : 'opt', 'data-opt': `${kind}:other`, onclick: () => { if (!isOther) set({ k: 'other', v: other.def() }); } },
        h('b', {}, 'Outro'), h('span', { class: 'muted' }, 'valor livre')),
      isOther ? h('div', {},
        h('label', {}, other.label),
        h('input', { type: 'text', inputmode: 'decimal', 'data-other': kind, value: String(sel.v).replace('.', ','),
          onchange: (e) => { const v = num(e.target.value); if (Number.isFinite(v)) set({ k: 'other', v }); } }),
        other.warn(Number(sel.v)) ? h('p', { class: 'muted' }, '⚠️ ' + other.warn(Number(sel.v))) : null) : null);
  };

  const calBox = box('cal', 'Calorias', `${n0(t.kcal)} kcal (${pctTxt(t.adj)})`,
    (op) => `${pctTxt(op.v)} · ${n0(t.tdee * (1 + op.v / 100))} kcal`,
    { label: '% sobre o gasto total (negativo = déficit)', def: () => Math.round(t.adj * 10) / 10,
      warn: (v) => (v < G.cal.range[0] || v > G.cal.range[1] ? `fora da faixa de referência (${pctTxt(G.cal.range[0])} a ${pctTxt(G.cal.range[1])})` : '') });
  const protBox = box('protein', 'Proteína', `${n0(t.protein)} g (${n1(t.protein / p.weight)} g/kg de peso)`,
    (op) => { const g = presetAmount(p, 'protein', op.v, t.kcal); return G.protein.base === 'bw' ? `${n1(op.v)} g/kg · ${n0(g)} g` : `${n1(op.v)} g/kg ${baseLbl} · ${n0(g)} g (${n1(g / p.weight)} g/kg de peso)`; },
    { label: 'g por kg de peso corporal', def: () => Math.round((t.protein / p.weight) * 10) / 10,
      warn: (v) => { const r = rangeBW('protein'); return v < r[0] - 0.05 || v > r[1] + 0.05 ? `fora da faixa de referência (${n1(r[0])}–${n1(r[1])} g/kg de peso)` : ''; } });
  const fatBox = box('fat', 'Gordura', `${n0(t.fat)} g (${n0(((t.fat * 9) / t.kcal) * 100)}% das calorias)`,
    (op) => { const g = presetAmount(p, 'fat', op.v, t.kcal); return G.fat.unit === 'pct' ? `${n1(op.v)}% das calorias · ${n0(g)} g` : `${n1(op.v)} g/kg · ${n0(g)} g`; },
    { label: 'g por kg de peso corporal', def: () => Math.round((t.fat / p.weight) * 100) / 100,
      warn: (v) => { const r = rangeBW('fat'); return v < r[0] - 0.02 || v > r[1] + 0.02 ? `fora da faixa de referência (${n1(r[0])}–${n1(r[1])} g/kg de peso)` : ''; } });

  // ritmo estimado de variação de peso, comparado com a referência do objetivo
  let rate = 'Estimativa: peso estável.';
  if (Math.abs(t.weekly) >= 0.005) {
    rate = `Estimativa: ${t.weekly > 0 ? 'ganho' : 'perda'} de ~${n1(Math.abs(t.weekly))} kg por semana (${n1(Math.abs(t.weeklyPct))}% do peso).`;
    if (G.rateRange) {
      const dirOk = G.rateLabel === 'ganho' ? t.weekly >= 0 : t.weekly <= 0;
      const a = Math.abs(t.weeklyPct), ok = dirOk && a >= G.rateRange[0] - 0.05 && a <= G.rateRange[1] + 0.05;
      rate += ` ${ok ? '✓ Dentro' : '⚠️ Fora'} da referência de ${n1(G.rateRange[0])}–${n1(G.rateRange[1])}% do peso por semana.`;
    }
  }

  const pv = selValue(t.goal, 'protein', p.sel.protein), fv = selValue(t.goal, 'fat', p.sel.fat);
  const protOther = p.sel.protein.k === 'other', fatOther = p.sel.fat.k === 'other';
  return h('div', { class: 'card' }, h('h2', {}, 'Meta e cálculo'),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Sexo'), h('select', { value: p.sex, onchange: (e) => { p.sex = e.target.value; save(); render(); } }, h('option', { value: 'm' }, 'Masculino'), h('option', { value: 'f' }, 'Feminino'))),
      field('Idade', 'age'), field('Altura (cm)', 'height')),
    h('div', { class: 'row' }, field('Peso (kg)', 'weight'),
      p.bfManual
        ? h('div', {}, h('label', {}, '% gordura (informado)'),
            h('input', { type: 'text', inputmode: 'decimal', 'data-bf': '1', value: String(p.bf).replace('.', ','), onchange: (e) => { const v = num(e.target.value); if (v > 0 && v < 70) { p.bf = v; save(); } render(); } }))
        : h('div', {}, h('label', {}, '% gordura (estimada)'), h('div', { class: 'ro', 'data-bf-auto': '1' }, `≈ ${n1(bfv)}%`))),
    h('div', {}, p.bfManual
      ? h('button', { class: 'ghost', 'data-bf-toggle': '1', onclick: () => { p.bfManual = false; save(); render(); } }, 'Voltar à estimativa automática')
      : h('button', { class: 'ghost', 'data-bf-toggle': '1', onclick: () => { p.bfManual = true; p.bf = Math.round(bfv * 10) / 10; save(); render(); } }, 'Tenho um valor medido (informar)')),
    h('label', {}, 'Nível de atividade'),
    h('select', { value: String(p.activity), onchange: (e) => { p.activity = parseFloat(e.target.value); save(); render(); } },
      ACTIVITY.map(([v, l]) => h('option', { value: String(v) }, `${String(v).replace('.', ',')} — ${l}`))),
    h('label', {}, 'Fórmula da TMB'),
    h('select', { value: p.formula, onchange: (e) => { p.formula = e.target.value; save(); render(); } },
      h('option', { value: 'mifflin' }, 'Mifflin-St Jeor (não depende do % de gordura)'),
      h('option', { value: 'katch' }, 'Katch-McArdle (usa massa magra)')),

    h('label', {}, 'Objetivo'),
    h('div', { class: 'goals' }, Object.entries(GOALS).map(([k, gg]) =>
      h('button', { class: p.goal === k ? 'opt on' : 'opt', 'data-goal-opt': k, onclick: () => {
        if (p.goal !== k) { p.goal = k; p.sel = defaultSel(); ui.openDiet = null; save(); render(); }
      } }, h('b', {}, gg.label)))),
    h('p', { class: 'muted' }, `${G.desc} Abra cada item para ver a faixa de referência, escolher uma opção ou digitar outro valor.`),
    calBox, protBox, fatBox,
    h('div', { class: 'hint' }, `Meta: ${n0(t.kcal)} kcal · P ${n0(t.protein)} g · C ${n0(t.carbs)} g · G ${n0(t.fat)} g`, h('div', {}, rate)),

    h('details', { style: 'margin-top:10px' }, h('summary', {}, 'Ver cada cálculo'),
      h('ol', { class: 'calc' },
        h('li', {}, p.bfManual ? `% de gordura informado = ${n1(bfv)}%` : `% de gordura estimado (Deurenberg) = 1,20 × ${n1(p.weight / Math.pow(p.height / 100, 2))} (IMC) + 0,23 × ${n0(p.age)} − 10,8 × ${p.sex === 'm' ? 1 : 0} − 5,4 = ${n1(bfv)}%`),
        h('li', {}, `Massa magra = ${n1(p.weight)} × (1 − ${n1(bfv)}/100) = ${n1(lbm)} kg`),
        h('li', {}, `TMB Mifflin-St Jeor = 10×${n1(p.weight)} + 6,25×${n0(p.height)} − 5×${n0(p.age)} ${p.sex === 'm' ? '+ 5' : '− 161'} = ${n0(mif)} kcal`),
        h('li', {}, `TMB Katch-McArdle = 370 + 21,6 × ${n1(lbm)} = ${n0(kat)} kcal`),
        h('li', {}, `Usada: ${p.formula === 'katch' ? 'Katch-McArdle' : 'Mifflin-St Jeor'} → ${n0(t.bmr)} kcal`),
        h('li', {}, `Gasto total = ${n0(t.bmr)} × ${String(p.activity).replace('.', ',')} = ${n0(t.tdee)} kcal`),
        h('li', {}, `Calorias = ${n0(t.tdee)} × (1 ${t.adj >= 0 ? '+' : '−'} ${n1(Math.abs(t.adj))}%) = ${n0(t.kcal)} kcal`),
        h('li', {}, protOther || G.protein.base === 'bw'
          ? `Proteína = ${n1(protOther ? pv : pv)} g/kg de peso × ${n1(p.weight)} kg = ${n0(t.protein)} g (${n0(t.protein * 4)} kcal)`
          : `Proteína = ${n1(pv)} g/kg de massa magra × ${n1(lbm)} kg = ${n0(t.protein)} g (${n0(t.protein * 4)} kcal)`),
        h('li', {}, !fatOther && G.fat.unit === 'pct'
          ? `Gordura = ${n1(fv)}% × ${n0(t.kcal)} kcal ÷ 9 = ${n0(t.fat)} g (${n0(t.fat * 9)} kcal)`
          : `Gordura = ${n1(fv)} g/kg × ${n1(p.weight)} kg = ${n0(t.fat)} g (${n0(t.fat * 9)} kcal)`),
        h('li', {}, `Carboidrato = (${n0(t.kcal)} − ${n0(t.protein * 4)} − ${n0(t.fat * 9)}) ÷ 4 = ${n0(t.carbs)} g`),
        h('li', {}, `Variação estimada = (${n0(t.kcal)} − ${n0(t.tdee)}) × 7 ÷ 7.700 kcal/kg = ${n1(t.weekly)} kg/semana`)),
      h('p', { class: 'muted' }, 'Referências (resumos consultados em nov/2026): Morton et al., Br J Sports Med, 2018; Jäger et al., ISSN position stand, J Int Soc Sports Nutr, 2017; Helms, Aragon & Fitschen, J Int Soc Sports Nutr, 2014; Iraki et al., Sports, 2019; Barakat et al., Strength Cond J, 2020 (recomposição); Mifflin et al., Am J Clin Nutr, 1990; equação de Katch-McArdle; IOM, faixas de distribuição de macronutrientes. São referências gerais para adultos saudáveis que treinam força e não substituem a orientação de um nutricionista ou médico. A resposta é individual: acompanhe peso e desempenho nas próximas semanas e ajuste.')));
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

/* ---------- protocolo de coach ---------- */
const downloadJson = (obj, name) => {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove();
};
const downloadText = (text, name) => {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })), download: name });
  document.body.append(a); a.click(); a.remove();
};
function viewProtocolo(app) {
  app.append(h('button', { class: 'ghost', 'data-back-plan': '1', onclick: () => { ui.sub = 'plano'; render(); document.getElementById('app').scrollTop = 0; } }, '← Voltar ao meu plano'));
  app.append(h('h1', {}, 'Protocolo do coach'));
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Importar protocolo'),
    h('p', { class: 'muted' }, 'Recebeu um protocolo do seu coach em PDF? O Claude converte o PDF em um arquivo .json que este app entende. Depois é só escolher o arquivo abaixo: o app monta o protocolo com dieta, treino e suplementos.'),
    h('input', { type: 'file', accept: 'application/json,.json', 'data-proto-file': '1', onchange: async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const p = parseProtocol(JSON.parse(await file.text()));
        const dropped = checkTaco(p, (n) => tacoById.get('taco:' + n)?.name);
        p.id = uid(); p.importado = today();
        state.protocols.push(p); ui.protoOpen = p.id; save(); render();
        toast(dropped ? `Protocolo importado (${dropped} código(s) de alimento ignorado(s) por não combinar)` : 'Protocolo importado');
      } catch (err) { toast(err instanceof SyntaxError ? 'Arquivo inválido (não é JSON)' : err.message); }
    } }),
    h('h2', { style: 'margin-top:14px' }, 'Passo a passo'),
    h('ol', { class: 'calc' },
      h('li', {}, 'Baixe as instruções para o Claude e, se o protocolo tiver dieta, a lista de alimentos da TACO.'),
      h('li', {}, 'No Claude, anexe o PDF do coach + esses arquivos e peça: "Siga as instruções do arquivo anexo e gere o protocolo".'),
      h('li', {}, 'Baixe o arquivo .json que ele devolver e escolha-o acima.')),
    h('div', { class: 'row' },
      h('button', { 'data-dl-prompt': '1', onclick: () => downloadText(promptText(), 'instrucoes-claude-protocolo.md') }, '⬇️ Instruções para o Claude'),
      h('button', { 'data-dl-taco': '1', onclick: () => downloadText('número;nome;kcal por 100 g\n' + TACO_RAW.map((r) => `${r[0]};${r[1]};${r[2]}`).join('\n'), 'alimentos-taco.txt') }, '⬇️ Lista de alimentos (TACO)')),
    h('button', { class: 'ghost', style: 'margin-top:8px', onclick: () => downloadJson(TEMPLATE, 'modelo-protocolo.hermes.json') }, 'Baixar arquivo de exemplo')));
  if (!state.protocols.length) { app.append(h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Nenhum protocolo importado ainda.'))); return; }
  for (const p of state.protocols) app.append(protocolCard(p));
}

function protocolCard(p) {
  const open = ui.protoOpen === p.id;
  const t = targets(state.profile);
  const mealMacros = (r) => sumMacros(r.itens.filter((i) => i.taco && i.gramas && tacoById.get('taco:' + i.taco)).map((i) => macrosOf(tacoById.get('taco:' + i.taco), i.gramas)));
  const body = [];
  if (p.notas) body.push(h('p', { class: 'muted' }, p.notas));

  if (p.dieta) {
    const d = p.dieta;
    const alvo = [d.kcal && `${n0(d.kcal)} kcal`, d.proteina_g && `P ${n0(d.proteina_g)} g`, d.carbo_g && `C ${n0(d.carbo_g)} g`, d.gordura_g && `G ${n0(d.gordura_g)} g`].filter(Boolean).join(' · ');
    body.push(h('h2', { style: 'margin-top:14px' }, 'Dieta'));
    if (alvo) body.push(h('div', { class: 'hint' }, alvo));
    const on = state.dietProto === p.id;
    body.push(on
      ? h('div', {}, h('div', { class: 'hint' }, '✅ Este protocolo está valendo na aba Dieta (metas e refeições).'),
        h('button', { class: 'ghost', 'data-proto-diet-off': p.id, onclick: () => { state.dietProto = null; save(); render(); toast('Voltou ao cálculo do app'); } }, 'Voltar ao cálculo do app'))
      : h('button', { 'data-proto-diet': p.id, onclick: () => { state.dietProto = p.id; save(); render(); toast('Dieta do protocolo ativada na aba Dieta'); } }, 'Usar este protocolo na Dieta'));
    for (const r of d.refeicoes) {
      const m = mealMacros(r), reg = r.itens.filter((i) => i.taco && i.gramas && tacoById.get('taco:' + i.taco));
      body.push(h('div', { class: 'item', style: 'display:block' },
        h('div', { class: 'l' }, h('b', {}, r.nome), r.horario ? h('span', { class: 'tag', style: 'margin-left:8px' }, r.horario) : null),
        r.itens.map((i) => h('div', { class: 'muted' }, `• ${i.alimento}${i.gramas ? ` — ${n0(i.gramas)} g` : ''}${i.obs ? ` (${i.obs})` : ''}`)),
        r.observacoes ? h('div', { class: 'muted' }, r.observacoes) : null,
        reg.length ? h('div', { class: 'muted' }, `Total (itens da TACO): ${n0(m.k)} kcal · P ${n1(m.p)} · C ${n1(m.c)} · G ${n1(m.f)}`) : null,
        reg.length ? h('button', { class: 'ghost', 'data-proto-meal': r.nome, onclick: () => {
          for (const i of reg) state.meals.push({ id: uid(), date: today(), meal: r.nome, foodId: 'taco:' + i.taco, g: i.gramas });
          save(); toast('Refeição registrada hoje'); } }, 'Registrar hoje') : null));
    }
    if (d.observacoes) body.push(h('p', { class: 'muted' }, d.observacoes));
  }

  if (p.treino) {
    body.push(h('h2', { style: 'margin-top:14px' }, 'Treino'));
    for (const s of p.treino.sessoes) body.push(h('div', { class: 'item', style: 'display:block' }, h('b', {}, s.nome),
      s.exercicios.map((e) => {
        const reps = e.reps_min && e.reps_max ? `${e.reps_min}–${e.reps_max}` : e.reps_min || e.reps_max || '';
        const det = [e.series && reps ? `${e.series}×${reps}` : e.series ? `${e.series} séries` : reps ? `${reps} reps` : '', e.rir != null ? `RIR ${e.rir}` : '', e.descanso_s ? `descanso ${fmtClock(e.descanso_s)}` : '', e.tecnica ? TECHS[e.tecnica] : '', e.ss ? 'biset com o próximo' : '', e.obs].filter(Boolean).join(' · ');
        return h('div', { class: 'muted' }, `• ${e.nome}${det ? ` — ${det}` : ''}`);
      })));
    if (Object.keys(p.treino.semana).length) body.push(h('p', { class: 'muted' }, 'Semana: ' + Object.entries(p.treino.semana).map(([d, n]) => `${DAYS[d].slice(0, 3)} ${n}`).join(' · ')));
    if (p.treino.observacoes) body.push(h('p', { class: 'muted' }, p.treino.observacoes));
    body.push(h('button', { 'data-proto-plan': p.id, onclick: () => {
      if (!confirm('Substituir seu plano de treino por este protocolo? O histórico de treinos é mantido.')) return;
      const plan = toPlan(p, uid); state.plan = { ...state.plan, ...plan }; state.planSeen = true;
      ui.session = defaultSession(ui.date); save(); toast('Plano de treino atualizado');
    } }, 'Usar como meu plano de treino'));
  }

  if (p.suplementos.length) {
    body.push(h('h2', { style: 'margin-top:14px' }, 'Suplementos'));
    body.push(p.suplementos.map((s) => h('div', { class: 'muted' }, `• ${s.nome}${s.dose ? ` — ${s.dose}` : ''}${s.quando ? ` (${s.quando})` : ''}`)));
  }
  for (const o of p.outros) body.push(h('div', {}, h('h2', { style: 'margin-top:14px' }, o.titulo || 'Outros'), h('p', { class: 'muted' }, o.texto)));
  body.push(h('button', { class: 'ghost danger', style: 'margin-top:14px', onclick: () => {
    if (confirm(`Remover o protocolo "${p.nome}"?`)) { state.protocols = state.protocols.filter((x) => x.id !== p.id); if (state.dietProto === p.id) state.dietProto = null; save(); render(); }
  } }, 'Remover protocolo'));

  return h('div', { class: 'card', 'data-proto': p.id }, h('details', { open, ontoggle: (e) => { if (e.target.open) ui.protoOpen = p.id; else if (ui.protoOpen === p.id) ui.protoOpen = null; } },
    h('summary', {}, h('b', {}, p.nome), p.coach ? ` · ${p.coach}` : '', h('div', { class: 'muted' }, `importado em ${fmtDate(p.importado)}${p.data ? ` · data do protocolo: ${p.data}` : ''}`)), body));
}

/* ---------- água ---------- */
const fmtL = (ml) => `${(ml / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} L`;
const waterDay = (d) => state.water[d] || { log: [], pre: null, post: null };
const ensureDay = (d) => (state.water[d] = state.water[d] || { log: [], pre: null, post: null });
const shiftDate = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv-SE'); };
const SVGNS = 'http://www.w3.org/2000/svg';
const S = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  kids.flat(Infinity).forEach((c) => e.append(c.nodeType ? c : document.createTextNode(String(c))));
  return e;
};

// Meta base: topo da faixa (padrão), mínimo da faixa ou valor livre
function waterBase() {
  const t = targets(state.profile);
  const wp = waterPlan(t.tdee);
  const sel = state.settings.waterSel || { k: 'top' };
  const base = sel.k === 'low' ? wp.low : sel.k === 'other' && sel.v > 0 ? Math.round(sel.v * 1000) : wp.high;
  return { t, wp, sel, base };
}

function bottle(pct, onTap, label) {
  const H = 232, TOP = 52;
  const path = 'M48 20 L72 20 L72 38 C72 52 100 56 100 82 L100 220 Q100 232 88 232 L32 232 Q20 232 20 220 L20 82 C20 56 48 52 48 38 Z';
  const y = H - Math.min(1, pct) * (H - TOP);
  const fill = S('g', { class: 'wfill', style: `transform:translateY(${H}px)` },
    S('path', { class: 'wave', d: 'M-60 6 Q-45 -2 -30 6 T0 6 T30 6 T60 6 T90 6 T120 6 T150 6 T180 6 V260 H-60 Z', fill: 'var(--acc2)', opacity: '.92' }));
  const svg = S('svg', { viewBox: '0 0 120 240', class: 'bottle-svg', role: 'img', 'aria-label': label },
    S('defs', {}, S('clipPath', { id: 'bclip' }, S('path', { d: path }))),
    S('path', { d: path, fill: 'var(--card2)' }),
    S('g', { 'clip-path': 'url(#bclip)' }, fill),
    S('path', { d: path, fill: 'none', stroke: 'var(--muted)', 'stroke-width': 3, 'stroke-linejoin': 'round' }),
    S('rect', { x: 45, y: 3, width: 30, height: 16, rx: 4, fill: 'var(--muted)' }),
    S('text', { x: 60, y: 150, 'text-anchor': 'middle', 'font-size': 22, 'font-weight': 700, fill: '#fff', stroke: 'rgba(0,0,0,.4)', 'stroke-width': 3, 'paint-order': 'stroke' }, `${Math.round(pct * 100)}%`));
  requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.transform = `translateY(${y}px)`; }));
  return h('button', { class: 'bottle', 'aria-label': label, 'data-bottle': '1', onclick: onTap }, svg);
}

function weekChart(endDate, goalNow) {
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(endDate, i - 6));
  const rows = days.map((d) => { const r = waterDay(d); return { d, ml: r.log.reduce((a, e) => a + e.ml, 0), goal: r.goal || goalNow }; });
  const max = Math.max(...rows.map((r) => Math.max(r.ml, r.goal)), 1);
  const W = 320, Hh = 130, bw = 28, gap = (W - 7 * bw) / 8, base = 105;
  const sc = (ml) => (ml / max) * 90;
  const els = [];
  rows.forEach((r, i) => {
    const x = gap + i * (bw + gap), hgt = sc(r.ml);
    els.push(S('rect', { x, y: base - hgt, width: bw, height: Math.max(hgt, 1), rx: 5, fill: r.ml >= r.goal && r.ml > 0 ? 'var(--acc)' : 'var(--acc2)', opacity: r.ml ? 1 : 0.25 }));
    els.push(S('text', { x: x + bw / 2, y: 122, 'text-anchor': 'middle', 'font-size': 11, fill: r.d === endDate ? 'var(--text)' : 'var(--muted)' }, DAYS[weekday(r.d)].slice(0, 3)));
    if (r.ml) els.push(S('text', { x: x + bw / 2, y: base - hgt - 4, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--muted)' }, (r.ml / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })));
  });
  const gy = base - sc(goalNow);
  els.push(S('line', { x1: 0, x2: W, y1: gy, y2: gy, stroke: 'var(--warn)', 'stroke-width': 1, 'stroke-dasharray': '4 4' }));
  return S('svg', { viewBox: `0 0 ${W} ${Hh}`, class: 'chart', role: 'img', 'aria-label': 'Água nos últimos 7 dias' }, els);
}

function viewAgua(app) {
  const { t, wp, sel, base } = waterBase();
  const d = ui.waterDate;
  const day = waterDay(d);
  const sw = sweatRefill(day.pre, day.post);
  const goal = base + sw.ml;
  const total = day.log.reduce((a, e) => a + e.ml, 0);
  const pct = goal > 0 ? total / goal : 0;
  const cup = state.settings.cup;
  const add = (ml) => {
    if (!(ml > 0 && ml <= 5000)) return toast('Informe um volume entre 1 e 5000 mL');
    const dd = ensureDay(d);
    dd.log.push({ id: uid(), t: d === today() ? new Date().toTimeString().slice(0, 5) : '', ml: Math.round(ml) });
    dd.goal = goal; save(); render();
  };

  app.append(h('h1', {}, 'Água'));
  app.append(h('div', { class: 'card' }, h('div', { class: 'row' },
    h('button', { class: 'fixed', 'aria-label': 'Dia anterior', onclick: () => { ui.waterDate = shiftDate(d, -1); render(); } }, '‹'),
    h('input', { type: 'date', value: d, onchange: (e) => { ui.waterDate = e.target.value && e.target.value <= today() ? e.target.value : today(); render(); } }),
    h('button', { class: 'fixed', 'aria-label': 'Próximo dia', disabled: d >= today(), onclick: () => { ui.waterDate = shiftDate(d, 1); render(); } }, '›'))));

  app.append(h('div', { class: 'card water' },
    bottle(pct, () => add(cup), `Adicionar ${cup} mL`),
    h('div', { class: 'wstats' },
      h('div', { class: 'big', 'data-water-total': '1' }, fmtL(total)),
      h('div', { class: 'muted', 'data-water-goal': '1' }, `de ${fmtL(goal)} · ${Math.round(pct * 100)}%`),
      pct >= 1 ? h('div', { class: 'hint' }, '🎉 Meta do dia batida!') : h('div', { class: 'muted' }, `Faltam ${fmtL(goal - total)}`),
      h('div', { class: 'muted' }, `Toque na garrafa: +${cup} mL`))));

  const mlInp = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'mL (ex.: 350)', 'data-ml': '1' });
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Adicionar'),
    h('div', { class: 'chips' }, [150, 200, 250, 300, 500].map((ml) => h('button', { class: 'chip', 'data-add-ml': ml, onclick: () => add(ml) }, `+${ml} mL`))),
    h('div', { class: 'row', style: 'margin-top:10px' }, mlInp, h('button', { class: 'fixed', onclick: () => add(parseInt(mlInp.value, 10)) }, 'Adicionar')),
    h('div', { class: 'row', style: 'margin-top:6px' },
      h('div', {}, h('label', {}, 'Copo padrão (toque na garrafa)'),
        h('select', { value: String(cup), 'data-cup': '1', onchange: (e) => { state.settings.cup = parseInt(e.target.value, 10); save(); render(); } },
          [150, 200, 250, 300, 350, 500].map((v) => h('option', { value: String(v) }, `${v} mL`)))),
      h('button', { class: 'ghost fixed', style: 'align-self:flex-end', disabled: !day.log.length, onclick: () => { day.log.pop(); save(); render(); } }, '↩︎ Desfazer último'))));

  // meta: faixa calculada pelo gasto energético; padrão = topo da faixa
  const setSel = (s) => { state.settings.waterSel = s; save(); render(); };
  const otherSel = sel.k === 'other';
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Meta do dia'),
    h('p', { class: 'muted' }, `Faixa para você: ${fmtL(wp.low)} a ${fmtL(wp.high)} de líquidos por dia, calculada pelo seu gasto energético (${n0(t.tdee)} kcal, o mesmo da aba Dieta). Por padrão usamos o topo da faixa.`),
    h('button', { class: sel.k === 'top' ? 'opt on' : 'opt', 'data-wopt': 'top', onclick: () => setSel({ k: 'top' }) }, h('b', {}, 'Topo da faixa'), h('span', { class: 'muted' }, `${fmtL(wp.high)} · recomendado`)),
    h('button', { class: sel.k === 'low' ? 'opt on' : 'opt', 'data-wopt': 'low', onclick: () => setSel({ k: 'low' }) }, h('b', {}, 'Mínimo da faixa'), h('span', { class: 'muted' }, fmtL(wp.low))),
    h('button', { class: otherSel ? 'opt on' : 'opt', 'data-wopt': 'other', onclick: () => { if (!otherSel) setSel({ k: 'other', v: Math.round(base / 100) / 10 }); } }, h('b', {}, 'Outro'), h('span', { class: 'muted' }, 'valor livre')),
    otherSel ? h('div', {}, h('label', {}, 'Meta em litros'),
      h('input', { type: 'text', inputmode: 'decimal', 'data-wother': '1', value: String(sel.v).replace('.', ','), onchange: (e) => { const v = num(e.target.value); if (v > 0 && v <= 10) setSel({ k: 'other', v }); } })) : null,
    sw.ml ? h('p', { class: 'muted' }, `Hoje a meta inclui +${fmtL(sw.ml)} de reposição do treino (${fmtL(base)} + ${fmtL(sw.ml)}).`) : null,
    h('details', { style: 'margin-top:10px' }, h('summary', {}, 'Como calculamos'),
      h('ol', { class: 'calc' },
        h('li', {}, `Gasto total (o mesmo da aba Dieta) = ${n0(t.tdee)} kcal`),
        h('li', {}, `Água total (bebidas + alimentos) = ${n0(t.tdee)} × 1,0 a 1,4 mL/kcal = ${n0(wp.totalLow)} a ${n0(wp.totalHigh)} mL`),
        h('li', {}, `Parte que vem de líquidos (~81%) = ${n0(wp.low)} a ${n0(wp.high)} mL`),
        h('li', {}, `Meta = topo da faixa = ${n0(wp.high)} mL (arredondado para 50 mL)`)),
      h('p', { class: 'muted' }, 'Referências (resumos consultados em nov/2026): ~1 mL por kcal de gasto (NRC, citado em Sawka et al., Human water needs); ingestão adequada de água total de 3,7 L (homens) e 2,7 L (mulheres) de 19 a 30 anos, com cerca de 81% vindo de líquidos (IOM, 2005); EFSA, 2010: 2,5 L e 2,0 L; ACSM, 2007, para exercício. São valores gerais para adultos saudáveis em clima ameno: calor, doença, gestação e medicamentos mudam a necessidade. Urina amarelo-claro costuma indicar boa hidratação.'))));

  // treino: reposição por pesagem (ACSM)
  const w = state.profile.weight;
  const wInp = (key, ph) => h('input', { type: 'text', inputmode: 'decimal', placeholder: ph, 'data-w': key, value: day[key] ? String(day[key]).replace('.', ',') : '',
    onchange: (e) => { const v = num(e.target.value); const dd = ensureDay(d); dd[key] = v > 0 && v < 400 ? v : null; save(); render(); } });
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Treino de hoje'),
    h('p', { class: 'muted' }, `Antes do treino: cerca de ${n0(w * WATER.preMlPerKg[0])} a ${n0(w * WATER.preMlPerKg[1])} mL (5–7 mL/kg), em goles, pelo menos 4 h antes (topo: ${n0(w * WATER.preMlPerKg[1])} mL). Depois, pese-se de novo para saber quanto repor.`),
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Peso antes (kg)'), wInp('pre', 'ex.: 75,0')), h('div', {}, h('label', {}, 'Peso depois (kg)'), wInp('post', 'ex.: 74,2'))),
    sw.ml ? h('div', { class: 'hint', 'data-refill': '1' }, `Perda de ${n1(sw.loss)} kg (${n1(sw.pct)}% do peso) → repor ${fmtL(sw.ml)} (1,5 L por kg, topo da faixa de 1,25–1,5 L da ACSM). Já somado à meta de hoje.`) : null,
    sw.over ? h('p', { class: 'muted' }, '⚠️ Perda acima de 2% do peso: a ACSM recomenda evitar. Beba mais durante o treino e reponha com atenção.') : null));

  app.append(h('div', { class: 'card' }, h('h2', {}, 'Últimos 7 dias (litros)'), weekChart(d, goal),
    h('p', { class: 'muted' }, 'Linha tracejada = meta de hoje; barras verdes = dia em que a meta foi batida.')));

  app.append(h('div', { class: 'card' }, h('h2', {}, `Registros de ${fmtDate(d)}`),
    day.log.length ? [...day.log].reverse().map((e) => h('div', { class: 'item' },
      h('div', { class: 'l' }, `💧 ${e.ml} mL`, e.t ? h('span', { class: 'tag' }, e.t) : null),
      h('button', { class: 'ghost danger', 'aria-label': 'Remover registro', onclick: () => { day.log = day.log.filter((x) => x.id !== e.id); save(); render(); } }, '✕')))
      : h('p', { class: 'muted' }, 'Nenhum registro neste dia.')));
}

function viewCorpo(app) {
  const sorted = [...state.body].sort((a, b) => a.date.localeCompare(b.date));
  const p = state.profile;
  app.append(h('h1', {}, 'Corpo'));
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Peso em jejum'),
    h('div', { class: 'hint' }, '⚖️ O dado que o app quer aqui é o seu peso em jejum: ao acordar, depois de ir ao banheiro, antes de comer ou beber, sem roupa e sempre na mesma balança.'),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Data'), h('input', { type: 'date', value: ui.bodyDate, onchange: (e) => (ui.bodyDate = e.target.value || today()) })),
      h('div', {}, h('label', {}, 'Peso em jejum (kg)'), h('input', { type: 'text', inputmode: 'decimal', 'data-bw': '1', value: ui.bodyW, oninput: (e) => (ui.bodyW = e.target.value) }))),
    h('button', { class: 'primary', onclick: () => {
      const w = num(ui.bodyW);
      if (!(w > 20 && w < 400)) return toast('Informe o peso em jejum (kg)');
      state.body = state.body.filter((x) => x.date !== ui.bodyDate);
      state.body.push({ date: ui.bodyDate, weight: w });
      const latest = [...state.body].sort((a, b) => b.date.localeCompare(a.date))[0];
      if (latest.date === ui.bodyDate) state.profile.weight = w; // a meta da dieta e da água acompanha a medida mais recente
      ui.bodyW = ''; save(); render(); toast('Peso salvo');
    } }, 'Salvar')));

  const bfv = bfOf(p);
  app.append(h('div', { class: 'card' }, h('h2', {}, '% de gordura provável'),
    h('div', { class: 'big', 'data-bf-est': '1', style: 'font-size:34px;font-weight:700;color:var(--acc2)' }, `≈ ${n1(bfv)}%`),
    h('p', { class: 'muted' }, p.bfManual
      ? 'Você informou este valor na aba Dieta. Para voltar ao cálculo automático, use o botão lá.'
      : `Calculado automaticamente com seu peso mais recente (${n1(p.weight)} kg), altura, idade e sexo, sem precisar medir nada. Atualiza sozinho a cada novo peso.`),
    h('details', {}, h('summary', {}, 'Como é calculado e limites'),
      h('p', { class: 'muted' }, 'Fórmula de Deurenberg, Weststrate & Seidell (Br J Nutr, 1991) para adultos: % gordura = 1,20 × IMC + 0,23 × idade − 10,8 × (1 para homem, 0 para mulher) − 5,4. O erro típico do estudo é de cerca de ±4 pontos percentuais. Por usar só peso e altura, tende a superestimar a gordura de quem tem muita massa muscular e a subestimar a de quem tem pouca. Use como ponto de partida; o que vale mais é a tendência do peso em jejum ao longo das semanas.'))));

  const cw = chart(sorted.map((x) => ({ date: x.date, v: x.weight })), 'v', '#34d399');
  const cb = chart(sorted.map((x) => ({ date: x.date, v: p.bfManual ? NaN : estimateBf({ ...p, weight: x.weight }) })), 'v', '#60a5fa');
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Peso em jejum (kg)'), cw || h('p', { class: 'muted' }, 'Registre ao menos 2 pesos para ver o gráfico.')));
  if (cb) app.append(h('div', { class: 'card' }, h('h2', {}, '% de gordura estimada'), cb));
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Registros'),
    sorted.length ? [...sorted].reverse().map((x) => h('div', { class: 'item' },
      h('div', { class: 'l' }, `${fmtDate(x.date)} — ${n1(x.weight)} kg${x.bf ? ` · ${n1(x.bf)}% (medido)` : ''}`),
      h('button', { class: 'ghost danger', 'aria-label': 'Remover', onclick: () => { state.body = state.body.filter((y) => y.date !== x.date); save(); render(); } }, '✕')))
      : h('p', { class: 'muted' }, 'Nenhum peso registrado ainda.')));
}

/* ---------- dados ---------- */
function viewConfig(app) {
  app.append(h('h1', {}, 'Dados'));
  app.append(accountCard());
  const ver = h('span', { 'data-version': '1' }, '…');
  if (window.caches) caches.keys().then((ks) => { const k = ks.filter((x) => x.startsWith('hermes-fit-v')).sort().pop(); ver.textContent = k ? k.replace('hermes-fit-', '') : 'sem cache'; });
  app.append(h('p', { class: 'muted' }, 'Versão do app neste aparelho: ', ver));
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
      if (confirm(sb.getAuth() ? 'Apagar TODOS os dados? Como você está com conta, os dados da conta também serão apagados na sincronização.' : 'Apagar TODOS os dados deste aparelho?')) { state = structuredClone(DEFAULT); ui.session = defaultSession(ui.date); save(); render(); }
    } }, 'Apagar tudo')));
}

/* ---------- início ---------- */
render();
(async () => {
  // volta de um link do e-mail (confirmação ou redefinir senha)
  if (/access_token=/.test(location.hash)) {
    try {
      const r = await sb.fromHash(location.hash); history.replaceState(null, '', location.pathname + location.search);
      if (r && r.type === 'recovery') { ui.welcome = { step: 'newpw', overlay: true }; render(); }
      else if (r) { setMeta({ at: null, syncedMod: 0 }); toast('E-mail confirmado!'); await syncNow(); }
    } catch { history.replaceState(null, '', location.pathname + location.search); toast('Link inválido ou vencido'); }
  } else if (sb.getAuth()) syncNow();
})();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
addEventListener('online', () => syncNow());
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((r) => { r.update().catch(() => {}); }).catch(() => {});
  // quando uma versão nova assume, recarrega uma vez (se não estiver digitando) para o celular não ficar preso na antiga
  let had = !!navigator.serviceWorker.controller, reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; }
    const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (!reloaded && !typing) { reloaded = true; location.reload(); }
  });
}
