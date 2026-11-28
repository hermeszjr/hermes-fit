// Protocolo de coach: arquivo .json (formato "hermes-protocolo") que o app importa e transforma em plano de treino, metas e refeições.
// Funções puras (sem DOM) para poderem ser testadas.
export const TECH_KEYS = ['drop', 'rp', 'cluster', 'myo', 'backoff'];
const DIAS = { dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6, sáb: 6 };

export const TEMPLATE = {
  formato: 'hermes-protocolo', versao: 1,
  nome: 'Protocolo do Coach (exemplo)', coach: 'Nome do coach', data: '2026-11-28', notas: 'Observações gerais do protocolo.',
  dieta: {
    kcal: 2400, proteina_g: 180, carbo_g: 250, gordura_g: 65, observacoes: 'Beber 3 L de água por dia.',
    refeicoes: [
      { nome: 'Café da manhã', horario: '07:00', itens: [
        { alimento: 'Ovo, de galinha, inteiro, cozido (10 min)', taco: 488, gramas: 150 },
        { alimento: 'Pão, trigo, francês', taco: 53, gramas: 50, obs: 'pode trocar por tapioca' } ] },
      { nome: 'Almoço', horario: '12:30', itens: [
        { alimento: 'Arroz, tipo 1, cozido', taco: 3, gramas: 200 },
        { alimento: 'Feijão, carioca, cozido', taco: 561, gramas: 120 },
        { alimento: 'Frango, peito, sem pele, grelhado', taco: 410, gramas: 150 } ] } ],
  },
  treino: {
    sessoes: [
      { nome: 'Push', exercicios: [
        { nome: 'Supino reto', series: 4, reps_min: 6, reps_max: 10, rir: 1, descanso_s: 120 },
        { nome: 'Tríceps corda', series: 3, reps_min: 10, reps_max: 15, rir: 0, tecnica: 'drop', superset_com_proximo: true },
        { nome: 'Rosca direta', series: 3, reps_min: 8, reps_max: 12, rir: 1 } ] },
      { nome: 'Pull', exercicios: [{ nome: 'Puxada frontal', series: 4, reps_min: 8, reps_max: 12, rir: 1 }] } ],
    semana: { seg: 'Push', ter: 'Pull' }, observacoes: 'Progredir carga quando bater o topo das repetições.',
  },
  suplementos: [{ nome: 'Creatina', dose: '5 g', quando: 'qualquer horário' }],
  outros: [{ titulo: 'Cardio', texto: '2x por semana, 30 min, zona 2.' }],
};

const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max));
const pos = (v) => { const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v; return Number.isFinite(n) && n > 0 ? n : null; };
const posInt = (v) => { const n = pos(v); return n ? Math.round(n) : null; };

// Valida e limpa o arquivo. Lança Error com mensagem em português se não for um protocolo.
export function parseProtocol(raw) {
  if (!raw || typeof raw !== 'object' || raw.formato !== 'hermes-protocolo') throw new Error('Este arquivo não é um protocolo do Hermes Fit.');
  if (raw.versao != null && raw.versao > 1) throw new Error('Protocolo de uma versão mais nova do app.');
  const out = { nome: str(raw.nome, 80) || 'Protocolo', coach: str(raw.coach, 80), data: str(raw.data, 20), notas: str(raw.notas, 2000), dieta: null, treino: null, suplementos: [], outros: [] };
  const d = raw.dieta;
  if (d && typeof d === 'object') {
    out.dieta = {
      kcal: pos(d.kcal), proteina_g: pos(d.proteina_g), carbo_g: pos(d.carbo_g), gordura_g: pos(d.gordura_g), observacoes: str(d.observacoes, 1000),
      refeicoes: (Array.isArray(d.refeicoes) ? d.refeicoes : []).slice(0, 20).map((r) => ({
        nome: str(r && r.nome, 60) || 'Refeição', horario: str(r && r.horario, 10), observacoes: str(r && r.observacoes, 500),
        itens: (Array.isArray(r && r.itens) ? r.itens : []).slice(0, 40).map((i) => ({ alimento: str(i && i.alimento, 120), taco: posInt(i && i.taco), gramas: pos(i && i.gramas), obs: str(i && i.obs, 200) })).filter((i) => i.alimento),
      })).filter((r) => r.itens.length || r.observacoes),
    };
  }
  const t = raw.treino;
  if (t && typeof t === 'object') {
    out.treino = {
      observacoes: str(t.observacoes, 1000), semana: {},
      sessoes: (Array.isArray(t.sessoes) ? t.sessoes : []).slice(0, 14).map((s) => ({
        nome: str(s && s.nome, 40) || 'Sessão',
        exercicios: (Array.isArray(s && s.exercicios) ? s.exercicios : []).slice(0, 30).map((e) => {
          const reps_min = posInt(e && e.reps_min), reps_max = posInt(e && e.reps_max);
          return { nome: str(e && e.nome, 80), series: posInt(e && e.series), reps_min, reps_max, rir: Number.isInteger(e && e.rir) && e.rir >= 0 && e.rir <= 4 ? e.rir : null,
            descanso_s: posInt(e && e.descanso_s), tecnica: TECH_KEYS.includes(e && e.tecnica) ? e.tecnica : '', obs: str(e && e.obs, 300), ss: !!(e && e.superset_com_proximo) };
        }).filter((e) => e.nome),
      })).filter((s) => s.exercicios.length),
    };
    const names = out.treino.sessoes.map((s) => s.nome);
    for (const [k, v] of Object.entries(t.semana && typeof t.semana === 'object' ? t.semana : {})) {
      const dia = DIAS[String(k).toLowerCase().slice(0, 3)];
      if (dia != null && names.includes(v)) out.treino.semana[dia] = v;
    }
    if (!out.treino.sessoes.length) out.treino = null;
  }
  out.suplementos = (Array.isArray(raw.suplementos) ? raw.suplementos : []).slice(0, 30).map((s) => ({ nome: str(s && s.nome, 80), dose: str(s && s.dose, 60), quando: str(s && s.quando, 120) })).filter((s) => s.nome);
  out.outros = (Array.isArray(raw.outros) ? raw.outros : []).slice(0, 20).map((o) => ({ titulo: str(o && o.titulo, 80), texto: str(o && o.texto, 1500) })).filter((o) => o.titulo || o.texto);
  if (!out.dieta && !out.treino && !out.suplementos.length && !out.outros.length && !out.notas) throw new Error('O protocolo está vazio.');
  return out;
}

// Plano de treino do app a partir do protocolo. mkId gera os ids das sessões.
export function toPlan(proto, mkId) {
  const sessions = proto.treino.sessoes.map((s) => {
    const exercises = [], linkNext = [], goals = {};
    s.exercicios.forEach((e) => {
      if (exercises.includes(e.nome)) return;
      exercises.push(e.nome);
      if (e.ss) linkNext.push(e.nome);
      const g = {};
      if (e.series) g.sets = e.series;
      if (e.reps_min) g.repMin = e.reps_min;
      if (e.reps_max) g.repMax = e.reps_max;
      if (g.repMin && g.repMax && g.repMin > g.repMax) [g.repMin, g.repMax] = [g.repMax, g.repMin];
      if (e.rir != null) g.rir = e.rir;
      if (e.descanso_s) g.rest = e.descanso_s;
      if (e.tecnica) g.tech = e.tecnica;
      if (Object.keys(g).length) goals[e.nome] = g;
    });
    // um vínculo só vale se o exercício seguinte existe
    const valid = linkNext.filter((n) => exercises.indexOf(n) < exercises.length - 1);
    return { id: mkId(), name: s.nome, exercises, linkNext: valid, goals };
  });
  const week = {};
  for (let d = 0; d < 7; d++) week[d] = null;
  for (const [d, nome] of Object.entries(proto.treino.semana)) week[d] = sessions.find((s) => s.name === nome)?.id || null;
  return { sessions, week };
}

// Escolhas de metas ("Outro") a partir do protocolo, dado o gasto total e o peso.
export function toSel(proto, tdee, weight) {
  const d = proto.dieta; const sel = {};
  if (!d) return sel;
  if (d.kcal) sel.cal = { k: 'other', v: Math.round((d.kcal / tdee - 1) * 10000) / 100 };
  if (d.proteina_g) sel.protein = { k: 'other', v: Math.round((d.proteina_g / weight) * 100) / 100 };
  if (d.gordura_g) sel.fat = { k: 'other', v: Math.round((d.gordura_g / weight) * 100) / 100 };
  return sel;
}

// Se o "taco" informado não combina com o nome do alimento, descarta o código (evita lançar o alimento errado).
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (s) => fold(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
export function checkTaco(proto, nameById) {
  let dropped = 0;
  for (const r of proto.dieta ? proto.dieta.refeicoes : []) for (const i of r.itens) {
    if (!i.taco) continue;
    const nm = nameById(i.taco);
    const a = new Set(words(i.alimento));
    if (!nm || !words(nm).some((w) => a.has(w))) { i.taco = null; dropped++; }
  }
  return dropped;
}

// Instruções para colar/anexar no Claude junto com o PDF do coach.
export function promptText() {
  return `# Instruções: converter o PDF do meu coach em protocolo para o app Hermes Fit

Você vai ler o PDF anexado (protocolo de dieta e/ou treino) e devolver UM arquivo JSON no formato "hermes-protocolo" (versão 1), que eu vou importar no aplicativo. Se o PDF for escaneado, use OCR e confira os números. Se eu anexei também o arquivo "alimentos-taco.txt", use-o para preencher o campo "taco".

## O que entregar
1. O arquivo \`protocolo.hermes.json\` para eu baixar (se você não puder gerar arquivos, um único bloco de código JSON, sem texto dentro dele).
2. Depois do arquivo, uma lista CURTA do que ficou de fora ou incerto (ex.: "dieta tem opção de dia de descanso, coloquei em outros"). Não faça perguntas antes de gerar: gere o melhor possível e liste as dúvidas no fim.

## Regras gerais
- Use SOMENTE o que está no PDF. Não invente alimentos, quantidades, exercícios, séries, doses nem metas. Campo sem informação: omita (não escreva null, "?" ou "N/A").
- Mantenha os nomes como o coach escreveu (pode corrigir erros de OCR e acentos).
- Números como número JSON (ponto decimal: 2.5), sem unidade dentro do valor.
- Texto livre que não cabe nos campos (explicações, avisos, ciclagem, cardio, hidratação) vai em "notas" ou em "outros", sem resumir demais.
- Não repita o mesmo conteúdo em dois lugares.

## Formato
Campos de topo: formato (sempre "hermes-protocolo"), versao (sempre 1), nome, coach, data (AAAA-MM-DD, se constar), notas.

"dieta" (omita se o PDF não tiver dieta):
- kcal, proteina_g, carbo_g, gordura_g: metas diárias, se o PDF as informar. Se der só em g/kg ou %, converta usando o peso/kcal do PDF; se não houver base para converter, deixe em "observacoes".
- observacoes: texto geral da dieta.
- refeicoes: lista em ordem do dia. Cada refeição: nome ("Café da manhã", "Almoço", "Lanche", "Pré-treino", "Pós-treino", "Jantar", "Ceia"), horario ("07:00", se houver), observacoes (opcional) e itens.
- itens: alimento (nome como no PDF), gramas (número; só se o PDF der em gramas ou der a conversão — medida caseira sem conversão vai em "obs", ex.: "2 conchas"), obs (substituições e detalhes de preparo) e taco (opcional, veja abaixo).
- Se o PDF traz várias opções por refeição (A/B/C), coloque a primeira em "itens" e as outras em "obs" do item ou em "observacoes" da refeição.
- Se há dieta diferente para dia de treino e dia de descanso, ponha a de dia de treino em "dieta" e a outra em "outros" (titulo "Dieta do dia de descanso"), listando refeições e quantidades em texto.

"taco" (opcional): número do alimento na Tabela TACO (arquivo alimentos-taco.txt, formato "número;nome;kcal por 100 g"). Use SOMENTE se houver correspondência clara (mesmo alimento e mesmo preparo: cru/cozido/grelhado). Na dúvida, omita. NUNCA chute o número: o app descarta códigos que não combinam com o nome, mas um número errado que combine por acaso lançaria o alimento errado.

"treino" (omita se o PDF não tiver treino):
- sessoes: cada uma com nome (ex.: "Treino A - Peito e tríceps", único em todo o arquivo) e exercicios na ordem do PDF.
- Cada exercício: nome, series (inteiro), reps_min e reps_max (de "8-12": 8 e 12; de "10": 10 e 10; de "até a falha": omita e escreva em obs), rir (inteiro de 0 a 4, só se informado; "falha" = 0), descanso_s (em segundos: "1min30" = 90, "2 min" = 120), tecnica, obs.
- tecnica só pode ser um destes valores: "drop" (drop set), "rp" (rest-pause), "cluster", "myo" (myo-reps), "backoff" (back-off set). Outras técnicas, tempo de execução, pausa no fim do movimento (dead stop), cadência ou dicas ficam em "obs".
- Biset/tri-set/série combinada: no exercício que é executado em seguida com o PRÓXIMO da lista, use "superset_com_proximo": true. Tri-set: marque os dois primeiros. O último exercício do grupo não é marcado, e nunca marque o último exercício da sessão.
- semana: dias em que cada sessão acontece, com as chaves seg, ter, qua, qui, sex, sab, dom e o nome EXATO da sessão (ex.: {"seg": "Treino A", "ter": "Treino B"}). Dia sem treino: omita a chave. Se o PDF não fixa dias, omita "semana".
- observacoes: progressão de carga, deload, aquecimento e orientações gerais do treino.

"suplementos": lista de nome, dose (texto, ex.: "5 g", "2 cápsulas") e quando (texto, ex.: "pós-treino").

"outros": lista de {titulo, texto} para qualquer coisa que não coube: cardio, hidratação, sono, ciclagem de carboidrato, exames, regras de ajuste, contatos.

## Conferência antes de entregar
- O JSON é válido (aspas duplas, sem vírgula sobrando, sem comentários).
- Quando o PDF dá kcal e macros e também as quantidades, confira se os itens aproximam as metas; se houver diferença grande, aponte na lista final (sem alterar os números do coach).
- Nomes de sessões em "semana" existem em "sessoes".
- Nada foi inventado: tudo vem do PDF.

## Exemplo do formato (valores de exemplo, não use como conteúdo)
\`\`\`json
${JSON.stringify(TEMPLATE, null, 2)}
\`\`\`
`;
}
