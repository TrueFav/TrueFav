import { uiText } from './i18n';
import { UserError } from './user-error';

const MAX_PAGE = 64 * 1024;
const MAX_LINE = 8 * 1024 * 1024; // backup.ts の JSONL 1行の上限
const MAX_ROWS = 32; // readBackupBatch の1回分
const opening = /^<pre hidden data-hash="([A-Za-z0-9+/]{43}=)">/;

// 大きなHTMLも固定サイズで読み、改行のない入力は行ごとの上限で打ち切る。
// UTF-8 の途中や CR と LF の間で読み取りが分かれても、元の行を復元する。
function lineReader(file: Blob) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let offset = 0;
  let pending = '';
  return async (limit: number) => {
    const parts: string[] = [];
    let length = 0;
    for (;;) {
      const end = pending.indexOf('\n');
      const piece = end < 0 ? pending : pending.slice(0, end);
      length += piece.length;
      if (length > limit) throw new Error();
      if (piece) parts.push(piece);

      if (end >= 0 || offset >= file.size) {
        pending = end < 0 ? '' : pending.slice(end + 1);
        if (end < 0 && !length) return;
        const line = parts.join('');
        return line.endsWith('\r') ? line.slice(0, -1) : line;
      }

      const bytes = await file.slice(offset, offset + 256 * 1024).arrayBuffer();
      offset += bytes.byteLength;
      pending = decoder.decode(bytes, { stream: offset < file.size });
    }
  };
}

// 表示部分は文字列のまま読み飛ばす。表示言語や閲覧用スクリプトの版には依存しない。
async function skipViewer(read: ReturnType<typeof lineReader>) {
  let page = '';
  for (;;) {
    const line = await read(MAX_PAGE - page.length);
    if (line === undefined) throw new Error();
    if (line === '<div hidden id="data">') break;
    page += line + '\n';
  }
  if (
    !page.startsWith('<!doctype html>\n<html lang="') ||
    !page.includes('<title>TrueFav · ') ||
    !page.includes('<button id="save-backup"') ||
    !page.endsWith('</script>\n') ||
    page.includes('<pre hidden data-hash=')
  )
    throw new Error();
}

function decodeRow(line: string) {
  // 書き出し時の2種類だけを逆順で1回ずつ戻す。メモに書いた &lt; などはそのまま残す。
  if (!line || /<|&(?!lt;|amp;)/.test(line)) throw new Error();
  const text = line.replaceAll('&lt;', '<').replaceAll('&amp;', '&');
  if (text.length > MAX_LINE) throw new Error();
  return text;
}

// HTMLの構造と各ブロックの検査値を確認する。JSONL全体の検査・確認・書き込みは restoreBackup に任せる。
export async function extractOfflineBackup(file: Blob): Promise<Blob> {
  try {
    const read = lineReader(file);
    await skipViewer(read);

    const blocks: Blob[] = [];
    let ended = false;
    while (!ended) {
      // 「&」は「&amp;」の5文字になる。先頭行だけ開始タグの分も含める。
      let line = await read(MAX_LINE * 5 + 128);
      const match = line?.match(opening);
      if (!match || !line) throw new Error();
      line = line.slice(match[0].length);

      const rows: Blob[] = [];
      while (line !== '</pre>') {
        const text = decodeRow(line);
        if (!blocks.length) {
          const header = JSON.parse(text);
          if (
            header.app !== 'TrueFav' ||
            header.format !== 'library' ||
            header.version !== 1 ||
            Object.hasOwn(header, 'mcp')
          )
            throw new Error();
        } else if (!rows.length && text.startsWith('{"end":true,')) {
          ended = true;
        } else if (!text.startsWith('{"post":')) throw new Error();

        rows.push(new Blob([text, '\n']));
        const last = !blocks.length || ended || rows.length === MAX_ROWS;
        line = await read(last ? 7 : MAX_LINE * 5 + 1);
        if (line === undefined || (last && line !== '</pre>')) throw new Error();
      }

      const block = new Blob(rows);
      const hash = await crypto.subtle.digest('SHA-256', await block.arrayBuffer());
      if (!rows.length || btoa(String.fromCharCode(...new Uint8Array(hash))) !== match[1]) throw new Error();
      blocks.push(block);
    }

    for (const tag of ['</div>', '</body>', '</html>']) {
      if ((await read(tag.length + 1)) !== tag) throw new Error();
    }
    if ((await read(0)) !== undefined) throw new Error();
    return new Blob(blocks, { type: 'application/x-ndjson' });
  } catch {
    throw new UserError(
      uiText('バックアップが破損しているか、対応していない形式です。', 'Damaged or unsupported backup.'),
    );
  }
}
