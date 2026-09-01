/* Consulta a base do Notion e achata as propriedades em linhas simples.
   Usado pelo build (build/fetch-notion.mjs) e pela rota /api/fila,
   para que os dois caminhos produzam exatamente o mesmo formato.

   Schema de referência: setembro/2026. Se uma propriedade for renomeada no Notion,
   o campo correspondente vira null aqui — por isso o site avisa quando um campo
   esperado sumiu em todos os cards, em vez de mostrar zero em silêncio. */

export const NOTION_VERSION = '2025-09-03';

const txt = p => (p?.rich_text || []).map(t => t.plain_text).join('').trim() || null;
const titulo = p => (p?.title || []).map(t => t.plain_text).join('').trim() || null;
const sel = p => p?.select?.name ?? p?.status?.name ?? null;
const dia = p => (p?.date?.start || '').slice(0, 10) || null;
const gente = p => (p?.people || []).map(u => u.name).filter(Boolean);
const marca = p => p?.checkbox === true;

/** Número do atendimento no fim do título ("Fulano - 21054" → "21054"). */
function atendimento(nome, pageId) {
  const m = (nome || '').match(/(\d{3,})\s*$/);
  return m ? m[1] : (pageId || '').replace(/-/g, '').slice(0, 8);
}

export function normalizar(page) {
  const p = page.properties || {};
  const nome = titulo(p['Equipamento']);
  const criado = (page.created_time || '').slice(0, 10) || null;
  return {
    id: atendimento(nome, page.id),
    url: page.url || null,
    equipamento: nome || '(sem título)',
    tag: sel(p['Tag do Equipamento']),
    status: sel(p['Status']),
    prioridade: sel(p['Prioridade']),
    unidade: sel(p['Unidade']),
    fase: sel(p['Fase do Orçamento']),
    garantia: marca(p['Garantia']),
    aguardandoPeca: marca(p['Aguardando Peça']),
    pecaNaFilial: marca(p['Peça em estoque na filial']),
    horas: p['Horas Técnicas']?.number ?? null,
    requisicao: txt(p['Requisição']),
    wms: txt(p['WMS']),
    tecnico: gente(p['Técnico']),
    laudo: txt(p['Laudo Técnico']),
    defeito: txt(p['Defeito Relatado']),
    drive: p['Link da Pasta (Drive)']?.url ?? null,
    criado,
    entrada: dia(p['Data de Entrada']),
    etapas: {
      'Diagnóstico':        dia(p['Dt. Diagnóstico']),
      'Orçamento':          dia(p['Dt. Orçamento']),
      'Envio do orçamento': dia(p['Dt. Envio do Orçamento']),
      'Resposta do cliente':dia(p['Dt. Resposta do Cliente']),
      'Início espera peça': dia(p['Dt. Início Espera Peça']),
      'Chegada da peça':    dia(p['Dt. Chegada da Peça']),
      'Manutenção':         dia(p['Dt. Manutenção']),
      'Finalizado':         dia(p['Dt. Finalizado']),
      'Ag. coleta':         dia(p['Dt. Ag. Coleta']),
      'Coletado':           dia(p['Dt. Coletado']),
      'Pago':               dia(p['Dt. Pago']),
    },
  };
}

/** Percorre todas as páginas da data source e devolve as linhas normalizadas. */
export async function buscarLinhas({ token, dataSourceId, fetchImpl = fetch }) {
  const tk = (token || '').trim();
  const ds = (dataSourceId || '').trim();
  if (!tk) throw new Error('NOTION_TOKEN ausente.');
  if (!ds) throw new Error('NOTION_DATA_SOURCE_ID ausente.');

  const linhas = [];
  let cursor;
  do {
    const res = await fetchImpl(`https://api.notion.com/v1/data_sources/${ds}/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${tk}`,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
    });
    if (!res.ok) {
      const corpo = await res.text().catch(() => '');
      const dica = res.status === 404
        ? ' Verifique se a integração está conectada à base (··· → Connections) e se foi criada no workspace certo.'
        : res.status === 401 ? ' O token está incorreto ou incompleto.' : '';
      throw new Error(`Notion respondeu ${res.status}.${dica} ${corpo.slice(0, 240)}`);
    }
    const json = await res.json();
    for (const page of json.results || []) {
      if (page.object === 'page') linhas.push(normalizar(page));
    }
    cursor = json.has_more ? json.next_cursor : null;
  } while (cursor);

  return linhas;
}
