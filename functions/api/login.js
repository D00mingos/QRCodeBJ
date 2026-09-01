/* POST /api/login — recebe o formulário, confere as credenciais e entrega o cookie de sessão. */

import { credenciaisOk, nomeCadastrado, criarCookies, paginaLogin } from '../../shared/auth.js';

/** Destino seguro: só caminho interno, nunca um redirect para fora do site. */
const destinoSeguro = d =>
  (typeof d === 'string' && d.startsWith('/') && !d.startsWith('//')) ? d : '/';

/* ---------- freio de tentativas ----------
   Contador por IP guardado na memória do isolate. Segura ataque de origem única,
   que é o caso comum, mas NÃO é garantia: a Cloudflare pode servir o pedido em
   outro isolate ou em outro data center, e aí o contador começa do zero.
   A proteção de verdade contra força bruta é uma regra de Rate Limiting no painel
   da Cloudflare (Security → WAF → Rate limiting rules) — está no README. */
const TENTATIVAS = new Map();
const LIMITE = 8;              // erros tolerados dentro da janela
const JANELA_MS = 10 * 60000;  // janela de contagem
const CASTIGO_MS = 15 * 60000; // tempo bloqueado depois de estourar

function registro(ip) {
  const agora = Date.now();
  if (TENTATIVAS.size > 5000) TENTATIVAS.clear();          // teto de memória
  const r = TENTATIVAS.get(ip);
  if (!r || agora > r.expira) {
    const novo = { erros: 0, expira: agora + JANELA_MS, bloqueadoAte: 0 };
    TENTATIVAS.set(ip, novo);
    return novo;
  }
  return r;
}

export async function onRequestPost({ request, env }) {
  if (!env.USUARIOS || !env.SESSION_SECRET) {
    return Response.redirect(new URL('/', request.url), 303);
  }

  const ip = request.headers.get('cf-connecting-ip') || 'desconhecido';
  const reg = registro(ip);

  const paginaErro = (msg, destino, status = 401) => new Response(
    paginaLogin({ erro: msg, destino }),
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

  const form = await request.formData();
  const usuario = form.get('usuario');
  const senha = form.get('senha');
  const destino = destinoSeguro(form.get('destino'));

  if (Date.now() < reg.bloqueadoAte) {
    const min = Math.ceil((reg.bloqueadoAte - Date.now()) / 60000);
    return paginaErro(`Muitas tentativas. Tente de novo em ${min} min.`, destino, 429);
  }

  // atraso curto: encarece tentativa por força bruta sem atrapalhar quem sabe a senha
  await new Promise(r => setTimeout(r, 500));

  if (!credenciaisOk(usuario, senha, env.USUARIOS)) {
    reg.erros++;
    if (reg.erros >= LIMITE) reg.bloqueadoAte = Date.now() + CASTIGO_MS;
    return paginaErro('Usuário ou senha incorretos.', destino);
  }

  reg.erros = 0;
  reg.bloqueadoAte = 0;

  const headers = new Headers({ 'location': destino, 'cache-control': 'no-store' });
  for (const c of await criarCookies(nomeCadastrado(usuario, env.USUARIOS), env.SESSION_SECRET)) {
    headers.append('set-cookie', c);
  }
  return new Response(null, { status: 303, headers });
}

/* Abrir /api/login no navegador mostra o formulário em vez de erro. */
export const onRequestGet = () =>
  new Response(paginaLogin(), {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
