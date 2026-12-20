import { uiText } from './i18n';
import { IMPORT_CHAR_LIMIT } from './transfer';
import { UserError } from './user-error';

// ENEXは添付を含むと数百MBになる。本文とメタデータだけを保持して、
// CDATAのノート本文やコメントに現れる <data> は書き換えない。
function tooLarge() {
  return new UserError(
    uiText(
      '1回に取り込めるのは添付を除いて2,500万文字までです。分けて書き出してください。',
      'Import up to 25 million characters excluding attachments. Export smaller files and try again.',
    ),
  );
}

export async function readMigrationText(file: Blob, enex: boolean) {
  if (file.size > (enex ? 2 * 1024 ** 3 : 100_000_000)) throw tooLarge();
  const reader = file
    .stream()
    .pipeThrough(new TextDecoderStream('utf-8', { fatal: true }))
    .getReader();
  const parts: string[] = [];
  let total = 0;
  let tail = '';
  let end = '';
  let binary = false;

  function append(s: string) {
    if (!s) return;
    total += s.length;
    if (total > IMPORT_CHAR_LIMIT) throw tooLarge();
    parts.push(s);
  }

  // 読み込みの境目にある開始・終了記号だけは次のブロックに持ち越す。
  const opening = /<!\[CDATA\[|<!--|<\?|<data(?=[\s>])/g;
  function readBlock(chunk: string, last: boolean) {
    const text = tail + chunk;
    tail = '';
    let cursor = 0;
    while (cursor < text.length) {
      if (binary) {
        const stop = text.indexOf('<', cursor);
        const data = text.slice(cursor, stop < 0 ? undefined : stop);
        if (/[^A-Za-z0-9+/=\t\n\r ]/.test(data)) throw new SyntaxError();
        if (stop < 0) return;
        if (!last && text.length - stop < 8) {
          tail = text.slice(stop);
          return;
        }
        if (!/^<\/data[\s>]/.test(text.slice(stop, stop + 8))) throw new SyntaxError();
        binary = false;
        cursor = stop;
      }
      if (end) {
        const at = text.indexOf(end, cursor);
        if (at < 0) {
          const cut = Math.max(cursor, text.length - end.length + 1);
          append(text.slice(cursor, cut));
          tail = text.slice(cut);
          return;
        }
        append(text.slice(cursor, at + end.length));
        cursor = at + end.length;
        end = '';
        continue;
      }
      opening.lastIndex = cursor;
      const match = opening.exec(text);
      if (!match) {
        const cut = last ? text.length : Math.max(cursor, text.length - 9);
        append(text.slice(cursor, cut));
        tail = text.slice(cut);
        return;
      }
      append(text.slice(cursor, match.index));
      if (match[0] === '<data') {
        const at = text.indexOf('>', match.index);
        if (at < 0) {
          if (last || text.length - match.index > 1024) throw new SyntaxError();
          tail = text.slice(match.index);
          return;
        }
        const start = text.slice(match.index, at + 1);
        append(start);
        binary = /^<data\s+encoding\s*=\s*(?:"base64"|'base64')\s*>$/.test(start);
        cursor = at + 1;
      } else {
        append(match[0]);
        end = match[0] === '<!--' ? '-->' : match[0] === '<?' ? '?>' : ']]>';
        cursor = opening.lastIndex;
      }
    }
  }
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (enex) readBlock(value, false);
      else append(value);
    }
    if (enex) {
      readBlock('', true);
      if (end || binary) throw new SyntaxError();
    }
    return parts.join('');
  } finally {
    await reader.cancel().catch(() => {});
  }
}
