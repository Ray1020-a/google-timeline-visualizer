// Collects the recap page and only the files it needs from dist/ into site/, for GitHub Pages.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dist = resolve(import.meta.dirname, '../dist');
const site = resolve(import.meta.dirname, '../site');
if (!existsSync(join(dist, 'recap/index.html'))) throw new Error('Run "pnpm build" first.');
rmSync(site, { recursive: true, force: true });
mkdirSync(join(site, 'assets'), { recursive: true });

// Follow file names from the page through scripts, styles and workers.
const all = readdirSync(join(dist, 'assets'));
const needed = new Set();
const visit = (text) => {
  for (const name of all) {
    if (needed.has(name) || !text.includes(name)) continue;
    needed.add(name);
    visit(readFileSync(join(dist, 'assets', name), 'utf8'));
  }
};
visit(readFileSync(join(dist, 'recap/index.html'), 'utf8'));
for (const name of needed) cpSync(join(dist, 'assets', name), join(site, 'assets', name));

cpSync(join(dist, 'recap'), join(site, 'recap'), { recursive: true });
for (const name of ['icon.svg', 'third-party-notices.txt']) cpSync(join(dist, name), join(site, name));
writeFileSync(join(site, 'index.html'), `<!doctype html>
<html lang="zh-Hant-TW">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>時間軸回顧影片</title>
<meta http-equiv="refresh" content="0; url=./recap/">
<link rel="canonical" href="./recap/">
</head>
<body><p><a href="./recap/">前往時間軸回顧影片</a></p></body>
</html>
`);

const files = readdirSync(site, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
const banned = /googletagmanager|googlesyndication|adsbygoogle|google-adsense|ca-pub-|cloudflareinsights|cartocdn/;
for (const entry of files) {
  if (!/\.(html|js|css|json|txt)$/.test(entry.name)) continue;
  const path = join(entry.parentPath, entry.name);
  const hit = banned.exec(readFileSync(path, 'utf8'));
  if (hit) throw new Error(`${path} contains ${hit[0]}`);
}
console.log(`Recap site ready: ${files.length} files, ${needed.size} of ${all.length} build assets.`);
