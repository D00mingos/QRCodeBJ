/* Consulta o Notion e grava data/rows.json.
   Uso: NOTION_TOKEN=... NOTION_DATA_SOURCE_ID=... node build/fetch-notion.mjs
   Sem token, o script avisa e mantém o snapshot que já está em data/rows.json,
   para que `npm run build` continue funcionando offline. */

import fs from 'node:fs';
import path from 'node:path';
import { buscarLinhas } from '../shared/notion.js';

const raiz = path.resolve(import.meta.dirname, '..');
const destino = path.join(raiz, 'data', 'rows.json');

const token = process.env.NOTION_TOKEN;
const dataSourceId = process.env.NOTION_DATA_SOURCE_ID;

if (!token || !dataSourceId) {
  console.warn('! NOTION_TOKEN ou NOTION_DATA_SOURCE_ID não definidos — mantendo o snapshot em data/rows.json.');
  process.exit(0);
}

const linhas = await buscarLinhas({ token, dataSourceId });
if (!linhas.length) {
  console.error('! O Notion devolveu zero linhas. Snapshot preservado por segurança.');
  process.exit(1);
}

fs.writeFileSync(destino, JSON.stringify(linhas, null, 1) + '\n');
console.log(`✓ ${linhas.length} equipamentos gravados em data/rows.json`);
