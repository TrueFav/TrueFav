import {
  expiredInTrash,
  getSettings,
  listArticleIndexes,
  listLibraryRecords,
  listRevisitSites,
  updateTrash,
} from '../lib/client';
import { uiText } from '../lib/i18n';
import { applyLocalEdits, type LocalEdits } from '../lib/library-edits';
import { userErrorMessage } from '../lib/user-error';
import { toast } from './dialogs';
import { isDemo, library } from './library-state';

interface RefreshHooks {
  readPins(): Promise<boolean>;
  track(): void;
  render(): void;
  afterRefresh(): void;
}

// 一覧の読み込みと通知の重複を一か所で扱う。呼び出し側で登録した機能だけを、確定した一覧で動かす。
export function createLibraryRefresh({ readPins, track, render, afterRefresh }: RefreshHooks) {
  let refreshSequence = 0;
  let queuedRefresh: ReturnType<typeof setTimeout> | undefined;
  let queuedEdits: LocalEdits | undefined;
  let reading = false;

  function queueRefresh(edits?: LocalEdits) {
    if (queuedRefresh) {
      // 複数の通知が届いた場合は、同期や他タブでの変更も含めて読み直す。
      queuedEdits = undefined;
      return;
    }
    queuedEdits = edits;
    queuedRefresh = setTimeout(() => void refresh(), 120);
  }

  // 全件を読み込むときはカードと索引、設定をそろえてから表示に渡す。
  async function readLibrary(sequence: number) {
    const [items, lookup, preferences, sites] = await Promise.all([
      listLibraryRecords(),
      listArticleIndexes(),
      getSettings(),
      listRevisitSites(),
      readPins(),
    ]);

    if (sequence !== refreshSequence) return false;

    // ゴミ箱の期限切れを先に反映する。処理中に次の読み込みが始まった場合はそちらに任せる。
    const expired = items.filter((p) => expiredInTrash(p));
    if (expired.length) {
      await updateTrash(expired, 'expire');
      if (sequence !== refreshSequence) return false;
    }

    // 一覧とゴミ箱を分け、検索用の索引からも非表示のカードを外す。
    library.posts = items.filter((item) => !item.deletedAt && !item.trashedAt);
    library.trash = items.filter((item) => item.trashedAt && !item.deletedAt && !expiredInTrash(item));

    for (const item of items) if (item.trashedAt || item.deletedAt) lookup.delete(item.id);
    library.indexes = lookup;

    library.settings = preferences;
    library.revisitSites = sites;

    return true;
  }

  // 端末データの読み込みが重なったときは、最後に要求した結果だけを反映する。
  async function refresh() {
    if (isDemo) return;

    // 同じ画面で保存したとき、変更通知の直後に編集画面からも再読み込みが来る。
    // ここまでの変更は今回の読み込みに含まれるので、通知側の重複を取り消す。
    const edits = queuedEdits;
    queuedEdits = undefined;
    clearTimeout(queuedRefresh);
    queuedRefresh = undefined;
    const sequence = ++refreshSequence;
    try {
      // 編集前の版を照合でき、ほかの通知や取得処理と重ならなかったときだけ差し替える。
      const updated =
        edits && !library.loadFailed && !reading && !library.trash.some((item) => expiredInTrash(item))
          ? applyLocalEdits(library.posts, edits)
          : undefined;
      if (updated) {
        library.posts = updated;
      } else {
        reading = true;
        if (!(await readLibrary(sequence))) return;
      }
      track();

      // 同じ検索語でも、取り込んだ記事本文が変わっているかもしれない。
      library.searched = '';
      library.loadFailed = false;
      render();

      afterRefresh();
    } catch (error) {
      if (sequence !== refreshSequence) return;

      library.loadFailed = true;
      render();
      toast(
        userErrorMessage(error, uiText('データを読み込めませんでした', 'Couldn’t load your library')),
        true,
      );
    } finally {
      if (sequence === refreshSequence) reading = false;
    }
  }

  return { refresh, queueRefresh };
}
