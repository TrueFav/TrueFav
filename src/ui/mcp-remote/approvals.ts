import { uiText } from '../../lib/i18n';
import {
  approveRemoteBatch,
  decideRemote,
  inspectRemote,
  refreshRemote,
  remoteReviewReasons,
} from '../../lib/mcp-remote';
import { panelUpdates } from '../dialogs';
import { el } from '../elements';
import { conflict, reviewRequests } from '../mcp-review';
import { hint, type Remote, type ReviewActions } from './common';

export function remoteRequests(state: Remote, { task, tell, status, recordCount, draw }: ReviewActions) {
  const { key } = state;
  let saved = false;
  const requests = el('div', 'inbox-body');
  // 保存はすでに完了している。共有の更新に失敗しても保存自体をやり直させない。
  async function afterApproval(noteInScope?: boolean) {
    try {
      await refreshRemote(key, false);
      tell(
        noteInScope === false
          ? uiText(
              'メモを端末に保存しました。共有範囲外のため、AIの検索データには含まれません。',
              'Note saved on this device. It is outside the shared scope and excluded from AI search.',
            )
          : noteInScope
            ? uiText(
                'メモを保存し、AIの検索データに追加しました。',
                'Note saved and added to AI search data.',
              )
            : uiText(
                '端末に保存し、共有範囲内の検索データを更新しました。',
                'Saved on this device. Search data is up to date for the shared scope.',
              ),
      );
    } catch {
      await draw();
      tell(
        uiText(
          '端末に保存しましたが、AIとの共有を更新できませんでした。「今すぐ更新」を押してください。',
          'Saved on this device, but sharing failed. Select Update now.',
        ),
        true,
      );
      return;
    }
    status.scrollIntoView?.({ block: 'nearest' });
    await review();
  }
  async function review() {
    const rows = await inspectRemote(key);
    const reviews = await remoteReviewReasons(key);
    recordCount({ key, count: rows.length, time: Date.now() });
    panelUpdates.remote?.();
    requests.replaceChildren(hint(uiText('確認が必要な変更 {0}件', 'Changes to review ({0})', rows.length)));
    if (rows.length)
      requests.append(
        reviewRequests(rows, {
          reviews,
          scope: state,
          remote: true,
          allowed: state.allowed,
          task,
          status,
          decide: async (row, approve, shareTag) => {
            const outcome = await decideRemote(key, row, approve, shareTag);
            recordCount();
            if (outcome === 'conflict') tell(conflict(), true);
            panelUpdates.inbox?.();
            if (outcome === 'applied' && approve)
              await afterApproval(
                row.op === 'note'
                  ? state.memos && !!(state.all || shareTag || row.tags?.includes(state.tag))
                  : undefined,
              );
            else await review();
          },
          apply: async (selected, progress, shareTags) => {
            const result = await approveRemoteBatch(key, selected, progress, shareTags);
            recordCount();
            saved = result.applied > 0;
            return result;
          },
          refresh: async () => {
            panelUpdates.inbox?.();
            if (saved) await afterApproval();
            else await review();
          },
        }),
      );
  }
  async function open() {
    await review();
    requests.firstElementChild?.scrollIntoView?.({ block: 'start' });
  }
  return { requests, open };
}
