import { bookmarkId } from './bookmark';
import { isNoteUrl } from './note-url';
import { listCardPins } from './pins';
import { readPinnedLinks } from './repository';
import { newTabKey, newTabUnifiedKey } from './side-panel';
import { safeUrl } from './validation';
import { searchOnlyKey } from './new-tab-layout';

export type PinPreview = { title: string; url: string } | { title: string; note: string };
const pageSize = 50;

// 固定リンクだけを許可した版では2つ目の記録がない。統合ピンを許可するまで何も返さない。
export function showNewTabPins(value: Record<string, unknown>) {
  return value[newTabKey] === true && value[newTabUnifiedKey] === true;
}
async function canShow(api: typeof chrome) {
  const saved = await api.storage.local.get([newTabKey, newTabUnifiedKey, searchOnlyKey]);
  return saved[searchOnlyKey] !== true && showNewTabPins(saved);
}

// 一覧のIDや内部URLを渡さずに、表示したメモをクリック時にも特定する。
// 並びが変わっても別のメモを開かず、サービスワーカーを再起動した場合も再照合できる。
async function token(url: string) {
  return (await bookmarkId('truefav:new-tab:note:' + url)).slice(4);
}

export async function newTabPins(api: typeof chrome, notes: boolean, start = 0) {
  const empty = { enabled: false, links: [] as PinPreview[] };
  if (!Number.isSafeInteger(start) || start < 0) return empty;
  if (!(await canShow(api))) return empty;
  const ids = await listCardPins();
  const links: PinPreview[] = [];
  let offset = start;
  // 読み込む一時データを抑え、削除・ゴミ箱・ファイルを除外してからページを区切る。
  while (offset < ids.length && links.length < pageSize) {
    const batch = ids.slice(offset, offset + pageSize - links.length);
    offset += batch.length;
    for (const { url, title } of await readPinnedLinks(batch)) {
      if (isNoteUrl(url)) {
        if (notes) links.push({ title, note: await token(url) });
        continue;
      }
      const href = safeUrl(url);
      if (href && !/(^|\.)(truefav|deleted)\.invalid\.?$/i.test(new URL(href).hostname))
        links.push({ title, url: href });
    }
  }
  if (!(await canShow(api))) return empty;
  return {
    enabled: true,
    links,
    ...(notes && offset < ids.length && { next: offset }),
  };
}

export async function pinnedNoteId(api: typeof chrome, code: unknown) {
  if (typeof code !== 'string' || !/^[0-9a-f]{64}$/.test(code)) return;
  if (!(await canShow(api))) return;
  const ids = await listCardPins();
  for (let start = 0; start < ids.length; start += pageSize) {
    const rows = await readPinnedLinks(ids.slice(start, start + pageSize));
    for (const { url } of rows) {
      if (!isNoteUrl(url) || (await token(url)) !== code) continue;
      const id = await bookmarkId(url);
      if ((await listCardPins()).includes(id) && (await canShow(api))) return id;
      return;
    }
  }
}
