// Packs dist/web into the zip that Stalwart installs as a Web Application.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { zipSync, strToU8 } from 'fflate';

const root = 'dist/web';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const files = {
  'stalwart-app.json': strToU8(
    JSON.stringify({ id: 'mobileconfig', version, minServerVersion: '1.4.0' }),
  ),
};

for (const entry of readdirSync(root, { recursive: true })) {
  const path = join(root, entry);
  if (statSync(path).isFile()) {
    files[relative(root, path).split(sep).join('/')] = readFileSync(path);
  }
}

for (const required of ['index.html', 'oauth-client.json', 'sw.js']) {
  if (!files[required]) throw new Error(`missing ${required} in ${root}`);
}
const html = Buffer.from(files['index.html']).toString();
for (const marker of ['<base href="/"', '<meta name="oauth-client-id" content=""', '<meta name="oauth-scopes" content=""']) {
  if (!html.includes(marker)) throw new Error(`index.html lost the rewritable string ${marker}`);
}

writeFileSync('dist/app.zip', zipSync(files, { level: 9 }));
console.log(`dist/app.zip (${Object.keys(files).length} files, version ${version})`);
