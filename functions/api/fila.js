/* Cloudflare Pages Function — GET /api/fila
   Guarda o token do Notion no servidor e devolve as linhas frescas em JSON.
   É o que faz o botão "Atualizar" funcionar sem expor credencial no navegador.

   Variáveis de ambiente (Pages → Settings → Environment variables, marcadas como Secret):
     NOTION_TOKEN            — segredo da integração interna do Notion
     NOTION_DATA_SOURCE_ID   — id da data source de "Equipamentos em Atendimento - SP"
*/

import { buscarLinhas } from '../../shared/notion.js';

export async function onRequestGet({ env }) {
  const cabecalhos = {
    'content-type': 'application/json; charset=utf-8',
    // resposta curta em cache na borda: cliques repetidos no botão não viram rajada no Notion
    'cache-control': 'public, max-age=0, s-maxage=30',
  };

  try {
    const rows = await buscarLinhas({
      token: env.NOTION_TOKEN,
      dataSourceId: env.NOTION_DATA_SOURCE_ID,
    });
    return new Response(
      JSON.stringify({ rows, consultadoEm: new Date().toISOString() }),
      { headers: cabecalhos },
    );
  } catch (erro) {
    return new Response(
      JSON.stringify({ erro: String(erro.message || erro) }),
      { status: 502, headers: cabecalhos },
    );
  }
}
