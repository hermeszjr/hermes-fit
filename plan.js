// Modelo inicial de treino (PPL + Torso + Limbs). É só um ponto de partida:
// cada pessoa pode editar sessões, exercícios e a semana, ou começar do zero.
// Os ids (Push, Pull...) são mantidos para compatibilidade com registros antigos.

const TEMPLATE = [
  ['Push', 'Push', ['Supino reto', 'Supino inclinado com halteres', 'Desenvolvimento com halteres', 'Elevação lateral', 'Crucifixo / peck deck', 'Tríceps corda']],
  ['Pull', 'Pull', ['Puxada frontal', 'Remada curvada', 'Remada baixa', 'Pulldown com corda', 'Crucifixo inverso', 'Rosca direta']],
  ['Legs', 'Legs', ['Agachamento', 'Leg press', 'Stiff', 'Cadeira extensora', 'Mesa flexora', 'Panturrilha em pé']],
  ['Torso', 'Torso', ['Supino inclinado', 'Remada cavalinho', 'Puxada neutra', 'Crucifixo', 'Remada unilateral', 'Desenvolvimento']],
  ['Limbs', 'Limbs', ['Rosca direta', 'Rosca martelo', 'Rosca scott', 'Tríceps testa', 'Tríceps francês', 'Hack squat', 'Cadeira flexora', 'Panturrilha sentado']],
];

// semana: 0 = domingo ... 6 = sábado; null = descanso
export const DEFAULT_PLAN = {
  sessions: TEMPLATE.map(([id, name, exercises]) => ({ id, name, exercises: [...exercises], linkNext: [], goals: {} })),
  week: { 0: null, 1: 'Push', 2: 'Pull', 3: 'Legs', 4: null, 5: 'Torso', 6: 'Limbs' },
};

export const DAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const LOWER_RE = /agacha|leg press|legs|perna|stiff|extensora|flexora|panturrilha|hack/i;
