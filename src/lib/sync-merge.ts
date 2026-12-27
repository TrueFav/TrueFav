import { localFileUrl, mergedDate, preferRemote } from './library-record';
import { readDaily, sameDaily } from './daily-fields';
import { youtubeVideoId } from './social';
import type { Bookmark, DailyFields, Favorite, NoteLink } from './types';
import { canKeepPageImage } from './validation';
import { isSocialThumbnailPage } from './page-image';

// ここでは比較結果だけを返す。書き込みと通知は repository-merge.ts が順に行う。
// 旧版では未指定、利用者が外したときは空文字になる欄をメモとは独立して比較する。
const bookmarkChoices = ['youtubeChannel', 'pageImage'] as const;
type BookmarkChoice = (typeof bookmarkChoices)[number];

export interface MemoBase extends Pick<Bookmark, BookmarkChoice> {
  memo: string;
  noteLinks?: NoteLink[];
  daily?: DailyFields;
  updatedAt: string;
  // 旧版の同期待ちデータには比較用のタグがない。
  tags?: string[];
}

export function memoBase(item: Favorite): MemoBase {
  const base: MemoBase = { memo: item.memo ?? '', updatedAt: item.updatedAt, tags: [...item.tags] };
  if (item.noteLinks) base.noteLinks = item.noteLinks.map((link) => ({ ...link }));
  if (item.daily) base.daily = { ...item.daily };
  if (item.kind === 'bookmark') {
    for (const field of bookmarkChoices) if (item[field] !== undefined) base[field] = item[field];
  }
  return base;
}

export interface PendingMemoConflict {
  id: string;
  localMemo: string;
  remoteMemo: string;
  remoteNoteLinks?: NoteLink[];
  remoteDaily?: DailyFields;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  remoteYoutubeChannel?: string;
  remotePageImage?: string;
}

// 比較画面の選択を維持する条件と、同期担当が確定を受け入れる条件をそろえる。
// 本文・時刻が同じでも、参照先や日付の指定が変わっていれば選び直す。
export function sameMemoConflict(a: PendingMemoConflict, b: PendingMemoConflict) {
  return (
    a.id === b.id &&
    a.localUpdatedAt === b.localUpdatedAt &&
    a.remoteUpdatedAt === b.remoteUpdatedAt &&
    a.localMemo === b.localMemo &&
    a.remoteMemo === b.remoteMemo &&
    a.remoteYoutubeChannel === b.remoteYoutubeChannel &&
    a.remotePageImage === b.remotePageImage &&
    sameLinks(a.remoteNoteLinks, b.remoteNoteLinks) &&
    sameDaily(a.remoteDaily, b.remoteDaily)
  );
}

// compare は通常のカード全体の比較に進む。keep はこの端末の変更を残し、受信をここで終える。
type MemoDecision =
  | { kind: 'compare' }
  | { kind: 'keep' }
  | { kind: 'verify' }
  | { kind: 'conflict'; conflict: PendingMemoConflict; tagUpdate?: Favorite }
  | { kind: 'merge'; merged: Favorite; received: MemoBase };

export function canMergeMemos(local: Favorite, remote: Favorite) {
  if (local.deletedAt || local.trashedAt || remote.deletedAt || remote.trashedAt) return false;
  // オフラインの2台で同じ日のメモを初めて作ると保存日時は異なる。片方を黙って上書きしない。
  if (local.daily?.journal && local.daily.journal === remote.daily?.journal && local.id === remote.id)
    return true;
  // 完全削除後に保存し直した同じURLへ、以前の参照先や投稿者、画像の指定を移さない。
  if (local.savedAt !== remote.savedAt && (local.noteLinks || remote.noteLinks)) return false;
  if (
    local.kind === 'bookmark' &&
    local.savedAt !== remote.savedAt &&
    (youtubeVideoId(local.url) ||
      local.pageImage !== undefined ||
      (remote.kind === 'bookmark' && remote.pageImage !== undefined))
  )
    return false;
  return true;
}

// 編集前・手元・保存先の三つを比較する。時刻だけで判断すると、まだ届いていなかった
// 別端末のメモを新しい下書きで消してしまう。
export function comparePendingMemo(
  local: Favorite,
  remote: Favorite,
  base: MemoBase,
  unverified?: MemoBase,
): MemoDecision {
  // キャッシュが送信内容と一致しても、保存先には別の版が届いている可能性がある。
  // 直接確認するまでは編集前のメモを残し、通信が切れても自分の送信分だけは識別する。
  const received = memoBase(remote);
  if (
    unverified?.updatedAt === remote.updatedAt &&
    unverified.memo === received.memo &&
    sameLinks(unverified.noteLinks, received.noteLinks) &&
    sameDaily(unverified.daily, received.daily) &&
    (!unverified.tags || JSON.stringify(unverified.tags) === JSON.stringify(received.tags)) &&
    bookmarkChoices.every((field) => unverified[field] === received[field])
  ) {
    // 送信後に追記していたら、次の送信で手がかりを置き換える前に前回分を確認する。
    return local.updatedAt > remote.updatedAt ? { kind: 'verify' } : { kind: 'compare' };
  }

  const localMemo = local.memo ?? '';
  const remoteMemo = received.memo;
  const removed = removedBaseTags(local, remote, base);
  let preferred: Favorite;
  let tagOnly = false;
  if (localMemo === remoteMemo) {
    if (remote.updatedAt <= base.updatedAt) return { kind: 'compare' };
    const opposite = oppositeChoices(local, remote, base);
    preferred = opposite ?? (preferRemote(remote, local) ? remote : local);
    tagOnly = !opposite && !videoCoverCleared(local, received, base);
  } else if (localMemo !== base.memo && remoteMemo !== base.memo) {
    // メモの選択を待つ間もタグを使う機能がある。メモは保留したまま解除だけ先に反映する。
    const current = retainTagRemovals(local, removed);
    const tagUpdate = current !== local ? { ...current, updatedAt: mergedDate(local, received) } : undefined;
    const conflict = {
      id: local.id,
      localMemo,
      remoteMemo,
      ...(received.noteLinks && { remoteNoteLinks: received.noteLinks }),
      ...(received.daily && { remoteDaily: received.daily }),
      localUpdatedAt: tagUpdate?.updatedAt ?? local.updatedAt,
      remoteUpdatedAt: remote.updatedAt,
      ...(received.youtubeChannel !== undefined && { remoteYoutubeChannel: received.youtubeChannel }),
      ...(received.pageImage !== undefined && { remotePageImage: received.pageImage }),
    };
    return { kind: 'conflict', conflict, tagUpdate };
  } else if (remoteMemo === base.memo && remote.updatedAt <= base.updatedAt) {
    // 保存先が編集前のままなら、この端末の変更をそのまま送れる。
    // 編集前と同じ版でも、旧版の端末が読み落とした指定は照合する。
    if (remote.updatedAt === base.updatedAt && retainBookmarkChoices(local, remote) !== local)
      return { kind: 'compare' };
    return { kind: 'keep' };
  } else {
    // 例えば手元でタイトル、別端末でメモを編集したときは両方を残す。
    preferred = localMemo !== base.memo ? remote : local;
  }
  let item = retainTagRemovals(preferred, removed);
  if (tagOnly && item === preferred) return { kind: 'compare' };
  const memo = localMemo !== base.memo ? localMemo : remoteMemo;
  if (
    item.kind === 'bookmark' &&
    local.kind === 'bookmark' &&
    !item.file &&
    item.url.startsWith(localFileUrl) &&
    item.url === local.url &&
    local.file
  )
    item = { ...item, file: local.file };
  return { kind: 'merge', merged: mergedMemo(item, memo, local, received, base), received };
}

// 旧版で編集したカードから抜けた指定だけを補う。空文字は利用者による解除なので補わない。
// 完全削除後に同じURLを保存し直すとIDは同じになるため、初回保存日時も照合する。
export function retainBookmarkChoices(item: Favorite, other: Favorite): Favorite {
  if (item.deletedAt || other.deletedAt || item.url !== other.url || item.savedAt !== other.savedAt)
    return item;
  // 投稿にもメモがある。本文を編集した旧版には、以前のリンク先を推測で補わない。
  let repaired = item;
  // 日誌の識別日は不変。あとで読む等の解除可能な指定は古い版から復活させない。
  if (!item.daily?.journal && other.daily?.journal)
    repaired = { ...item, daily: { ...item.daily, journal: other.daily.journal } };
  if (
    item.kind === other.kind &&
    item.id === other.id &&
    !item.trashedAt &&
    !other.trashedAt &&
    item.memo &&
    item.memo === other.memo &&
    !item.noteLinks &&
    other.noteLinks
  )
    repaired = { ...repaired, noteLinks: other.noteLinks };
  if (item.kind !== 'bookmark' || other.kind !== 'bookmark') return repaired;
  // 旧版でYouTubeのチャンネルとサムネイルがともに抜けている場合は一度に補う。
  for (const field of bookmarkChoices) {
    if (field === 'pageImage' && !canKeepPageImage(item)) continue;
    if (item[field] === undefined && other[field] !== undefined)
      repaired = { ...repaired, [field]: other[field] };
  }
  return repaired;
}

function sameLinks(a?: NoteLink[], b?: NoteLink[]) {
  if (!a || !b) return a === b;
  return (
    a.length === b.length &&
    a.every(({ kind, target, id, followTitle }, index) => {
      const link = b[index];
      return (
        kind === link.kind && target === link.target && id === link.id && followTitle === link.followTitle
      );
    })
  );
}

// 同じカードを一方で「あとで見る」に入れ、別端末で日付だけ指定した場合は両方を残す。
// 片方だけが解除した指定は復活させず、同じ欄を両端で変更した場合だけ更新日時で決める。
function mergedDaily(local: Favorite, remote: MemoBase, base: MemoBase) {
  const choice = (key: 'later' | 'remind' | 'resume') => {
    const here = local.daily?.[key];
    const there = remote.daily?.[key];
    if (here === there || there === base.daily?.[key]) return here;
    if (here === base.daily?.[key]) return there;
    if (local.updatedAt === remote.updatedAt) return (here ?? '') < (there ?? '') ? here : there;
    return local.updatedAt > remote.updatedAt ? here : there;
  };
  return readDaily(
    {
      journal: local.daily?.journal ?? remote.daily?.journal,
      later: choice('later'),
      remind: choice('remind'),
      resume: choice('resume'),
    },
    true,
  );
}

// 本文は同じまま、一方の端末だけでリンク先が変わった場合はその指定を残す。
function changedLinks(local: Favorite, remote: Pick<Favorite, 'noteLinks'>, base: MemoBase) {
  const changedHere = !!local.noteLinks && !sameLinks(local.noteLinks, base.noteLinks);
  const changedThere = !!remote.noteLinks && !sameLinks(remote.noteLinks, base.noteLinks);
  if (changedHere !== changedThere) return changedHere ? local : remote;
}

export function mergedMemo(
  item: Favorite,
  memo: string,
  local: Favorite,
  remote: MemoBase,
  base?: MemoBase,
  mode: 'auto' | 'manual' = 'auto',
) {
  const merged = { ...item, updatedAt: mergedDate(local, remote, mode) };
  if (memo) merged.memo = memo;
  else delete merged.memo;
  if (base && (local.daily || remote.daily || base.daily)) {
    const daily = mergedDaily(local, remote, base);
    if (daily) merged.daily = daily;
    else delete merged.daily;
  }

  // タイトルなどを採った側のメモとは限らない。手動選択でも本文と参照先は一組で扱う。
  if (base || memo !== item.memo) {
    const here = memo === local.memo ? local.noteLinks : undefined;
    const there = memo === remote.memo ? remote.noteLinks : undefined;
    const links =
      here && there && base ? (changedLinks(local, remote, base) ?? item).noteLinks : (here ?? there);
    if (memo && links) merged.noteLinks = links;
    else delete merged.noteLinks;
  }

  if (base && local.kind === 'bookmark' && merged.kind === 'bookmark' && merged.url === local.url) {
    for (const field of bookmarkChoices) {
      if (field === 'pageImage' && !canKeepPageImage(merged)) continue;
      const choice = mergedChoice(field, local, remote, base);
      if (choice !== undefined) merged[field] = choice;
    }
  }
  return merged;
}

// 未設定だった動画を一方の端末で自動補完し、もう一方で明示的に外した場合、
// 補完の時刻が後でも解除を優先する。解除後に選び直した場合には適用しない。
function videoCoverCleared(local: Favorite, remote: MemoBase, base: MemoBase) {
  return (
    local.kind === 'bookmark' &&
    base.pageImage === undefined &&
    local.pageImage !== undefined &&
    remote.pageImage !== undefined &&
    (local.pageImage === '') !== (remote.pageImage === '') &&
    isSocialThumbnailPage(local.url)
  );
}

// メモをどちらから取るかと投稿者・共有画像の変更は別々に判定する。
function mergedChoice(field: BookmarkChoice, local: Bookmark, remote: MemoBase, base: MemoBase) {
  const here = local[field];
  const there = remote[field];
  if (there === undefined || here === there) return here;
  if (here === undefined || here === base[field]) return there;
  if (there === base[field]) return here;
  if (field === 'pageImage' && videoCoverCleared(local, remote, base)) return '';

  // 両端で別々に変更した場合は新しい指定を優先し、同時刻なら端末によらず同じ値にそろえる。
  if (local.updatedAt === remote.updatedAt) return here < there ? here : there;
  return local.updatedAt > remote.updatedAt ? here : there;
}

// 片方の端末で外した共有タグを、もう片方でメモを保存したときに復活させない。
// 編集前に両端末が持っていたタグだけを対象にし、新しいタグの和集合は作らない。
function removedBaseTags(local: Favorite, remote: Favorite, base: MemoBase) {
  const previous = base.tags;
  if (!previous?.length || remote.updatedAt <= base.updatedAt || local.savedAt !== remote.savedAt) return [];
  return previous.filter((tag) => !local.tags.includes(tag) || !remote.tags.includes(tag));
}

function retainTagRemovals(item: Favorite, removed: string[]): Favorite {
  if (!removed.length) return item;
  const tags = item.tags.filter((tag) => !removed.includes(tag));
  return tags.length === item.tags.length ? item : { ...item, tags };
}

// 一方でリンクや画像、チャンネルを変更し、もう一方でタグを変更している場合がある。
// 片側だけが指定を変えたときは、反対側のカードに新しい指定を反映する。
function oppositeChoices(local: Favorite, remote: Favorite, base: MemoBase) {
  const changed = changedLinks(local, remote, base);
  if (changed) return changed === local ? remote : local;
  if (!sameDaily(local.daily, remote.daily)) {
    if (sameDaily(local.daily, base.daily)) return local;
    if (sameDaily(remote.daily, base.daily)) return remote;
    return preferRemote(remote, local) ? remote : local;
  }
  if (local.kind !== 'bookmark' || remote.kind !== 'bookmark') return;
  for (const field of bookmarkChoices) {
    if (local[field] === remote[field]) continue;
    const changedHere = local[field] !== undefined && local[field] !== base[field];
    const changedThere = remote[field] !== undefined && remote[field] !== base[field];
    if (changedHere !== changedThere) return changedHere ? remote : local;
  }
}
