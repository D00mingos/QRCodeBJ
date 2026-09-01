/* Monta dist/index.html: template + app.js + dados embutidos.
   Uso: node build/render.mjs */

import fs from 'node:fs';
import path from 'node:path';

const raiz = path.resolve(import.meta.dirname, '..');
const ler = p => fs.readFileSync(path.join(raiz, p), 'utf8');
const lerJson = p => JSON.parse(ler(p));

const template = ler('src/template.html');
const app = ler('src/app.js');

/* ---------- logo ----------
   Solte o arquivo da marca em src/logo.svg (preferido) ou src/logo.png e ele entra
   embutido no HTML, sem requisição extra. Sem arquivo, entra a marca de gradiente. */
const MARCA_PADRAO = `<svg viewBox="0 0 32 32" aria-hidden="true" class="logo-svg">
  <defs><linearGradient id="bjg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#FF9A70"/><stop offset=".33" stop-color="#FD7375"/>
    <stop offset=".66" stop-color="#E5677D"/><stop offset="1" stop-color="#AC5E8D"/>
  </linearGradient></defs>
  <rect x="1" y="1" width="30" height="30" rx="7" fill="url(#bjg)"/></svg>`;

function acharLogo() {
  for (const nome of ['src/logo.svg', 'src/logo.png', 'src/logo.jpg', 'src/logo.webp']) {
    const caminho = path.join(raiz, nome);
    if (!fs.existsSync(caminho)) continue;
    if (nome.endsWith('.svg')) {
      const svg = fs.readFileSync(caminho, 'utf8')
        .replace(/<\?xml[^>]*\?>/g, '').replace(/<!DOCTYPE[^>]*>/gi, '').trim();
      console.log(`  logo: ${nome} (inline)`);
      return svg.replace('<svg', '<svg class="logo-svg" aria-hidden="true"');
    }
    const tipo = nome.endsWith('.png') ? 'png' : nome.endsWith('.webp') ? 'webp' : 'jpeg';
    const b64 = fs.readFileSync(caminho).toString('base64');
    console.log(`  logo: ${nome} (data URI, ${(b64.length / 1365).toFixed(0)} KB)`);
    return `<img class="logo-img" src="data:image/${tipo};base64,${b64}" alt="">`;
  }
  console.log('  logo: nenhuma em src/logo.* — usando a marca de gradiente');
  return MARCA_PADRAO;
}
const logo = acharLogo();

const boot = {
  rows: lerJson('data/rows.json'),
  regras: lerJson('data/regras.json'),
  analise: lerJson('data/analise.json'),
  geradoEm: new Date().toISOString(),
};

/* </script> dentro do JSON encerraria a tag cedo demais. */
const json = JSON.stringify(boot).replace(/</g, '\\u003c');

const html = template
  .replace('__BOOT__', () => json)
  .replace('__APP__', () => app)
  .replace(/__LOGO__/g, () => logo);

fs.mkdirSync(path.join(raiz, 'dist'), { recursive: true });
fs.writeFileSync(path.join(raiz, 'dist', 'index.html'), html);

const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
console.log(`✓ dist/index.html — ${boot.rows.length} equipamentos, ${kb} KB`);
