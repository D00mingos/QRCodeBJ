/* Porteiro de todo o site. Roda antes de qualquer página, arquivo ou rota /api.
   Sem sessão válida, nada é servido — nem o HTML, nem os dados do Notion.

   Se USUARIOS ou SESSION_SECRET não estiverem configurados, o login fica
   desligado e o site funciona aberto. Isso é proposital: dá para publicar
   primeiro e ligar o login depois, sem quebrar o deploy no meio do caminho. */

import { sessaoValida, paginaLogin } from '../shared/auth.js';

const LIVRE = ['/api/login', '/api/sair'];

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  const ligado = Boolean(env.USUARIOS && env.SESSION_SECRET);
  if (!ligado || LIVRE.includes(url.pathname)) return next();

  const usuario = await sessaoValida(request, env.SESSION_SECRET);
  if (usuario) {
    context.data.usuario = usuario;
    return next();
  }

  // pedido de dados sem sessão: responde JSON, não a tela de login
  if (url.pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ erro: 'sessão expirada' }), {
      status: 401, headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  return new Response(paginaLogin({ destino: url.pathname + url.search }), {
    status: 401,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
