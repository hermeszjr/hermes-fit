// Divisão padrão: PPL + Torso + Limbs. Tudo isso é só ponto de partida:
// na tela de treino dá para escolher qualquer sessão e adicionar exercícios próprios.

export const SESSIONS = {
  Push: {
    label: 'Push (peito, ombro, tríceps)',
    exercises: ['Supino reto', 'Supino inclinado com halteres', 'Desenvolvimento com halteres', 'Elevação lateral', 'Crucifixo / peck deck', 'Tríceps corda'],
  },
  Pull: {
    label: 'Pull (costas, bíceps)',
    exercises: ['Puxada frontal', 'Remada curvada', 'Remada baixa', 'Pulldown com corda', 'Crucifixo inverso', 'Rosca direta'],
  },
  Legs: {
    label: 'Legs (pernas)',
    exercises: ['Agachamento', 'Leg press', 'Stiff', 'Cadeira extensora', 'Mesa flexora', 'Panturrilha em pé'],
  },
  Torso: {
    label: 'Torso (peito e costas)',
    exercises: ['Supino inclinado', 'Remada cavalinho', 'Puxada neutra', 'Crucifixo', 'Remada unilateral', 'Desenvolvimento'],
  },
  Limbs: {
    label: 'Limbs (braços e pernas)',
    exercises: ['Rosca direta', 'Rosca martelo', 'Rosca scott', 'Tríceps testa', 'Tríceps francês', 'Hack squat', 'Cadeira flexora', 'Panturrilha sentado'],
  },
};

// 0 = domingo ... 6 = sábado
export const WEEK_DEFAULT = { 0: null, 1: 'Push', 2: 'Pull', 3: 'Legs', 4: null, 5: 'Torso', 6: 'Limbs' };
export const REST_LABEL = { 0: 'Descanso total', 4: 'Descanso ativo' };
export const DAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export const LOWER_RE = /agacha|leg press|legs|stiff|extensora|flexora|panturrilha|hack/i;
