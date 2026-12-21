import { build } from 'esbuild';
import { companionId } from '../src/lib/launcher-protocol.ts';
import { mkdir, copyFile, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
// ストアが発行した公開鍵で、展開した開発版でも同じ送信元IDを検証する。
const key =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtjaMspq1Go/Zv4kv0MALytpNVNqY67/tWdlgYIoj9LkaQ9yEZ8CNnb9Ma5/ZHBl4H/vHXWIzgq73/zgP8wCk4ns/NhQuv6Jwe9huoIdS/QRty7RIPbCePc/tkw21auYRhArvH6+0M1FO2aGoWmSf0x3NnNU74Oa5mSnmjjJXXspK8jGDFDW+6tEK9VCUN7dKkgvdwBvll6z4PNrUBcSlPrNIR2b0zM2Jl9zA8asuuQTYeLbPUVg5b4gweb7WTb6CzgGx14cP/cENh/sqarx3BJiJYSi2kg6kTLH3KjkVHylA/Nn5SzIWXMjZnFZH0ExLaN5AfNs7VefFTJL4vwQhjQIDAQAB';
const id = createHash('sha256')
  .update(Buffer.from(key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (c) => 'abcdefghijklmnop'[parseInt(c, 16)]);
const base = JSON.parse(await readFile('public/manifest.json', 'utf8'));
if (id !== companionId) throw Error('Check the companion ID');
// 本体の更新では専用拡張のバージョンを変えない。
const release = JSON.parse(await readFile('scripts/new-tab.json', 'utf8'));
const out = 'dist-new-tab';
await mkdir(out, { recursive: true });
const manifest = {
  manifest_version: 3,
  version: release.version,
  name: release.name,
  default_locale: 'ja',
  description: '__MSG_summary__',
  minimum_chrome_version: '116',
  key,
  externally_connectable: { ids: ['chjbmbmflcfhjdnaanlibjfdmbakmbbj', 'fccbmenenimjnpoimmbdpjmdbelmikeo'] },
  chrome_url_overrides: { newtab: 'new-tab.html' },
  content_security_policy: {
    extension_pages:
      "default-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
  },
  icons: base.icons,
};
for (const lang of ['ja', 'en', 'ko', 'zh_CN', 'zh_TW']) {
  const message = release.descriptions[lang];
  if (!message || message.length > 132) throw Error('Check the new tab description: ' + lang);
  const dir = out + '/_locales/' + lang;
  await mkdir(dir, { recursive: true });
  await writeFile(dir + '/messages.json', JSON.stringify({ summary: { message } }, null, 2) + '\n');
}
await copyFile('LICENSE.txt', out + '/LICENSE.txt');
await mkdir(out + '/icons', { recursive: true });
for (const file of Object.values(manifest.icons)) await copyFile('public/' + file, out + '/' + file);
await writeFile(out + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
await writeFile(
  out + '/new-tab.html',
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>TrueFav</title><link rel="stylesheet" href="new-tab.css"><script defer src="new-tab.js"></script></head><body><main></main></body></html>',
);
await build({
  entryPoints: ['src/ui/new-tab.ts'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'chrome116',
  outfile: out + '/new-tab.js',
});
