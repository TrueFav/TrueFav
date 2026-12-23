import type { Remote } from 'remotestoragejs/release/types/remote';
import { deadline } from '../integrations/cloud/adapter';
import { drivePostIds, useListedDriveId } from './drive-pagination';
import { uiText } from './i18n';
import { checkPack, type FileStamp, maxPackBytes, packName, singleName } from './packed-format';
import { CYCLE_TIMEOUT } from './sync-transport';

const folder = '/truefav/posts/';
export class ListingChanged extends Error {}
const message = () =>
  uiText(
    'まとめて同期のデータを確認できませんでした。同期をやり直してください。',
    'Couldn’t verify grouped cards. Try syncing again.',
  );

// 通信断や競合の後に古い要求が動き続けたまま、次の転送を始めない。
export async function inBatches<T>(items: T[], run: (item: T) => Promise<void>, width = 4) {
  for (let offset = 0; offset < items.length; offset += width) {
    const results = await Promise.allSettled(items.slice(offset, offset + width).map(run));
    const failure = results.find((r) => r.status === 'rejected');
    if (failure) throw failure.reason;
  }
}

export class PackTransfer {
  constructor(
    private remote: Remote,
    private drive: boolean,
    private alive: () => void,
  ) {}

  async list() {
    this.alive();
    const result = await deadline(this.remote.get(folder), CYCLE_TIMEOUT, message());
    this.alive();
    const files = new Map<string, FileStamp>();
    if (result.statusCode === 404) return files;
    const items = result.body;
    checkPack(result.statusCode === 200 && items && typeof items === 'object' && !Array.isArray(items));
    const ids = this.drive && drivePostIds(items);
    for (const [name, info] of Object.entries(items)) {
      if (name.endsWith('/')) continue;
      checkPack(packName.test(name) || singleName.test(name));
      const revision = info?.ETag;
      checkPack(typeof revision === 'string' && revision);
      if (info['Content-Length'] != null) checkPack(Number(info['Content-Length']) <= maxPackBytes);
      const file = ids ? ids.get('/remotestorage' + folder + name) : undefined;
      if (this.drive) checkPack(file);
      files.set(name, { revision, file });
    }
    return files;
  }

  async read(name: string, stamp: FileStamp) {
    this.alive();
    if (this.drive) useListedDriveId(this.remote, folder + name, stamp.file);
    const result = await deadline(this.remote.get(folder + name), CYCLE_TIMEOUT, message());
    this.alive();
    if (result.statusCode === 404 || (result.statusCode === 200 && result.revision !== stamp.revision))
      throw new ListingChanged();
    checkPack(result.statusCode === 200 && result.body);
    return result.body;
  }

  // 一覧で見た版に限って上書きする。新規作成は Drive の作成予約と
  // Dropbox の strict_conflict を通常のカードと共有する。
  async write(name: string, text: string, previous?: FileStamp, verifying?: () => void) {
    this.alive();
    if (this.drive) useListedDriveId(this.remote, folder + name, previous?.file);
    const condition = previous ? { ifMatch: previous.revision } : { ifNoneMatch: '*' };
    const result = await deadline(
      this.remote.put(folder + name, text, 'application/json', condition),
      CYCLE_TIMEOUT,
      message(),
    );
    this.alive();
    if (result.statusCode === 412) throw new ListingChanged();
    checkPack((result.statusCode === 200 || result.statusCode === 201) && result.revision);
    const cache = (this.remote as { _fileIdCache?: { get(path: string): unknown } })._fileIdCache;
    const file = previous?.file ?? (this.drive ? cache?.get('/remotestorage' + folder + name) : undefined);
    if (this.drive) checkPack(typeof file === 'string' && file);
    const stamp = { revision: result.revision, file: typeof file === 'string' ? file : undefined };
    verifying?.();
    const saved = await this.read(name, stamp);
    // 保存成功の応答だけで同期待ちを消さず、保存先から読み直した内容も照合する。
    checkPack(JSON.stringify(typeof saved === 'string' ? JSON.parse(saved) : saved) === text);
    return stamp;
  }
}
