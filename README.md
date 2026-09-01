# Bancada SP

Painel da assistência técnica de São Paulo — Bannerjet Group. Lê a base do Notion
**📠 Equipamentos em Atendimento - SP** e mostra prazos estourados, a fila em trabalho,
tempo de casa, mix por modelo, natureza do defeito e lacunas de cadastro.
Funciona no computador e no celular.

## Como ele funciona

A página abre instantânea, com os dados do último build já embutidos, e **em seguida busca
dados frescos sozinha**. Depois disso ela **rebusca a cada 10 minutos**, em silêncio, e
também ao voltar para a aba se já tiver passado esse tempo. Não há botão de atualizar.

**A página nunca mostra aviso de erro.** Se o Notion não responder, ela simplesmente mantém
na tela os números que já tinha e tenta de novo no próximo ciclo. O único sinal é o carimbo
ao lado do título, que diz de quando são os dados — “agora” significa que vieram do Notion
neste ciclo; uma data mais antiga significa que a busca ao vivo não está passando. Para
diagnosticar, abra `/api/fila` no navegador ou olhe o console (as falhas são registradas lá
com o prefixo `[bancada]`).

O intervalo está em `INTERVALO_MIN`, no topo de `src/app.js`.

Todo o cálculo acontece no navegador, em cima das linhas cruas. Não existe número
pré-calculado no repositório, então dado novo no Notion aparece sem passar por build.

```
Notion ──► /api/fila (Cloudflare Function, guarda o token) ──► navegador calcula e desenha
   └─────► build/fetch-notion.mjs ──► data/rows.json ──► embutido no HTML (primeira pintura)
```

O token do Notion **nunca** vai para o navegador: ele mora numa variável de ambiente da
Function. A API do Notion não aceita chamada direta de página, e mesmo que aceitasse o
segredo ficaria exposto no código-fonte.

## Prazo de entrega

A faixa no topo é a primeira coisa da página. Ela classifica **apenas o que está em
trabalho** — prazo de aparelho já finalizado ou coletado não é alerta, é histórico.

A previsão é **Data de Entrada + 10 dias úteis**, pulando sábado e domingo e sem considerar
feriados — a mesma regra da fórmula *Previsão de Entrega* do Notion, recalculada aqui para
a página não depender de fórmula. As três faixas:

| Faixa | Regra |
|---|---|
| **Prazo estourado** | hoje já passou da previsão |
| **Atenção** | vence em até 2 dias úteis (inclusive hoje) |
| **No prazo** | folga maior que 2 dias úteis |

Clicar numa das três filtra a fila logo abaixo. Os dois números ficam no topo de
`src/app.js`, em `SLA_UTEIS` e `ATENCAO_UTEIS` — mude ali se o SLA mudar, e mude também a
fórmula no Notion para os dois não divergirem.

## Logo da marca

O build procura, nesta ordem, `src/logo.svg`, `src/logo.png`, `src/logo.jpg` e `src/logo.webp`.
Achando, ele **embute o arquivo no HTML** — SVG inline, imagem como data URI — e a logo aparece
no topo do painel. Sem nenhum desses arquivos, entra uma marca de gradiente no lugar.

Para colocar a logo de verdade: copie o arquivo para `src/logo.svg` e faça commit. Nada mais.
O `npm run render` diz qual arquivo usou. Prefira SVG: fica nítido em qualquer tela e pesa
pouco. Se for PNG, use algo em torno de 128×128, com fundo transparente.

## Aparência e movimento

Vidro (`backdrop-filter`) na barra fixa do topo, nos três cartões de prazo e na janela de
pesquisa — só onde há conteúdo por baixo para desfocar. Está dentro de `@supports`: navegador
sem suporte recebe fundo sólido, e nada fica ilegível.

Movimento: os blocos sobem escalonados na abertura, as barras dos gráficos crescem da esquerda
na primeira pintura, as linhas da fila entram escalonadas quando você troca de filtro, e a
janela de pesquisa sobe ao abrir. **As animações de entrada rodam uma vez só** — a classe
`abrindo` sai do `<body>` depois de 1,4 s, para que a rebusca de 10 em 10 minutos não fique
repetindo o efeito na cara de quem deixa o painel aberto.

Tudo respeita `prefers-reduced-motion`: quem tem redução de movimento ligada no sistema vê a
página estática.

## Pesquisa de atendimento

O botão **Pesquisa** (lupa) no topo abre a consulta, de qualquer ponto da página. Atalhos:
`/` ou `Ctrl+K` abrem, setas navegam, Enter abre o selecionado, Esc volta e fecha.

Com a caixa vazia ela já sugere o que precisa de atenção agora — os atrasados e os que vencem
em breve. Digitando, procura ao mesmo tempo em número do atendimento, cliente, modelo, status,
defeito, laudo, WMS e requisição. Quem casa o número exato do atendimento aparece primeiro.

Clicar num resultado abre a **ficha completa**: prazo e tempo de casa, dados do equipamento,
dados do atendimento, o texto integral do defeito e do laudo, a natureza classificada com a
origem da classificação, uma **linha do tempo das 12 etapas** (mostrando quais têm data e
quais estão em branco) e os links para o card no Notion e a pasta no Drive.

A busca da seção 1 continua existindo — aquela filtra a tabela; esta abre a ficha.

## Os três grupos da fila

O painel separa por Status, não por presença física:

- **Em trabalho** — Entrada, Diagnóstico, Orçamento, Manutenção, Revisão. É a bancada de verdade, e o único grupo com alerta de prazo.
- **Pronto, não coletado** — Finalizado, Aguardando Coleta, Pago. Trabalho feito, aparelho ainda não saiu.
- **Coletado** — saiu da assistência.

As listas estão no topo de `src/app.js` (`EM_TRABALHO`, `PRONTO`, `FORA`). Status novo no
Notion que não esteja em nenhuma delas cai no grupo “outro” e some dos recortes — se criar
um status, acrescente na lista certa.

## Instalação

### 1. Integração do Notion

1. Em <https://www.notion.so/profile/integrations>, **New integration**, tipo *Internal*.
   Em **Associated workspace** escolha **Assistência Técnica.** — é onde a base mora.
   Guarde o *Internal Integration Secret* (começa com `ntn_`).
2. Abra a base **📠 Equipamentos em Atendimento - SP** → menu `···` → **Connections** →
   conecte a integração. **Sem esse passo a API responde 404**, mesmo com tudo o resto certo.
3. O id da data source está em `.env.example`: `aa82970e-e1a7-4309-9977-3a9e401a7bac`.

### 2. Rodar na sua máquina

```bash
npm run render          # constrói dist/index.html com o snapshot do repositório
npm run dev             # constrói e serve em http://localhost:3000

cp .env.example .env    # e preencha o token
set -a; . ./.env; set +a
npm run build           # consulta o Notion de verdade e reconstrói
```

Localmente a rota `/api/fila` não existe, então a página fica com o snapshot e não avisa nada
— o carimbo no topo mostra a data do build em vez de “agora”. Para testar as Functions e o
login junto: `npx wrangler pages dev dist` (passando as variáveis com `--binding`).

### 3. Deploy no Cloudflare Pages

1. Repositório **privado** no GitHub.
2. Cloudflare → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Build: **command** `npm run render`, **output** `dist`, **root** vazio.
4. **Settings → Variables and Secrets**, em Production *e* Preview, encriptadas:
   `NOTION_TOKEN` e `NOTION_DATA_SOURCE_ID`.
5. **Refaça o deploy** — variáveis novas não valem para deploy já existente.

### 4. Fechar o acesso

A base tem nome de cliente e descrição de defeito. **Antes de mandar o link para alguém**,
escolha um dos dois caminhos. Não precisa dos dois.

#### a) Login com usuário e senha (vem pronto no repositório)

Cadastre mais duas variáveis no Cloudflare Pages, encriptadas, em Production e Preview:

| Variável | Valor |
|---|---|
| `USUARIOS` | `Bancada:1293,Ricardo:1293,Victor:1293` — pares separados por vírgula, sem aspas |
| `SESSION_SECRET` | um texto longo e aleatório (há um pronto em `.env.example`) |

Refaça o deploy. A partir daí `functions/_middleware.js` barra **tudo** — a página, os
arquivos e a rota `/api/fila` — até que alguém entre. A sessão dura 30 dias, e o topo do
painel passa a mostrar o nome de quem entrou com um link **sair**.

Trocar o `SESSION_SECRET` desloga todo mundo na hora. Para tirar o login, apague as duas
variáveis: sem elas o porteiro se desliga sozinho e o site volta a ficar aberto.

Como funciona: a senha é conferida na Function, nunca no navegador. A sessão é um cookie
`HttpOnly` assinado com HMAC-SHA256 — o cliente não consegue forjar nem editar. A comparação
de usuário e senha é feita em tempo constante.

O nome de usuário não diferencia maiúsculas — `Ricardo`, `ricardo` e `RICARDO` entram. A
senha diferencia.

Limites honestos: as senhas ficam em texto na variável de ambiente (encriptada em repouso,
fora do repositório), são compartilhadas em vez de individuais de verdade, não há segundo
fator nem registro de quem entrou quando.

Contra força bruta há um atraso de 500 ms por tentativa e um bloqueio de 15 minutos depois de
8 erros do mesmo IP. **Isso não é garantia:** o contador vive na memória do isolate, e a
Cloudflare pode atender o pedido seguinte em outro isolate ou outro data center, zerando a
contagem. Veja a próxima seção.

#### Senha de 4 dígitos: o que isso significa

`1293` tem 10.000 combinações. Um atacante que descubra o endereço e dispare tentativas em
paralelo, de vários IPs, chega lá em minutos — o freio acima atrapalha, não impede.

Duas formas de resolver, da mais barata para a mais forte:

1. **Trocar por senhas maiores.** Oito caracteres com letras já levam o custo do ataque de
   minutos para anos. É só editar a variável `USUARIOS` e refazer o deploy.
2. **Regra de Rate Limiting na Cloudflare** (Security → **WAF** → **Rate limiting rules**).
   O plano gratuito inclui uma regra. Configure: se o caminho for igual a `/api/login`,
   contar por **IP**, mais de **10 requisições** em **1 minuto**, ação **Block** por
   **1 hora**. Isso roda na borda, antes da Function, e vale para toda a rede.
3. **Cloudflare Access** (item b abaixo), que troca a senha por identidade de verdade.

#### b) Cloudflare Access (mais forte, sem código)

Zero Trust → **Access** → **Applications** → **Self-hosted**, domínio do `.pages.dev`,
política *Allow* com **Emails** da equipe. Gratuito até 50 usuários. Dá identidade por
pessoa, log de acesso, expiração de sessão configurável e login por Google ou Microsoft
(aí a senha é a que a pessoa já usa). **Este é o caminho mais seguro dos dois.**

Se usar o Access, deixe `USUARIOS` e `SESSION_SECRET` em branco para não pedir duas senhas.

## Estrutura

```
data/rows.json         snapshot da fila — regravado por build/fetch-notion.mjs
data/regras.json       palavras-chave da classificação do defeito e os casos fixados à mão
data/analise.json      a "Leitura da semana" — texto, escrito por gente ou pela rotina do Claude
shared/notion.js       consulta e achatamento das propriedades (build e Function usam o mesmo)
shared/auth.js         sessão assinada, conferência de senha e a tela de login
functions/_middleware.js  porteiro: barra tudo enquanto não houver sessão
functions/api/login.js    confere as credenciais e entrega o cookie
functions/api/sair.js     apaga a sessão
src/template.html      layout, CSS e os dois temas
src/app.js             prazos, agrupamentos, métricas e render no navegador
build/fetch-notion.mjs Notion  → data/rows.json
build/render.mjs       template + app.js + dados → dist/index.html
functions/api/fila.js  Cloudflare Function que a página chama ao abrir
```

## Manutenção

**Nomes de propriedade.** `shared/notion.js` lê as propriedades do Notion **pelo nome exato**.
Renomear uma coluna no Notion faz o campo virar `null` aqui. Foi o que aconteceu quando
*Data de Entrada (Trello)* virou *Data de Entrada*: o site parou de calcular tempo de casa.
Ao renomear qualquer coluna, ajuste `normalizar()` junto.

**Cards de teste.** Título que casa com `/\bteste?s?\b/i` ou que começa com `ZZ ` fica fora de
todas as contas, e aparece listado na seção 7 para lembrar de apagar. A regra está em
`RE_TESTE`, no topo de `src/app.js`.

**Classificação do defeito.** `data/regras.json` casa radicais no início de palavra: `engrenag`
pega *engrenagem* e *engrenagens*, e `lamina` não pega *Termolaminadora*. Vence a categoria
com mais radicais encontrados. Quando a regra erra um card, coloque o número do atendimento
em `fixados` — o valor fixado sempre vence. Hoje: 45 automáticos e 4 fixados.

**Leitura da semana.** Reescreva `data/analise.json` e faça commit; o Cloudflare reconstrói
sozinho. O campo `semana` é a data que aparece ao lado do título.

**Campos de gestão.** A seção 6 se vigia sozinha: campo vazio ou com o mesmo valor em 80% ou
mais dos cards aparece como “não use como indicador”. Quando começar a ser preenchido, o
aviso some sozinho e o campo migra para a caixa verde.

## Limitações conhecidas

- **Goldman Sans não está embutida.** A fonte da marca vive em `Claude/Marca/` na máquina do
  Ricardo. Cole o conteúdo de `goldman-embed.css` dentro do `<style>` de `src/template.html`;
  sem isso o site cai no Figtree.
- **O prazo não considera feriados.** Só sábado e domingo.
- **As datas de etapa (Dt. Diagnóstico, Dt. Manutenção, Dt. Coletado…) estão quase todas
  vazias no Notion.** Enquanto ficarem assim, o painel mede tempo de casa, não tempo por
  etapa — e não consegue separar espera de trabalho. A seção 5 mostra o preenchimento de cada uma.
- **A natureza do defeito é leitura de texto livre**, não campo da base.
