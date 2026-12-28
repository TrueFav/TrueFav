import { uiText } from '../../lib/i18n';
import { listApprovedAI, revokeApprovedAI, type ApprovedAI } from '../../lib/mcp-grants';
import { el } from '../elements';
import { hint, type PanelActions } from './common';

function permission(row: ApprovedAI) {
  if (row.write === null) return uiText('接続時の権限は不明', 'Permission at connection unknown');
  return row.write
    ? uiText('読み取りと許可した書き込み', 'Read and permitted writes')
    : uiText('読み取りのみ', 'Read only');
}

export function approvedAI(key: string, { task }: PanelActions) {
  const section = el('details', 'mcp-grants');
  const body = el('div', 'inbox-body');
  const status = el('p', 'field-hint');
  status.setAttribute('role', 'status');
  const items = el('div', 'inbox-body');
  const actions = el('div', 'recovery-actions');

  function render(row: ApprovedAI) {
    const item = el('div', 'inbox-body');
    const host = row.host ?? uiText('戻り先不明', 'Unknown callback host');
    const date = new Date(row.createdAt).toLocaleString();
    const info = permission(row);
    const title = el('strong', '', host);
    title.dir = 'ltr';
    title.style.overflowWrap = 'anywhere';
    const disconnect = task(uiText('このAIだけ解除', 'Disconnect only this AI'), async () => {
      if (
        !window.confirm(
          [
            host,
            date,
            info,
            '',
            uiText(
              'この許可だけを取り消しますか？ 他の接続は維持されます。すでに届いた変更やAIが取得した情報は消えません。',
              'Revoke only this approval? Other connections will stay active. Changes already received and information the AI obtained will remain.',
            ),
          ].join('\n'),
        )
      )
        return;
      try {
        await revokeApprovedAI(key, row.target);
      } catch {
        status.textContent = uiText(
          '解除を確認できません。一覧を取得し直して確認してください。',
          'Could not confirm disconnection. Reload the list to check.',
        );
        status.scrollIntoView?.({ block: 'nearest' });
        return;
      }
      item.remove();
      status.textContent = uiText(
        'このAIの許可を取り消しました。反映には時間がかかることがあります。',
        'Revoked this approval. It may take a while to take effect.',
      );
      status.scrollIntoView?.({ block: 'nearest' });
      load.focus({ preventScroll: true });
    });
    disconnect.setAttribute('aria-label', [disconnect.textContent, host, date, info].join(' · '));
    item.append(title, hint(date + ' · ' + info), disconnect);
    return item;
  }

  async function show(cursor?: string) {
    const result = await listApprovedAI(key, cursor);
    if (!cursor) items.replaceChildren();
    actions.replaceChildren(load);
    if (!result) {
      status.textContent = uiText(
        'このサーバーは個別の解除に対応していません。',
        'This server does not support disconnecting individual AI apps.',
      );
      return;
    }
    items.append(...result.grants.map(render));
    status.textContent =
      !items.childElementCount && !result.cursor
        ? uiText('現在、表示できる許可はありません。', 'No approvals to display.')
        : uiText('表示中の許可 {0}件', 'Approvals shown: {0}', String(items.childElementCount));
    if (result.cursor) actions.append(task(uiText('さらに表示', 'Show more'), () => show(result.cursor)));
  }
  const load = task(uiText('一覧を取得', 'Load list'), () => show());
  actions.append(load);
  body.append(
    hint(
      uiText(
        'この共有で許可したAIの認証の戻り先・許可日時・権限を確認できます。接続時の権限が不明な場合もあります。',
        'Check the callback host, approval time and permissions for this share. Some older permissions may be unknown.',
      ),
    ),
    actions,
    status,
    items,
  );
  section.append(el('summary', '', uiText('許可したAIを管理', 'Manage approved AI apps')), body);
  return section;
}
