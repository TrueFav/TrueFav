import { webext } from './extension';
import { uiText } from './i18n';
import type { ArticleText } from './article';
import type { BookmarkDraft, CapturedPost } from './types';
import type { saveBookmark } from './repository';
import { UserError } from './user-error';

// ページから取得した材料だけを渡す。既存カードとの照合や確認は選んだ一覧の中で行う。
export type CaptureInput =
  | { kind: 'post'; post: CapturedPost }
  | {
      kind: 'bookmark';
      draft: BookmarkDraft;
      article?: ArticleText;
      image?: string;
      mode?: 'capture' | 'append-description' | 'youtube-channel';
      action?: Parameters<typeof saveBookmark>[3];
      source?: Parameters<typeof saveBookmark>[4];
      channel?: string;
    };
export type ChooseDestination = { choose: CaptureInput; defaultId: string };
export type CaptureReceipt = { routed: 'review' | 'saved' };
export const captureKey = 'truefav:profile:capture-default';
export const unavailableProfile = () =>
  new UserError(
    uiText(
      '保存先を開いてロックを解除するか、「プロファイル」で保存先を変更してください。',
      'Open and unlock the destination or change it in Profiles.',
    ),
  );

export async function captureDefault() {
  const storage = webext()?.storage?.local;
  if (!storage?.get) return '';
  const id: unknown = (await storage.get(captureKey))?.[captureKey];
  if (id === undefined || id === '') return '';
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw unavailableProfile();
  return id;
}

// 拡張自身のオリジンに閉じた一時通信。ロック中や応答なしの場合もメインには再送しない。
// 問い合わせ時点のタブだけが処理する。開き直したタブに古い要求を渡さない。
type Result = 'ready' | 'saved' | 'review' | 'unavailable' | 'duplicate' | 'trash' | 'failed';
interface Request {
  token: string;
  session?: string;
  input?: CaptureInput;
  preview?: boolean;
}
interface Answer {
  token: string;
  result: Result;
  session: string;
}
const channel = (id: string) => new BroadcastChannel('truefav:capture:' + id);
export function listenForCaptures(
  id: string,
  ready: () => boolean,
  save: (input: CaptureInput, preview: boolean) => Promise<Result>,
) {
  const pipe = channel(id);
  const session = crypto.randomUUID();
  pipe.onmessage = async ({ data }: MessageEvent<Request>) => {
    if (!data?.token || (data.input && data.session !== session) || 'result' in data) return;
    let result: Result = 'unavailable';
    try {
      if (ready()) result = data.input ? await save(data.input, !!data.preview) : 'ready';
    } catch {
      result = 'failed';
    }
    if (pipe.onmessage) pipe.postMessage({ token: data.token, session, result });
  };
  return () => {
    pipe.onmessage = null;
    pipe.close();
  };
}
async function ask(id: string, request: Omit<Request, 'token'>): Promise<Answer> {
  const pipe = channel(id);
  const token = crypto.randomUUID();
  try {
    return await new Promise<Answer>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            request.input
              ? new UserError(
                  uiText(
                    '保存結果を確認できません。再試行の前に保存先を確認してください。',
                    'Could not confirm the save. Check the destination before retrying.',
                  ),
                )
              : unavailableProfile(),
          ),
        request.input ? 15000 : 1400,
      );
      pipe.onmessage = ({ data }: MessageEvent<Answer>) => {
        if (data?.token !== token || !data.result || (request.session && data.session !== request.session))
          return;
        clearTimeout(timer);
        resolve(data);
      };
      pipe.postMessage({ ...request, token });
    });
  } finally {
    pipe.close();
  }
}
export async function deliverCapture(
  id: string,
  input: CaptureInput,
  preview: boolean,
): Promise<CaptureReceipt> {
  const ready = await ask(id, {});
  if (ready.result !== 'ready') throw unavailableProfile();
  const { result } = await ask(id, { input, preview, session: ready.session });
  if (result === 'review' || result === 'saved') return { routed: result };
  if (result === 'duplicate' || result === 'trash')
    throw new UserError(
      uiText('保存先の一覧またはゴミ箱にあります。', 'Already in the destination library or its trash.'),
    );
  if (result === 'failed') throw new UserError(uiText('保存できませんでした。', 'Couldn’t save.'));
  throw unavailableProfile();
}
