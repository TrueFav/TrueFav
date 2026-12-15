import { misskeyOrigin } from '../../lib/social';
import { api, field, type PublicPost } from '../public-api';

export async function verifyMisskey(origin: string): Promise<boolean> {
  if (misskeyOrigin(origin) !== origin) return false;

  try {
    const meta = await api(origin + '/api/meta', AbortSignal.timeout(6000), { detail: false });
    return meta?.uri === origin && !!field(meta.version) && Array.isArray(meta.langs);
  } catch {
    return false;
  }
}

export async function readMisskey(url: URL, signal: AbortSignal): Promise<PublicPost | undefined> {
  const noteId = url.pathname.slice('/notes/'.length);
  const note = await api(url.origin + '/api/notes/show', signal, { noteId });

  // Misskey の home はタイムラインへの掲載範囲を制限する。
  // この投稿をログインせずに取得できた場合だけ、その応答を使う。
  if (
    note?.id !== noteId ||
    (note.visibility !== 'public' && note.visibility !== 'home') ||
    note.isHidden ||
    !note.user
  )
    return;

  const user = note.user;
  const username = field(user.username, 128);
  if (!username) return;
  const host = field(user.host, 253) || url.hostname;

  // 引用先や返信先の投稿、添付ファイル、リアクション一覧は含めない。
  return {
    author: { name: field(user.name) || username, handle: username + '@' + host },
    text: [field(note.cw, 5000), field(note.text, 100000)].filter(Boolean).join('\n').slice(0, 100000),
    postedAt: field(note.createdAt, 64),
  };
}
