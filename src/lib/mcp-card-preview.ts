import { domainTag, isSiteTag } from './domain-tags';
import { sharingExpiresAt } from './mcp-duration';
import { mcpState, setLocalArtworkGrant, projectMcpCard, type McpState } from './mcp-export';
import { remoteState, setRemoteArtworkGrant } from './mcp-remote';
import { projectRemote, verifyRemoteScope, type RemoteItem } from './mcp-remote-index';
import { matchesMcpTag, matchesRemoteCard, requiresFilePermission } from './mcp-scope';
import { projectSplitEntry, savedArticle, verifyOptions } from './mcp-split';
import { isNoteUrl } from './note-url';
import { artworkGranted, artworkSharingId, phixivAvailable, phixivImagePath, phixivLink } from './phixiv';
import { recordedAuthor, postText } from './post-details';
import { readBackupBatch, supportsArticle } from './repository';
import type { Favorite } from './types';

type Cloud = NonNullable<Awaited<ReturnType<typeof remoteState>>>;
type Target = { kind: 'cloud'; state: Cloud } | { kind: 'local'; state: McpState };
type Fields = Pick<RemoteItem, 'title' | 'author' | 'tags' | 'url' | 'text' | 'memo' | 'fileName'> & {
  article?: string;
  images?: number;
  phixivUrl?: string;
  phixivImageUrl?: string;
};
type Entry = Awaited<ReturnType<typeof readBackupBatch>>['entries'][number];

function exclusion(post: Favorite, target: Target) {
  const { state } = target;
  const included =
    target.kind === 'local'
      ? matchesMcpTag(post, state.tag, state.files, state.memos)
      : matchesRemoteCard(post, state);
  if (included) return;
  if (post.trashedAt || post.deletedAt) return 'removed';
  if (isNoteUrl(post.url) && !state.memos) return 'note';
  if (requiresFilePermission(post) && !state.files) return 'file';
  if (isSiteTag(state.tag, domainTag(post.url))) return 'site';
  return 'tag';
}

function articles(target: Target) {
  return target.kind === 'cloud' ? target.state.split?.articles === true : target.state.articles;
}

// 更新日時は共有全体の記録。個別の送信・AIの接続・サーバー上の現在の内容を証明しない。
function progress(target: Target, changed: number, now: number) {
  const { state } = target;
  if (state.paused) return 'paused';
  if (state.problem || state.unverified) return 'error';
  if (!state.updatedAt) return 'pending';
  if (target.kind === 'cloud' && sharingExpiresAt(target.state) <= now) return 'expired';
  if (changed > state.updatedAt) return 'pending';
  return 'eligible';
}

function summary(post: Favorite, target: Target, now: number, articleDate?: string) {
  const reason = exclusion(post, target);
  const changed = Math.max(
    Date.parse(post.updatedAt),
    articles(target) && articleDate ? Date.parse(articleDate) : 0,
  );
  return {
    kind: target.kind,
    tag: target.state.tag,
    updatedAt: target.state.updatedAt,
    reason,
    // 対象外の追加・変更は共有全体の日時が進まない。更新待ちと表示し続けない。
    status: reason ? ('excluded' as const) : progress(target, changed, now),
  };
}

export type CardSharing = ReturnType<typeof summary> & {
  fields?: Fields;
  artwork?: {
    permitted: boolean;
    enabled: boolean;
    imageEnabled: boolean;
    change: (permitted: boolean) => Promise<void>;
  };
  split?: boolean;
  memoExcluded?: boolean;
  articleExcluded?: boolean;
  imagesExcluded?: boolean;
  phixivImageUnavailable?: true;
  truncated?: boolean;
};

async function preview(entry: Entry, target: Target): Promise<Fields> {
  const { post } = entry;
  if (target.kind === 'cloud') {
    const { state } = target;
    const { item, detail } = state.split
      ? await projectSplitEntry(entry, state, state.split)
      : { item: projectRemote(post, state), detail: undefined };
    if (!item) throw new Error('Outside sharing scope');
    const { title, author, tags, url, fileName } = item;
    return {
      title,
      author,
      tags,
      url,
      ...(item.kind === 'bookmark' &&
        phixivLink(url, item.phixivAllowed, state.phixivImages, item.phixivImagePath)),
      fileName,
      text: detail?.text ?? item.text,
      memo: detail?.memo ?? item.memo,
      article: detail?.article,
    };
  }

  // PCの共有ファイルに含まれる主な項目。共有設定を通過した画像だけ数え、画像自体は展開しない。
  const card = projectMcpCard(post, target.state);
  if (!card) throw new Error('Outside sharing scope');
  const file = card.kind === 'bookmark' ? card.file : undefined;
  return {
    title: card.kind === 'bookmark' ? card.title : '',
    author: recordedAuthor(card),
    tags: card.tags.filter((tag) => !isSiteTag(tag, domainTag(card.url))),
    url: !isNoteUrl(card.url) && !file ? card.url : undefined,
    ...(card.kind === 'bookmark' &&
      !file &&
      phixivLink(
        card.url,
        artworkGranted(post, target.state),
        target.state.phixivImages,
        target.state.phixivImages && phixivImagePath(post),
      )),
    fileName: file?.name,
    text: postText(card),
    memo: card.memo,
    article:
      target.state.articles && (!artworkSharingId(post) || artworkGranted(post, target.state))
        ? await savedArticle(entry)
        : undefined,
    images: card.attachments?.images.length,
  };
}

// 編集中の下書きではなく端末に保存済みの版を表示する。共有ファイル自体を開いたり、通信したりしない。
export async function cardSharing(
  post: Favorite,
  expanded = false,
  now = Date.now(),
  cloudOnly = false,
): Promise<CardSharing[]> {
  const [cloud, local] = await Promise.all([remoteState(), cloudOnly ? undefined : mcpState()]);
  const targets: Target[] = [];
  if (cloud) {
    const { tag, all, memos, files, phixiv, phixivImages, allowed, split } = cloud;
    const scope = { tag, all, memos, files, phixiv, phixivImages, allowed };
    // 壊れた設定や不正な値をメモ・本文の共有許可として扱わない。
    if (split !== undefined) verifyOptions(scope, split);
    else verifyRemoteScope(scope);
    targets.push({ kind: 'cloud', state: cloud });
  }
  if (local) targets.push({ kind: 'local', state: local });
  if (!expanded || !targets.length) return targets.map((target) => summary(post, target, now));

  const {
    entries: [entry],
  } = await readBackupBatch(IDBKeyRange.only(post.id), {
    articles: supportsArticle(post) && targets.some((target) => articles(target) && !exclusion(post, target)),
    project: (saved) => (saved.updatedAt === post.updatedAt ? saved : undefined),
  });
  if (!entry) throw new Error('Card changed');
  const articleDate = 'version' in entry ? entry.version?.updatedAt : undefined;
  return Promise.all(
    targets.map(async (target): Promise<CardSharing> => {
      const result = summary(entry.post, target, now, articleDate);
      if (result.reason) return result;
      const fields = await preview(entry, target);
      return {
        ...result,
        fields,
        ...(artworkSharingId(entry.post) &&
          phixivAvailable && {
            artwork: {
              permitted: artworkGranted(entry.post, target.state),
              enabled: target.state.phixiv === true,
              imageEnabled: target.state.phixivImages === true,
              async change(permitted: boolean) {
                if (target.kind === 'cloud') await setRemoteArtworkGrant(target.state, entry.post, permitted);
                else await setLocalArtworkGrant(target.state.revision, entry.post, permitted);
              },
            },
          }),
        memoExcluded: !!entry.post.memo && !fields.memo,
        articleExcluded:
          supportsArticle(entry.post) && !requiresFilePermission(entry.post) && !articles(target),
        imagesExcluded: !!entry.post.attachments?.images.length && !fields.images,
        ...(target.state.phixivImages &&
          fields.phixivUrl &&
          !fields.phixivImageUrl && { phixivImageUnavailable: true as const }),
        split: target.kind === 'cloud' && !!target.state.split,
        truncated:
          (!!fields.text && fields.text.length < postText(entry.post).length) ||
          (!!fields.memo && fields.memo.length < (entry.post.memo?.length ?? 0)),
      };
    }),
  );
}
