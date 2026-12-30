// Resolves Traditional Chinese names for the bundled GeoNames cities through Wikidata (CC0).
// Usage: node fetch-city-names.mjs <output.json>
// Only public GeoNames ids are sent. Rerun it only when cities15000.txt changes.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const output = resolve(process.argv[2]);
const source = resolve(import.meta.dirname, '../../../app/src/main/assets/geonames/cities15000.txt');
const ids = readFileSync(source, 'utf8').split('\n').filter(Boolean).map((line) => line.split('\t'))
  .filter((f) => f[7] !== 'PPLX' && f[8] !== 'TW').map((f) => f[0]);
const names = existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : {};
const batches = [];
const todo = ids.filter((id) => !(id in names));
for (let i = 0; i < todo.length; i += 400) batches.push(todo.slice(i, i + 400));
const LANGS = ['zh-tw', 'zh-hant', 'zh-hk', 'zh', 'zh-hans', 'zh-cn'];

async function run(batch) {
  const query = `SELECT ?g ?l (LANG(?l) AS ?lang) WHERE { VALUES ?g { ${batch.map((id) => `"${id}"`).join(' ')} } ?i wdt:P1566 ?g ; rdfs:label ?l . FILTER(LANG(?l) IN (${LANGS.map((l) => `"${l}"`).join(',')})) }`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch('https://query.wikidata.org/sparql', {
      method: 'POST',
      headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'timeline-recap-geodata-build/1.0' },
      body: new URLSearchParams({ query }),
    });
    if (response.ok) {
      const rows = (await response.json()).results.bindings;
      for (const id of batch) names[id] = {};
      for (const row of rows) names[row.g.value][row.lang.value] ??= row.l.value;
      return;
    }
    await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
  }
  console.error('batch failed', batch[0]);
}
let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (next < batches.length) await run(batches[next++]); }));
writeFileSync(output, JSON.stringify(names));
const found = Object.values(names).filter((n) => Object.keys(n).length).length;
console.log(`${Object.keys(names).length}/${ids.length} looked up, ${found} have a Chinese name`);
