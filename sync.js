// Contas e sincronização (Supabase, via REST — sem biblioteca, funciona offline sem erro).
// A chave abaixo é a chave PÚBLICA (publishable): ela pode ficar no app. Quem protege os dados é a regra "por linha" do banco.
export const SB_URL = 'https://bckwhbmfggfyywmswtkb.supabase.co';
export const SB_KEY = 'sb_publishable_Q_6594rfhXfXFpFdNCnaRw_5R48y09_';
const AUTH_KEY = 'hermes-fit-auth';

export const getAuth = () => { try { return JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch { return null; } };
export const setAuth = (a) => { if (a) localStorage.setItem(AUTH_KEY, JSON.stringify(a)); else localStorage.removeItem(AUTH_KEY); };

export class SbError extends Error { constructor(msg, status, code) { super(msg); this.status = status; this.code = code; } }

// traduz as mensagens do servidor
export function friendly(e) {
  const m = String((e && e.message) || e || '').toLowerCase();
  if (e && e.offline) return 'Sem conexão com a internet. Tente de novo quando estiver online.';
  if (m.includes('invalid login')) return 'E-mail ou senha incorretos.';
  if (m.includes('already registered') || m.includes('already been registered')) return 'Este e-mail já tem conta. Use "Entrar".';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail pelo link que enviamos e depois entre.';
  if (m.includes('password should be') || m.includes('weak')) return 'Senha fraca. Use pelo menos 8 caracteres.';
  if (m.includes('valid email') || m.includes('invalid format') || m.includes('unable to validate email')) return 'E-mail inválido.';
  if (m.includes('rate limit') || m.includes('too many') || (e && e.status === 429)) return 'Muitas tentativas em pouco tempo. Espere alguns minutos e tente de novo.';
  if (m.includes('same password') || m.includes('different from the old')) return 'Escolha uma senha diferente da anterior.';
  return 'Não deu certo agora. Tente de novo em instantes.' + (e && e.status ? ` (detalhe: ${e.status} ${String(e.message).slice(0, 140)})` : '');
}

async function call(path, { method = 'GET', body, token, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(SB_URL + path, { method, headers: { apikey: SB_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { const e = new SbError('offline', 0); e.offline = true; throw e; }
  const txt = await res.text(); let data = null; try { data = txt ? JSON.parse(txt) : null; } catch { /* sem corpo JSON */ }
  if (!res.ok) throw new SbError((data && (data.msg || data.message || data.error_description || data.error)) || 'erro ' + res.status, res.status, data && (data.error_code || data.code));
  return data;
}

const toAuth = (s) => ({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), user: { id: s.user.id, email: s.user.email } });
const here = () => location.origin + location.pathname;

export async function signUp(email, password) {
  const d = await call('/auth/v1/signup?redirect_to=' + encodeURIComponent(here()), { method: 'POST', body: { email, password } });
  if (d && d.access_token) { const a = toAuth(d); setAuth(a); return { session: a }; }
  return { needsConfirm: true };
}
export async function signIn(email, password) {
  const d = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  const a = toAuth(d); setAuth(a); return a;
}
export const recover = (email) => call('/auth/v1/recover?redirect_to=' + encodeURIComponent(here()), { method: 'POST', body: { email } });
export function signOut() {
  const a = getAuth(); setAuth(null);
  if (a) call('/auth/v1/logout?scope=local', { method: 'POST', token: a.access_token }).catch(() => {});
}
// entra com os tokens que chegam no endereço (link de confirmação ou de redefinir senha)
export async function fromHash(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const at = p.get('access_token'), rt = p.get('refresh_token');
  if (!at || !rt) return null;
  const u = await call('/auth/v1/user', { token: at });
  const a = { access_token: at, refresh_token: rt, expires_at: Math.floor(Date.now() / 1000) + Number(p.get('expires_in') || 3600), user: { id: u.id, email: u.email } };
  setAuth(a); return { auth: a, type: p.get('type') || '' };
}
export async function setPassword(password) {
  const a = await session(); await call('/auth/v1/user', { method: 'PUT', token: a.access_token, body: { password } });
}

// devolve a sessão com token válido (renova se perto de vencer); null se não houver conta
export async function session() {
  let a = getAuth(); if (!a) return null;
  if (a.expires_at - 60 > Math.floor(Date.now() / 1000)) return a;
  try {
    const d = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: a.refresh_token } });
    a = toAuth(d); setAuth(a); return a;
  } catch (e) {
    if (e.offline) return a;                       // sem internet: tenta com o que tem
    if (e.status === 400 || e.status === 401) { setAuth(null); return null; } // sessão revogada
    throw e;
  }
}

// dados da conta: { data, updated_at } ou null se ainda não existir
export async function pull() {
  const a = await session(); if (!a) return null;
  const rows = await call(`/rest/v1/user_data?select=data,updated_at&user_id=eq.${a.user.id}`, { token: a.access_token });
  return rows && rows[0] ? rows[0] : null;
}
export async function push(data) {
  const a = await session(); if (!a) return null;
  const rows = await call('/rest/v1/user_data?on_conflict=user_id', { method: 'POST', token: a.access_token,
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: { user_id: a.user.id, data, updated_at: new Date().toISOString() } });
  return rows && rows[0] ? rows[0].updated_at : new Date().toISOString();
}
