/* /api/sair — apaga o cookie de sessão e volta para a tela de login. */

import { cookiesVazios, paginaLogin } from '../../shared/auth.js';

function sair() {
  const headers = new Headers({
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  });
  for (const c of cookiesVazios()) headers.append('set-cookie', c);
  return new Response(paginaLogin(), { status: 200, headers });
}

export const onRequestGet = sair;
export const onRequestPost = sair;
