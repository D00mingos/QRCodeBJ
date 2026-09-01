/* Login com usuário e senha, verificado no servidor (Cloudflare Function).
   Nada disso roda no navegador: a senha nunca chega ao HTML, e a sessão é um
   cookie assinado com HMAC-SHA256 que o cliente não consegue forjar.

   Variáveis de ambiente necessárias (Pages → Settings → Variables and Secrets, encriptadas):
     USUARIOS        "ricardo:senhaDele,bancada:outraSenha"   — pares usuario:senha
     SESSION_SECRET  texto longo e aleatório, só para assinar o cookie
*/

const COOKIE = 'bancada_sessao';
const COOKIE_NOME = 'bancada_usuario';   // só para a página mostrar quem entrou; não autentica nada
const DIAS = 30;

/* ---------- utilidades de bytes ---------- */
const enc = new TextEncoder();
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Comparação em tempo constante: não vaza onde as strings diferem. */
function iguais(a, b) {
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

async function assinar(dados, segredo) {
  const chave = await crypto.subtle.importKey(
    'raw', enc.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', chave, enc.encode(dados)));
}

/* ---------- sessão ---------- */
export async function criarCookies(usuario, segredo) {
  const expira = Date.now() + DIAS * 864e5;
  const corpo = `${b64url(enc.encode(usuario))}.${expira}`;
  const mac = await assinar(corpo, segredo);
  const idade = DIAS * 86400;
  return [
    `${COOKIE}=${corpo}.${mac}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${idade}`,
    // legível pelo JS de propósito: serve só para escrever "ricardo · sair" no topo
    `${COOKIE_NOME}=${encodeURIComponent(usuario)}; Path=/; Secure; SameSite=Lax; Max-Age=${idade}`,
  ];
}

export const cookiesVazios = () => [
  `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
  `${COOKIE_NOME}=; Path=/; Secure; SameSite=Lax; Max-Age=0`,
];

/** Devolve o nome do usuário logado, ou null. */
export async function sessaoValida(request, segredo) {
  if (!segredo) return null;
  const bruto = request.headers.get('cookie') || '';
  const achado = bruto.split(';').map(s => s.trim())
    .find(s => s.startsWith(COOKIE + '='));
  if (!achado) return null;

  const valor = achado.slice(COOKIE.length + 1);
  const pos = valor.lastIndexOf('.');
  if (pos < 0) return null;

  const corpo = valor.slice(0, pos), mac = valor.slice(pos + 1);
  if (!iguais(mac, await assinar(corpo, segredo))) return null;

  const [usuarioB64, expira] = corpo.split('.');
  if (!expira || Number(expira) < Date.now()) return null;
  try {
    return new TextDecoder().decode(
      Uint8Array.from(atob(usuarioB64.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
  } catch { return null; }
}

/* ---------- credenciais ---------- */
/** Confere usuário e senha contra a lista de USUARIOS. Sempre percorre a lista inteira,
    para não vazar por tempo de resposta quais usuários existem.
    O nome de usuário não diferencia maiúsculas — "Ricardo", "ricardo" e "RICARDO" entram.
    A senha diferencia. */
export function credenciaisOk(usuario, senha, listaBruta) {
  const digitado = String(usuario || '').trim().toLowerCase();
  let ok = false;
  for (const par of String(listaBruta || '').split(',')) {
    const i = par.indexOf(':');
    if (i < 0) continue;
    const u = par.slice(0, i).trim(), s = par.slice(i + 1).trim();
    if (!u || !s) continue;
    if (iguais(u.toLowerCase(), digitado) && iguais(s, String(senha || ''))) ok = true;
  }
  return ok;
}

/** Devolve o nome como está cadastrado em USUARIOS, para o painel mostrar "Ricardo". */
export function nomeCadastrado(usuario, listaBruta) {
  const digitado = String(usuario || '').trim().toLowerCase();
  for (const par of String(listaBruta || '').split(',')) {
    const i = par.indexOf(':');
    if (i < 0) continue;
    const u = par.slice(0, i).trim();
    if (u && u.toLowerCase() === digitado) return u;
  }
  return String(usuario || '').trim();
}

/* ---------- tela de login ---------- */
export function paginaLogin({ erro = '', destino = '/' } = {}) {
  return `<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><title>Bancada SP</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>%F0%9F%93%A0</text></svg>">
<style>
:root{--grad:linear-gradient(135deg,#FF9A70 0%,#FD7375 33%,#E5677D 66%,#AC5E8D 100%);
 --bg:#FAF8F9;--surface:#FFFFFF;--border:#E4DFE2;--border-strong:#CFC7CC;
 --ink:#141013;--ink-2:#4A4247;--muted:#7A7176;--accent:#E5677D;--crit:#B3382F;
 --font:"Goldman Sans","Figtree","DM Sans",system-ui,-apple-system,sans-serif}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){
 --bg:#141013;--surface:#1C171A;--border:#332C31;--border-strong:#463D43;
 --ink:#F2EDEF;--ink-2:#C0B6BB;--muted:#8B8086;--crit:#C7453C}}
:root[data-theme="dark"]{--bg:#141013;--surface:#1C171A;--border:#332C31;--border-strong:#463D43;
 --ink:#F2EDEF;--ink-2:#C0B6BB;--muted:#8B8086;--crit:#C7453C}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font-family:var(--font);
 font-size:15px;display:flex;align-items:center;justify-content:center;padding:24px}
form{width:100%;max-width:340px;display:flex;flex-direction:column;gap:16px}
.marca{display:flex;flex-direction:column;gap:9px}
.marca b{font-size:30px;font-weight:700;letter-spacing:-.03em;line-height:1;
 background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.marca .rule{height:3px;border-radius:2px;background:var(--grad)}
.marca span{font-size:11px;font-weight:500;letter-spacing:.09em;text-transform:uppercase;color:var(--muted)}
label{display:flex;flex-direction:column;gap:5px;font-size:11px;font-weight:500;
 letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
input{padding:11px 12px;min-height:44px;font:inherit;font-size:16px;color:var(--ink);
 background:var(--surface);border:1px solid var(--border-strong);border-radius:4px}
input:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button{padding:12px;min-height:46px;font:inherit;font-size:14px;font-weight:500;color:#fff;
 background:var(--accent);border:none;border-radius:4px;cursor:pointer}
button:hover{filter:brightness(1.06)}
.erro{margin:0;padding:10px 12px;border-radius:4px;font-size:13.5px;color:var(--crit);
 background:color-mix(in srgb,var(--crit) 10%,transparent);
 border:1px solid color-mix(in srgb,var(--crit) 38%,transparent)}
.pe{margin:0;font-size:11.5px;color:var(--muted);text-align:center}
</style></head><body>
<form method="POST" action="/api/login" autocomplete="on">
  <div class="marca"><b>Bancada SP</b><span class="rule"></span><span>Assistência Técnica</span></div>
  ${erro ? `<p class="erro">${erro}</p>` : ''}
  <label>Usuário<input name="usuario" autocomplete="username" autocapitalize="none" autofocus required></label>
  <label>Senha<input name="senha" type="password" autocomplete="current-password" required></label>
  <input type="hidden" name="destino" value="${destino.replace(/"/g, '&quot;')}">
  <button type="submit">Entrar</button>
  <p class="pe">Acesso restrito à equipe da Bannerjet.</p>
</form></body></html>`;
}
