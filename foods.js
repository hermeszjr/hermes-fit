// Alimentos por 100 g (k = kcal, p = proteína g, c = carboidrato g, f = gordura g).
// Valores APROXIMADOS, tirados de memória a partir da Tabela TACO (alimentos preparados/cozidos).
// Confira com a TACO/rótulo antes de depender deles; dá para adicionar alimentos próprios na tela de Dieta.
export const FOODS = [
  { id: 'arroz', name: 'Arroz branco cozido', k: 128, p: 2.5, c: 28.1, f: 0.2 },
  { id: 'feijao', name: 'Feijão carioca cozido', k: 76, p: 4.8, c: 13.6, f: 0.5 },
  { id: 'frango', name: 'Peito de frango grelhado', k: 159, p: 32, c: 0, f: 2.5 },
  { id: 'patinho', name: 'Patinho bovino grelhado', k: 219, p: 35.9, c: 0, f: 7.3 },
  { id: 'tilapia', name: 'Tilápia grelhada', k: 128, p: 26, c: 0, f: 2.7 },
  { id: 'ovo', name: 'Ovo de galinha cozido', k: 146, p: 13.3, c: 0.6, f: 9.5 },
  { id: 'batatadoce', name: 'Batata-doce cozida', k: 77, p: 0.6, c: 18.4, f: 0.1 },
  { id: 'macarrao', name: 'Macarrão cozido', k: 102, p: 3.4, c: 19.9, f: 0.5 },
  { id: 'pao', name: 'Pão francês', k: 300, p: 8, c: 58.6, f: 3.1 },
  { id: 'aveia', name: 'Aveia em flocos', k: 394, p: 13.9, c: 66.6, f: 8.5 },
  { id: 'leite', name: 'Leite integral', k: 61, p: 3.2, c: 4.7, f: 3.3 },
  { id: 'banana', name: 'Banana prata', k: 98, p: 1.3, c: 26, f: 0.1 },
  { id: 'azeite', name: 'Azeite de oliva', k: 884, p: 0, c: 0, f: 100 },
  { id: 'whey', name: 'Whey protein (genérico — ajuste pelo rótulo)', k: 400, p: 80, c: 8, f: 6 },
];
