import { UserError } from './user-error';
import { uiText } from './i18n';

// 形式に関係なく、改名されたバックアップも判別する。ファイル名や本文中の単語だけでは除外しない。
export const FILE_INPUT_LIMIT = 100 * 1024 * 1024;
const headerBytes = 4096;
const maxSyncRecord = 8 * 1024 * 1024;

function trueFavCsv(header: string) {
  const names = new Set(header.split(',').map((name) => name.trim().replace(/^"|"$/g, '')));
  return ['tweet_id', 'user_screen_name', 'saved_at', 'updated_at', 'tags_json', 'media_json'].every((key) =>
    names.has(key),
  );
}

function trueFavJson(text: string) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return false;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  // 受信ファイルは改名やコピーをしても、承認前の依頼やメモを含んでいる。
  if (data.format === 'truefav-inbox' && data.version === 1)
    return typeof data.key === 'string' && typeof data.tag === 'string';
  if (data.app === 'TrueFav' && data.version === 1)
    return data.format === 'library' || Array.isArray(data.posts);

  // 記事本文とカードは、同期先ではそれぞれ独立した JSON になっている。
  const bookmark = typeof data.id === 'string' && /^web-[a-f0-9]{64}$/.test(data.id);
  if (typeof data.updatedAt !== 'string') return false;
  if (bookmark && data.format === 1)
    return data.digest === null || (typeof data.gzip === 'string' && /^[a-f0-9]{64}$/.test(data.digest));

  const post = data.kind === 'post' && typeof data.id === 'string' && /^\d{1,30}$/.test(data.id);
  return (
    (post || (data.kind === 'bookmark' && bookmark)) &&
    typeof data.savedAt === 'string' &&
    typeof data.url === 'string' &&
    Array.isArray(data.tags)
  );
}

async function trueFavData(file: Blob) {
  const head = (await file.slice(0, headerBytes).text()).trimStart();
  const line = head.split(/[\r\n]/, 1)[0];
  if (!head.startsWith('{')) return trueFavCsv(line);

  // JSONL は最初の1行だけで判定できる。MCP用の出力も同じ形式。
  if (trueFavJson(line)) return true;
  // 大きな JSON は書き出し時の先頭4項目だけを見る。内側のオブジェクトは対象外。
  if (
    /^\{\s*"app"\s*:\s*"TrueFav"\s*,\s*"version"\s*:\s*1\s*,\s*"exportedAt"\s*:\s*"[^"]+"\s*,\s*"posts"\s*:\s*\[/.test(
      head,
    )
  )
    return true;
  if (file.size > maxSyncRecord) return false;
  return trueFavJson(file.size <= headerBytes ? head : await file.text());
}

export async function checkLocalFileFormat(file: Blob) {
  if (await trueFavData(file))
    throw new UserError(
      uiText(
        'TrueFavのバックアップ・MCP用データ・同期記録はファイルとして追加できません。',
        'TrueFav backups, MCP exports and sync records cannot be added as files.',
      ),
    );
}
