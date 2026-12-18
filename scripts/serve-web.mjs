// この端末だけで Web 版を試すためのサーバー。待ち受けは 127.0.0.1 に限定する。

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
const root = new URL('../web-dist/', import.meta.url);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

const port = Number(process.env.PORT || 4173);
const origin = 'http://127.0.0.1:' + port;
await readFile(new URL('index.html', root));

createServer(async (req, res) => {
  try {
    if (req.headers.host !== '127.0.0.1:' + port || !['GET', 'HEAD'].includes(req.method)) throw Error();

    // 公開サイトと同じディレクトリURLで開けるようにし、配信するファイルを明示する。
    const name = new URL(req.url, origin).pathname.slice(1);
    const path = name.endsWith('/') ? name + 'index.html' : name || 'index.html';
    const page = [
      'about/index.html',
      'about/style.css',
      'about/preview.png',
      'guide/index.html',
      'guide/style.css',
      'guide/save.png',
      'guide/search.png',
      'guide/sync.png',
    ].includes(path);
    const type = mime[extname(path)];
    if (!type || (!page && !/^(?:(?:assets|icons)\/)?[\w-]+\.[\w]+$/.test(path))) throw Error();

    const body = await readFile(new URL(path, root));
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404);
    res.end();
  }
}).listen(port, '127.0.0.1', () => console.log(origin + '/'));
