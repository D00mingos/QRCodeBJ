/* Bancada SP — cálculo e render no navegador.
   As linhas cruas chegam de /api/fila (Notion ao vivo) e, se isso falhar,
   valem as embutidas no HTML pelo build. Todo número desta página é calculado aqui. */

/* ---------- configuração ---------- */
const SLA_UTEIS = 10;        // Previsão de Entrega = Data de Entrada + 10 dias úteis
const ATENCAO_UTEIS = 2;     // a partir de quantos dias úteis restantes vira "atenção"
const INTERVALO_MIN = 10;    // de quantos em quantos minutos o site rebusca o Notion

const EM_TRABALHO = ['Entrada', 'Diagnóstico', 'Orçamento', 'Manutenção', 'Revisão'];
const PRONTO      = ['Finalizado', 'Aguardando Coleta', 'Pago'];
const FORA        = ['Coletado'];

const RE_TESTE = /\bteste?s?\b|^zz\s/i;   // cards de teste que não entram nas contas

const FAIXAS = [
  { id: '0-30',   rot: 'Até 30 dias',      max: 30,       cls: 'f1', chip: 'c1' },
  { id: '31-90',  rot: '31 a 90 dias',     max: 90,       cls: 'f2', chip: 'c2' },
  { id: '91-180', rot: '91 a 180 dias',    max: 180,      cls: 'f3', chip: 'c3' },
  { id: '180+',   rot: 'Mais de 180 dias', max: Infinity, cls: 'f4', chip: 'c4' },
];
const VAZIOS = ['', '-', 'n/a', 'na', '?', 'aguardando', 'sem', 'nao informado'];

/* ---------- utilidades ---------- */
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const vazio = v => v == null || VAZIOS.includes(norm(String(v)).trim());
const pct = (n, t) => t ? Math.round(n * 100 / t) : 0;
const plural = (n, um, muitos) => `${n} ${n === 1 ? um : muitos}`;

function mediana(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}
const diaBR = iso => {
  if (!iso) return '—';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a.slice(2)}`;
};
const paraData = iso => iso ? new Date(iso.slice(0, 10) + 'T12:00:00') : null;
const paraIso = d => d.toISOString().slice(0, 10);

/** Soma dias úteis a uma data (pula sábado e domingo; não considera feriados). */
function somarUteis(d, n) {
  const r = new Date(d);
  while (n > 0) { r.setDate(r.getDate() + 1); if (r.getDay() % 6) n--; }
  return r;
}
/** Dias úteis de `a` até `b`. Positivo se b é depois de a. */
function uteisEntre(a, b) {
  const passo = b >= a ? 1 : -1;
  let d = new Date(a), s = 0;
  while (paraIso(d) !== paraIso(b)) { d.setDate(d.getDate() + passo); if (d.getDay() % 6) s += passo; }
  return s;
}

/* ---------- prazo ---------- */
function prazoDe(entradaIso, hoje) {
  if (!entradaIso) return { faixa: 'sem-data', previsao: null, restam: null };
  const previsao = somarUteis(paraData(entradaIso), SLA_UTEIS);
  const restam = uteisEntre(hoje, previsao);
  const faixa = restam < 0 ? 'estourado' : restam <= ATENCAO_UTEIS ? 'atencao' : 'no-prazo';
  return { faixa, previsao: paraIso(previsao), restam };
}
const PRAZO_ROT = {
  'estourado': 'Prazo estourado', 'atencao': 'Atenção', 'no-prazo': 'No prazo', 'sem-data': 'Sem data',
};

/* ---------- classificação do defeito ---------- */
function classificar(row, regras) {
  if (regras.fixados[row.id]) return { nat: regras.fixados[row.id], fonte: 'fixado' };
  const t = norm(row.defeito);
  if (!t) return { nat: 'Sem defeito relatado', fonte: 'vazio' };
  let melhor = null, ptos = 0;
  for (const cat of regras.desempate) {
    const n = regras.categorias[cat].reduce(
      (acc, k) => acc + (new RegExp('\\b' + escRe(norm(k))).test(t) ? 1 : 0), 0);
    if (n > ptos) { ptos = n; melhor = cat; }
  }
  return { nat: melhor || 'Não classificado', fonte: ptos ? 'auto' : 'sem-regra' };
}

/* ---------- enriquecimento ---------- */
function enriquecer(rows, regras, hoje) {
  return rows.map(r => {
    const entrada = r.entrada || r.criado || null;   // criado só como último recurso
    const dias = entrada ? Math.round((hoje - paraData(entrada)) / 864e5) : null;
    const grupo = FORA.includes(r.status) ? 'fora'
      : PRONTO.includes(r.status) ? 'pronto'
      : EM_TRABALHO.includes(r.status) ? 'trabalho' : 'outro';
    const { nat, fonte } = classificar(r, regras);
    // prazo só faz sentido para o que ainda está em trabalho
    const prazo = grupo === 'trabalho' ? prazoDe(entrada, hoje) : { faixa: null, previsao: null, restam: null };
    const etapas = r.etapas || {};
    return {
      ...r, entrada, dias, grupo, nat, natFonte: fonte, prazo, etapas,
      semDataReal: !r.entrada,
      teste: RE_TESTE.test(r.equipamento),
      faixa: dias == null ? null : FAIXAS.find(f => dias <= f.max),
      semDrive: vazio(r.drive), semReq: vazio(r.requisicao), semWms: vazio(r.wms),
      semTag: vazio(r.tag), semHoras: r.horas == null, semTecnico: !(r.tecnico || []).length,
      semLaudo: vazio(r.laudo),
    };
  });
}

/* ---------- uniformidade de campo ---------- */
function uniformidade(rows, get, rotulo) {
  const total = rows.length, cont = new Map();
  let vaziosN = 0;
  for (const r of rows) {
    const v = get(r);
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) { vaziosN++; continue; }
    const k = Array.isArray(v) ? v.join(', ') : String(v);
    cont.set(k, (cont.get(k) || 0) + 1);
  }
  const top = [...cont.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!total) return { rotulo, alerta: false, texto: 'sem cards.' };
  if (vaziosN / total >= 0.8)
    return { rotulo, alerta: true, texto: `vazio em ${vaziosN} dos ${total} cards.` };
  if (top && top[1] / total >= 0.8)
    return { rotulo, alerta: true, texto: `${top[1]} dos ${total} cards com o mesmo valor (“${top[0]}”).` };
  return { rotulo, alerta: false, texto: `${cont.size} valores distintos, ${vaziosN} em branco.` };
}

/* ---------- agregados ---------- */
function metricas(todos) {
  const testes = todos.filter(r => r.teste);
  const all = todos.filter(r => !r.teste);
  const trabalho = all.filter(r => r.grupo === 'trabalho');
  const pronto   = all.filter(r => r.grupo === 'pronto');
  const fora     = all.filter(r => r.grupo === 'fora');
  const naCasa   = all.filter(r => r.grupo !== 'fora');   // ainda fisicamente na assistência

  const prazos = ['estourado', 'atencao', 'no-prazo', 'sem-data'].map(f => ({
    faixa: f, rot: PRAZO_ROT[f], lista: trabalho.filter(r => r.prazo.faixa === f),
  }));
  const pior = trabalho.filter(r => r.prazo.faixa === 'estourado')
    .sort((a, b) => a.prazo.restam - b.prazo.restam)[0] || null;

  const pecas = trabalho.filter(r => r.aguardandoPeca);

  const datados = naCasa.filter(r => r.dias != null);
  const porFaixa = FAIXAS.map(f => ({ ...f, n: datados.filter(r => r.faixa.id === f.id).length }));

  const modelos = new Map();
  for (const r of naCasa) {
    const k = r.tag || 'Sem tag';
    if (!modelos.has(k)) modelos.set(k, []);
    if (r.dias != null) modelos.get(k).push(r.dias);
  }
  const mix = [...modelos.entries()].map(([tag, ds]) => {
    const n = naCasa.filter(r => (r.tag || 'Sem tag') === tag).length;
    const med = mediana(ds);
    return { tag, n, med, faixa: med == null ? null : FAIXAS.find(f => med <= f.max) };
  }).sort((a, b) => b.n - a.n || (b.med ?? -1) - (a.med ?? -1));

  const nats = new Map();
  for (const r of naCasa) nats.set(r.nat, (nats.get(r.nat) || 0) + 1);
  const natureza = [...nats.entries()].map(([nat, n]) => ({ nat, n })).sort((a, b) => b.n - a.n);

  const sts = new Map();
  for (const r of all) sts.set(r.status || '—', (sts.get(r.status || '—') || 0) + 1);
  const status = [...sts.entries()].map(([s, n]) => ({ s, n })).sort((a, b) => b.n - a.n);

  const lacunas = [
    { k: 'Sem técnico', n: all.filter(r => r.semTecnico).length },
    { k: 'Sem Horas Técnicas', n: all.filter(r => r.semHoras).length },
    { k: 'Sem pasta no Drive', n: all.filter(r => r.semDrive).length },
    { k: 'Requisição inválida', n: all.filter(r => r.semReq).length },
    { k: 'Sem laudo técnico', n: all.filter(r => r.semLaudo).length },
    { k: 'Sem WMS', n: all.filter(r => r.semWms).length },
    { k: 'Sem tag de modelo', n: all.filter(r => r.semTag).length },
    { k: 'Sem Data de Entrada', n: all.filter(r => r.semDataReal).length },
  ].sort((a, b) => b.n - a.n);

  const campos = [
    uniformidade(all, r => r.status, 'Status'),
    uniformidade(all, r => r.prioridade, 'Prioridade'),
    uniformidade(all, r => r.tecnico, 'Técnico'),
    uniformidade(all, r => r.fase, 'Fase do Orçamento'),
  ];

  // as datas de etapa: quantas estão preenchidas em algum card
  const nomesEtapa = Object.keys(all[0]?.etapas || {});
  const etapas = nomesEtapa.map(nome => ({
    nome, n: all.filter(r => r.etapas[nome]).length,
  }));

  const saidasSemData = fora.filter(r => !r.etapas['Coletado']).length;
  const prontosSemData = pronto.filter(r => !r.etapas['Finalizado']).length;

  return {
    todos, all, testes, trabalho, pronto, fora, naCasa, datados,
    prazos, pior, pecas, porFaixa, mix, natureza, status, lacunas, campos, etapas,
    saidasSemData, prontosSemData,
    medTrabalho: mediana(trabalho.filter(r => r.dias != null).map(r => r.dias)),
    medCasa: mediana(datados.map(r => r.dias)),
    maisVelhoNaCasa: datados.slice().sort((a, b) => b.dias - a.dias)[0] || null,
    fixadosN: all.filter(r => r.natFonte === 'fixado').length,
    semRegraN: all.filter(r => r.natFonte === 'sem-regra').length,
  };
}

/* ---------- pedaços de UI ---------- */
const barras = (itens, max) => `<div class="chart">${itens.map((i, k) => `
  <div class="row ${i.cls || 'f3'}">
    <span class="lbl">${esc(i.rot)}</span>
    <span class="track"><span class="fill${primeiraPintura ? ' cresce' : ''}"
      style="width:${max ? Math.max(2, i.n * 100 / max) : 0}%${
      primeiraPintura ? `;animation-delay:${180 + k * 45}ms` : ''}"></span></span>
    <span class="val">${i.n}${i.nota ? ` <span>· ${esc(i.nota)}</span>` : ''}</span>
  </div>`).join('')}</div>`;

function chipSituacao(r) {
  if (r.grupo === 'trabalho' && r.prazo.faixa) {
    const m = { 'estourado': 'p-crit', 'atencao': 'p-warn', 'no-prazo': 'p-ok', 'sem-data': 'c3' };
    const t = r.prazo.faixa === 'estourado' ? `${plural(-r.prazo.restam, 'dia útil', 'dias úteis')} de atraso`
      : r.prazo.faixa === 'atencao' ? (r.prazo.restam === 0 ? 'vence hoje' : `faltam ${plural(r.prazo.restam, 'dia útil', 'dias úteis')}`)
      : r.prazo.faixa === 'no-prazo' ? `faltam ${plural(r.prazo.restam, 'dia útil', 'dias úteis')}`
      : 'sem data de entrada';
    return `<span class="chip ${m[r.prazo.faixa]}">${esc(t)}</span>`;
  }
  if (r.grupo === 'fora') return '<span class="chip out">coletado</span>';
  if (r.grupo === 'pronto') return `<span class="chip c2">${esc(r.status.toLowerCase())}</span>`;
  return `<span class="chip">${esc(r.status || '—')}</span>`;
}

function cartaoFila(r) {
  const gaps = [r.aguardandoPeca && '⚙ aguardando peça', r.semReq && 'sem requisição',
                r.semDrive && 'sem Drive', r.semTag && 'sem tag'].filter(Boolean).join(' · ');
  return `<article class="card${r.prazo.faixa === 'estourado' ? ' card-crit' : r.prazo.faixa === 'atencao' ? ' card-warn' : ''}">
    <div class="card-top"><span class="card-d">${r.dias == null ? '—' : r.dias}<small>d</small></span>${chipSituacao(r)}</div>
    <h3>${esc(r.equipamento)}</h3>
    <p class="card-def">${esc(r.defeito || 'sem defeito relatado')}</p>
    <dl class="card-meta">
      <div><dt>Modelo</dt><dd>${esc(r.tag || '—')}</dd></div>
      <div><dt>Status</dt><dd>${esc(r.status || '—')}</dd></div>
      <div><dt>Chegada</dt><dd>${diaBR(r.entrada)}</dd></div>
      <div><dt>Previsão</dt><dd>${diaBR(r.prazo.previsao)}</dd></div>
    </dl>
    ${gaps ? `<p class="card-gap">${esc(gaps)}</p>` : ''}
  </article>`;
}

function linhaFila(r) {
  const gaps = [r.aguardandoPeca && 'aguardando peça', r.semReq && 'sem requisição',
                r.semDrive && 'sem Drive', r.semWms && 'sem WMS'].filter(Boolean).join(' · ');
  return `<tr${r.prazo.faixa === 'estourado' ? ' class="tr-crit"' : r.prazo.faixa === 'atencao' ? ' class="tr-warn"' : ''}>
    <td class="num">${r.dias == null ? '—' : r.dias}</td>
    <td class="cli">${esc(r.equipamento)}${gaps ? `<span class="sub">${esc(gaps)}</span>` : ''}</td>
    <td>${esc(r.tag || '—')}</td>
    <td>${esc(r.status || '—')}</td>
    <td class="num">${diaBR(r.entrada)}</td>
    <td class="num">${diaBR(r.prazo.previsao)}</td>
    <td>${chipSituacao(r)}</td>
  </tr>`;
}


/* ---------- pesquisa de atendimento ---------- */
const ETAPAS_ORDEM = ['Diagnóstico', 'Orçamento', 'Envio do orçamento', 'Resposta do cliente',
  'Início espera peça', 'Chegada da peça', 'Manutenção', 'Finalizado', 'Ag. coleta', 'Coletado', 'Pago'];

const LUPA = { res: [], sel: 0, aberta: false };
let primeiraPintura = true;   // as barras só crescem na primeira vez
let animarFila = false;       // linhas entram escalonadas quando o filtro muda

const GRUPO_ROT = { trabalho: 'Em trabalho', pronto: 'Pronto, não coletado', fora: 'Coletado', outro: 'Outro status' };

function abrirLupa() {
  LUPA.aberta = true;
  $('lupa').hidden = false;
  document.body.style.overflow = 'hidden';
  $('lupa-ficha').hidden = true;
  $('lupa-res').hidden = false;
  $('lupa-q').value = '';
  buscarLupa();
  setTimeout(() => $('lupa-q').focus(), 30);
}
function fecharLupa() {
  LUPA.aberta = false;
  $('lupa').hidden = true;
  document.body.style.overflow = '';
  $('btn-lupa').focus();
}

/** Ordena: quem casa o número do atendimento primeiro, depois o mais antigo. */
function buscarLupa() {
  const q = norm($('lupa-q').value.trim());
  const todos = ESTADO.m.todos;
  let lista;
  if (!q) {
    lista = todos.filter(r => r.prazo.faixa === 'estourado' || r.prazo.faixa === 'atencao');
    if (!lista.length) lista = todos.filter(r => r.grupo === 'trabalho');
  } else {
    lista = todos.filter(r =>
      String(r.id).includes(q) || norm(r.equipamento).includes(q) || norm(r.defeito).includes(q) ||
      norm(r.tag).includes(q) || norm(r.status).includes(q) || norm(r.laudo).includes(q) ||
      norm(r.wms).includes(q) || norm(r.requisicao).includes(q));
  }
  lista = lista.sort((a, b) => {
    const ea = String(a.id) === q ? 0 : String(a.id).startsWith(q) ? 1 : 2;
    const eb = String(b.id) === q ? 0 : String(b.id).startsWith(q) ? 1 : 2;
    return ea - eb || (b.dias ?? -1) - (a.dias ?? -1);
  }).slice(0, 40);

  LUPA.res = lista;
  LUPA.sel = 0;
  const dica = !q
    ? `<p class="res-dica">${lista.length ? 'Atendimentos que precisam de atenção agora. Digite para procurar outro.'
        : 'Digite o número do atendimento, o nome do cliente, o modelo ou um trecho do defeito.'}</p>`
    : '';
  $('lupa-res').innerHTML = dica + (lista.length ? lista.map((r, i) => `
    <button class="res${i === 0 ? ' sel' : ''}" type="button" data-id="${esc(r.id)}">
      <span class="res-d">${r.dias == null ? '—' : r.dias}<small>${r.dias == null ? '' : 'd'}</small></span>
      <span class="res-n"><b>${esc(r.equipamento)}</b>
        <span>${esc(r.status || '—')}${r.tag ? ' · ' + esc(r.tag) : ''}${r.teste ? ' · card de teste' : ''}</span></span>
      ${chipSituacao(r)}
    </button>`).join('')
    : `<p class="res-vazio">Nenhum atendimento encontrado para “${esc($('lupa-q').value.trim())}”.</p>`);
}

function marcarSel(d) {
  const bs = [...$('lupa-res').querySelectorAll('.res')];
  if (!bs.length) return;
  LUPA.sel = Math.max(0, Math.min(bs.length - 1, LUPA.sel + d));
  bs.forEach((b, i) => b.classList.toggle('sel', i === LUPA.sel));
  bs[LUPA.sel].scrollIntoView({ block: 'nearest' });
}

const linha = (rot, val, fraco) =>
  `<div><dt>${esc(rot)}</dt><dd${fraco ? ' class="fraco"' : ''}>${val}</dd></div>`;
const ouVazio = v => (v == null || v === '' ) ? null : String(v);

function fichaHTML(r) {
  const p = r.prazo;
  const prazoTxt = r.grupo !== 'trabalho' ? 'não se aplica fora da bancada'
    : p.restam == null ? 'sem data de entrada'
    : p.restam < 0 ? `${plural(-p.restam, 'dia útil', 'dias úteis')} de atraso`
    : p.restam === 0 ? 'vence hoje'
    : `faltam ${plural(p.restam, 'dia útil', 'dias úteis')}`;

  const etapas = [{ nome: 'Entrada na assistência', data: r.entrada }]
    .concat(ETAPAS_ORDEM.map(n => ({ nome: n, data: r.etapas[n] || null })));

  const chips = [
    `<span class="chip c2">${esc(GRUPO_ROT[r.grupo] || r.grupo)}</span>`,
    r.grupo === 'trabalho' ? chipSituacao(r) : '',
    r.aguardandoPeca ? '<span class="chip p-warn">aguardando peça</span>' : '',
    r.garantia ? '<span class="chip p-ok">em garantia</span>' : '',
    r.teste ? '<span class="chip">card de teste</span>' : '',
  ].filter(Boolean).join('');

  return `
  <div class="fi-topo">
    <button class="fi-voltar" type="button" id="fi-voltar">&#8592; Resultados</button>
  </div>
  <div class="fi-cab">
    <span class="fi-id">Atendimento ${esc(r.id)}</span>
    <h3>${esc(r.equipamento)}</h3>
    <div class="fi-chips">${chips}</div>
  </div>

  <div class="fi-sec"><h4>Prazo e tempo de casa</h4><dl class="fi-grid">
    ${linha('Dias de casa', r.dias == null ? '—' : `${r.dias} dias`, r.dias == null)}
    ${linha('Data de entrada', diaBR(r.entrada), !r.entrada)}
    ${linha('Previsão de entrega', diaBR(p.previsao), !p.previsao)}
    ${linha('Situação do prazo', esc(prazoTxt), r.grupo !== 'trabalho')}
    ${linha('Status no Notion', esc(r.status || '—'), !r.status)}
    ${linha('Faixa de idade', r.faixa ? esc(r.faixa.rot) : '—', !r.faixa)}
  </dl></div>

  <div class="fi-sec"><h4>Equipamento</h4><dl class="fi-grid">
    ${linha('Modelo', esc(ouVazio(r.tag) || 'sem tag'), !r.tag)}
    ${linha('Unidade', esc(ouVazio(r.unidade) || 'em branco'), !r.unidade)}
    ${linha('Prioridade', esc(ouVazio(r.prioridade) || 'em branco'), !r.prioridade)}
    ${linha('Garantia', r.garantia ? 'sim' : 'não', !r.garantia)}
    ${linha('Aguardando peça', r.aguardandoPeca ? 'sim' : 'não', !r.aguardandoPeca)}
    ${linha('Peça na filial', r.pecaNaFilial ? 'sim' : 'não', !r.pecaNaFilial)}
  </dl></div>

  <div class="fi-sec"><h4>Atendimento</h4><dl class="fi-grid">
    ${linha('Requisição', esc(ouVazio(r.requisicao) || 'em branco'), r.semReq)}
    ${linha('WMS', esc(ouVazio(r.wms) || 'em branco'), r.semWms)}
    ${linha('Horas técnicas', r.horas == null ? 'não lançadas' : `${r.horas} h`, r.horas == null)}
    ${linha('Técnico', (r.tecnico || []).length ? esc(r.tecnico.join(', ')) : 'sem técnico', r.semTecnico)}
    ${linha('Fase do orçamento', esc(ouVazio(r.fase) || 'em branco'), !r.fase)}
    ${linha('Natureza do defeito', `${esc(r.nat)}<br><span style="font-size:11.5px;color:var(--muted)">${
      r.natFonte === 'fixado' ? 'fixada à mão' : r.natFonte === 'auto' ? 'por palavra-chave'
      : r.natFonte === 'vazio' ? 'sem texto de defeito' : 'sem palavra-chave conhecida'}</span>`)}
  </dl></div>

  <div class="fi-sec"><h4>Defeito relatado</h4>
    <p class="fi-texto${r.defeito ? '' : ' fraco'}">${esc(r.defeito || 'Nada preenchido no Notion.')}</p></div>

  <div class="fi-sec"><h4>Laudo técnico</h4>
    <p class="fi-texto${r.laudo ? '' : ' fraco'}">${esc(r.laudo || 'Nada preenchido no Notion.')}</p></div>

  <div class="fi-sec"><h4>Linha do tempo</h4>
    <div class="tl">${etapas.map(e => `
      <div class="tl-i${e.data ? ' feito' : ''}">
        <span class="tl-p"></span>
        <span class="tl-n">${esc(e.nome)}</span>
        <span class="tl-d">${e.data ? diaBR(e.data) : 'em branco'}</span>
      </div>`).join('')}</div></div>

  ${(r.drive || r.url) ? `<div class="fi-sec"><h4>Abrir em</h4><div class="fi-links">
    ${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">Card no Notion</a>` : ''}
    ${r.drive ? `<a href="${esc(r.drive)}" target="_blank" rel="noopener">Pasta no Drive</a>` : ''}
  </div></div>` : ''}`;
}

function abrirFicha(id) {
  const r = ESTADO.m.todos.find(x => String(x.id) === String(id));
  if (!r) return;
  $('lupa-ficha').innerHTML = fichaHTML(r);
  $('lupa-res').hidden = true;
  $('lupa-ficha').hidden = false;
  $('lupa-ficha').parentElement.scrollTop = 0;
  $('fi-voltar').addEventListener('click', () => {
    $('lupa-ficha').hidden = true;
    $('lupa-res').hidden = false;
    $('lupa-q').focus();
  });
}

function ligarLupa() {
  $('btn-lupa').addEventListener('click', abrirLupa);
  $('lupa-q').addEventListener('input', buscarLupa);
  $('lupa').addEventListener('click', e => {
    if (e.target.closest('[data-fechar]')) return fecharLupa();
    const b = e.target.closest('.res');
    if (b) abrirFicha(b.dataset.id);
  });
  document.addEventListener('keydown', e => {
    if (!LUPA.aberta) {
      // "/" ou Ctrl/Cmd+K abrem a pesquisa de qualquer lugar
      const digitando = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
      if ((e.key === '/' && !digitando) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault(); abrirLupa();
      }
      return;
    }
    if (e.key === 'Escape') {
      if (!$('lupa-ficha').hidden) { $('lupa-ficha').hidden = true; $('lupa-res').hidden = false; $('lupa-q').focus(); }
      else fecharLupa();
    } else if (e.key === 'ArrowDown') { e.preventDefault(); marcarSel(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marcarSel(-1); }
    else if (e.key === 'Enter' && !$('lupa-res').hidden && LUPA.res[LUPA.sel]) {
      e.preventDefault(); abrirFicha(LUPA.res[LUPA.sel].id);
    }
  });
}

/* ---------- render ---------- */
const ESTADO = { m: null, filtro: { grupo: 'trabalho', prazo: 'todos', busca: '' }, atualizado: null };
const $ = id => document.getElementById(id);

function render() {
  const m = ESTADO.m;

  /* ---- faixa de prazo, no topo ---- */
  const porFaixa = f => (m.prazos.find(p => p.faixa === f)?.lista.length) || 0;
  const est = porFaixa('estourado'), ate = porFaixa('atencao'), ok = porFaixa('no-prazo'), sd = porFaixa('sem-data');
  $('alerta').innerHTML = `
    <button class="al al-crit" type="button" data-prazo="estourado">
      <span class="al-n">${est}</span><span class="al-k">Prazo estourado</span>
      <span class="al-s">passou de ${SLA_UTEIS} dias úteis</span></button>
    <button class="al al-warn" type="button" data-prazo="atencao">
      <span class="al-n">${ate}</span><span class="al-k">Atenção</span>
      <span class="al-s">vence em até ${ATENCAO_UTEIS} dias úteis</span></button>
    <button class="al al-ok" type="button" data-prazo="no-prazo">
      <span class="al-n">${ok}</span><span class="al-k">No prazo</span>
      <span class="al-s">folga maior que ${ATENCAO_UTEIS} dias úteis</span></button>
    ${sd ? `<button class="al" type="button" data-prazo="sem-data">
      <span class="al-n">${sd}</span><span class="al-k">Sem data</span>
      <span class="al-s">não dá para calcular</span></button>` : ''}`;

  $('alerta-nota').innerHTML = est
    ? `O mais atrasado é <b>${esc(m.pior.equipamento)}</b>, com <b>${plural(-m.pior.prazo.restam, 'dia útil', 'dias úteis')} de atraso</b> — previsão era ${diaBR(m.pior.prazo.previsao)}.
       ${m.pecas.length ? `De todos os ${m.trabalho.length} em trabalho, <b>${m.pecas.length} estão parados esperando peça</b>.` : ''}
       Prazo contado como Data de Entrada + ${SLA_UTEIS} dias úteis, sem feriados — a mesma regra da Previsão de Entrega do Notion.`
    : `Nenhum equipamento em trabalho passou do prazo. Contagem: Data de Entrada + ${SLA_UTEIS} dias úteis, sem feriados.`;

  /* ---- kpis ---- */
  $('kpis').innerHTML = [
    ['Em trabalho', m.trabalho.length, 'diagnóstico, orçamento e manutenção'],
    ['Aguardando peça', m.pecas.length, m.trabalho.length ? `${pct(m.pecas.length, m.trabalho.length)}% do que está em trabalho` : '—', m.pecas.length > 0],
    ['Pronto, não coletado', m.pronto.length, 'ocupando espaço na casa'],
    ['Mais antigo na casa', `${m.maisVelhoNaCasa?.dias ?? '—'}<small>d</small>`,
      m.maisVelhoNaCasa ? esc(m.maisVelhoNaCasa.id) : '—'],
    ['Já coletados', m.fora.length, 'saíram da assistência'],
    ['Cards de teste', m.testes.length, 'fora de todas as contas'],
  ].map(([k, n, s, crit]) => `<div class="kpi"><span class="k">${k}</span>
      <span class="n${crit ? ' crit' : ''}">${n}</span><span class="s">${s}</span></div>`).join('');

  /* ---- faixas de tempo ---- */
  const maxF = Math.max(...m.porFaixa.map(f => f.n), 1);
  $('faixas').innerHTML = barras(
    m.porFaixa.map(f => ({ ...f, nota: `${pct(f.n, m.datados.length)}%` })), maxF);
  $('faixas-nota').innerHTML = `Sobre os <b>${m.naCasa.length} equipamentos que ainda não foram coletados</b>.
    Mediana de ${m.medCasa ?? '—'} dias. Quem está <b>em trabalho</b> tem mediana de ${m.medTrabalho ?? '—'} dias —
    a cauda longa está toda em equipamento já pronto e não retirado.`;

  /* ---- mix ---- */
  const maxM = Math.max(...m.mix.map(x => x.n), 1);
  $('mix').innerHTML = barras(m.mix.map(x => ({
    rot: x.tag, n: x.n, cls: x.faixa ? x.faixa.cls : 'f1',
    nota: x.med == null ? 'sem data' : `${x.med} d`,
  })), maxM);

  /* ---- natureza ---- */
  const maxN = Math.max(...m.natureza.map(x => x.n), 1);
  $('natureza').innerHTML = barras(m.natureza.map(x => ({
    rot: x.nat, n: x.n, cls: 'f3', nota: `${pct(x.n, m.naCasa.length)}%`,
  })), maxN);
  $('natureza-nota').innerHTML = `Classificação por palavra-chave sobre o texto de Defeito Relatado.
    ${m.fixadosN} fixadas à mão em <code>data/regras.json</code>${m.semRegraN ? `, ${m.semRegraN} sem palavra-chave conhecida` : ''}.
    Não é campo da base.`;

  /* ---- campos de gestão ---- */
  const alertas = m.campos.filter(c => c.alerta), ok2 = m.campos.filter(c => !c.alerta);
  $('campos').innerHTML =
    (alertas.length ? `<div class="warnbox"><span class="t">Campos uniformes — não use como indicador</span>
        ${alertas.map(c => `<p><b>${esc(c.rotulo)}:</b> ${esc(c.texto)}</p>`).join('')}</div>` : '') +
    (ok2.length ? `<div class="okbox"><span class="t">Campos já utilizáveis</span>
        ${ok2.map(c => `<p><b>${esc(c.rotulo)}:</b> ${esc(c.texto)}</p>`).join('')}</div>` : '');

  $('status').innerHTML = m.status.map(s =>
    `<span class="tag"><b>${s.n}</b> ${esc(s.s)}</span>`).join('');

  /* ---- datas de etapa ---- */
  const vaziasN = m.etapas.filter(e => !e.n).length;
  $('etapas').innerHTML = `<div class="${vaziasN === m.etapas.length ? 'warnbox' : 'okbox'}">
    <span class="t">${vaziasN} de ${m.etapas.length} datas de etapa ainda vazias</span>
    <p>${m.etapas.map(e => `${esc(e.nome)}: <b>${e.n}</b>`).join(' · ')}</p>
    <p>Essas datas são o que separa <b>espera</b> de <b>trabalho</b>. Sem elas, o painel só sabe há quantos
    dias o aparelho está na casa, não em qual etapa ele travou nem por quanto tempo.
    ${m.prontosSemData ? `Hoje, <b>${m.prontosSemData} dos ${m.pronto.length}</b> cards prontos estão sem Dt. Finalizado` : ''}
    ${m.saidasSemData ? ` e <b>${m.saidasSemData} dos ${m.fora.length}</b> coletados estão sem Dt. Coletado` : ''}.</p></div>`;

  /* ---- lacunas ---- */
  $('lacunas').innerHTML = m.lacunas.map(l => `<div class="gap">
      <span class="g-k">${esc(l.k)}</span>
      <span class="g-n">${l.n}<small> / ${m.all.length}</small></span>
      <span class="g-bar"><i class="${primeiraPintura ? 'cresce' : ''}"
        style="width:${pct(l.n, m.all.length)}%"></i></span></div>`).join('');

  /* ---- testes ---- */
  $('testes').hidden = !m.testes.length;
  if (m.testes.length) $('testes').innerHTML = `<div class="nota-teste">
    <b>${m.testes.length} cards de teste na base</b>, fora de todas as contas desta página:
    ${m.testes.map(r => esc(r.equipamento)).join(' · ')}. Apagar no Notion quando não precisar mais deles.</div>`;

  renderFila();

  const a = ESTADO.analise;
  $('leitura').innerHTML = (a?.itens || []).map(i => `<div class="read"><div>
      <h3>${esc(i.titulo)}</h3>${(i.paragrafos || []).map(p => `<p>${esc(p)}</p>`).join('')}
      ${i.acao ? `<p class="do">Ação: ${esc(i.acao)}</p>` : ''}</div></div>`).join('')
    || '<div class="read"><div><p>Sem leitura escrita para esta semana.</p></div></div>';
  $('leitura-data').textContent = a?.semana ? `escrita em ${diaBR(a.semana)}` : '';
  primeiraPintura = false;
}

function renderFila() {
  const { grupo, prazo, busca } = ESTADO.filtro, b = norm(busca);
  const lista = ESTADO.m.all
    .filter(r => grupo === 'todos' ? true : r.grupo === grupo)
    .filter(r => prazo === 'todos' ? true : r.prazo.faixa === prazo)
    .filter(r => !b || norm(r.equipamento).includes(b) || norm(r.defeito).includes(b)
      || norm(r.tag).includes(b) || norm(r.status).includes(b) || String(r.id).includes(b))
    .sort((x, y) => {
      const ord = { 'estourado': 0, 'atencao': 1, 'no-prazo': 2 };
      const a = ord[x.prazo.faixa] ?? 3, c = ord[y.prazo.faixa] ?? 3;
      return a - c || (y.dias ?? -1) - (x.dias ?? -1);
    });
  $('fila-corpo').innerHTML = lista.map(linhaFila).join('');
  $('fila-cards').innerHTML = lista.map(cartaoFila).join('');
  if (animarFila) {
    const alvos = [...$('fila-corpo').children, ...$('fila-cards').children];
    alvos.slice(0, 14).forEach((el, i) => {
      el.classList.add('entra');
      el.style.animationDelay = (i % 14) * 22 + 'ms';
    });
    animarFila = false;
  }
  $('fila-conta').textContent = `${lista.length} de ${ESTADO.m.all.length}`;
  $('fila-vazia').hidden = lista.length > 0;
  document.querySelectorAll('#grupos button').forEach(x =>
    x.setAttribute('aria-pressed', String(x.dataset.grupo === grupo)));
  $('limpa-prazo').hidden = prazo === 'todos';
  if (prazo !== 'todos') $('limpa-prazo').textContent = `filtrando: ${PRAZO_ROT[prazo]} ✕`;
  document.querySelectorAll('.al').forEach(x =>
    x.classList.toggle('al-on', x.dataset.prazo === prazo));
}

/* ---------- carimbo e carga ---------- */
function carimbo(iso) {
  const d = new Date(iso), min = Math.round((Date.now() - d) / 6e4);
  const rel = min < 1 ? 'agora' : min < 60 ? `há ${min} min`
    : min < 1440 ? `há ${Math.round(min / 60)} h` : `há ${Math.round(min / 1440)} d`;
  const abs = d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  $('carimbo').innerHTML = `<b>${rel}</b><span class="so-largo"> · ${abs}</span>`;
}

function aplicar(rows, quando) {
  ESTADO.m = metricas(enriquecer(rows, ESTADO.regras, new Date()));
  ESTADO.atualizado = quando;
  render();
  carimbo(quando);
}

/* Busca silenciosa. Se falhar, ficam valendo os números que já estão na tela —
   o carimbo no topo continua dizendo de quando eles são, e é só isso que o
   usuário precisa saber. Nenhum aviso é mostrado na página. */
async function carregar() {
  try {
    const res = await fetch('/api/fila', { headers: { accept: 'application/json' }, cache: 'no-store' });
    if (!res.ok) throw new Error(`Notion respondeu ${res.status}.`);
    const json = await res.json();
    if (!Array.isArray(json.rows)) throw new Error(json.erro || 'Resposta sem a lista de equipamentos.');
    aplicar(json.rows, json.consultadoEm || new Date().toISOString());
  } catch (e) {
    console.warn('[bancada] carga ao vivo falhou, mantendo os dados atuais:', e.message);
  }
}

/* ---------- boot ---------- */
/** Mostra "usuário · sair" quando há sessão. O cookie lido aqui é só o nome:
    quem autentica é o cookie HttpOnly, que este script não enxerga. */
function mostrarSessao() {
  const m = document.cookie.match(/(?:^|;\s*)bancada_usuario=([^;]*)/);
  if (!m) return;
  let nome = '';
  try { nome = decodeURIComponent(m[1]); } catch { nome = m[1]; }
  if (!nome) return;
  const el = $('sessao');
  el.innerHTML = `<b>${esc(nome)}</b><a href="/api/sair">sair</a>`;
  el.hidden = false;
}

window.addEventListener('DOMContentLoaded', () => {
  // a classe sai depois da entrada, para as animações não repetirem a cada atualização
  document.body.classList.add('abrindo');
  setTimeout(() => document.body.classList.remove('abrindo'), 1400);
  mostrarSessao();
  ESTADO.regras = window.BOOT.regras;
  ESTADO.analise = window.BOOT.analise;
  // carimbo de qual build está no ar — serve para saber se o deploy pegou
  $('versao').textContent = 'versão ' + new Date(window.BOOT.geradoEm)
    .toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit',
                               hour: '2-digit', minute: '2-digit' });
  aplicar(window.BOOT.rows, window.BOOT.geradoEm);
  carregar();

  $('busca').addEventListener('input', e => { ESTADO.filtro.busca = e.target.value; renderFila(); });
  document.querySelectorAll('#grupos button').forEach(b =>
    b.addEventListener('click', () => { ESTADO.filtro.grupo = b.dataset.grupo; animarFila = true; renderFila(); }));
  $('alerta').addEventListener('click', e => {
    const b = e.target.closest('[data-prazo]'); if (!b) return;
    ESTADO.filtro.prazo = ESTADO.filtro.prazo === b.dataset.prazo ? 'todos' : b.dataset.prazo;
    ESTADO.filtro.grupo = 'trabalho';
    animarFila = true;
    renderFila();
    $('fila').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('limpa-prazo').addEventListener('click', () => {
    ESTADO.filtro.prazo = 'todos'; animarFila = true; renderFila();
  });
  ligarLupa();

  // o carimbo do topo reconta sozinho ("há 3 min") mesmo sem buscar nada
  setInterval(() => ESTADO.atualizado && carimbo(ESTADO.atualizado), 60000);

  // busca nova a cada 10 minutos, em silêncio
  setInterval(() => { if (!document.hidden) carregar(); }, INTERVALO_MIN * 60000);

  // e ao voltar para a aba, se já faz mais de 10 minutos desde a última
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !ESTADO.atualizado) return;
    if (Date.now() - new Date(ESTADO.atualizado) >= INTERVALO_MIN * 60000) carregar();
  });
});
