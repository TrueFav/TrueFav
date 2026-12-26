import { uiText } from '../../lib/i18n';
import { changeRemoteSettings } from '../../lib/mcp-remote';
import { el } from '../elements';
import { library } from '../library-state';
import { capacityPreview } from './capacity';
import { hint, type PanelActions, type Remote } from './common';
import { confirmSettings, sharingChanged, sharingOptions } from './scope';

// 再接続用のコードや送信先は表示・入力せず、初回と同じ選択欄と見積もりを使う。
export function showSharingEditor(body: HTMLElement, current: Remote, { task, tell, draw }: PanelActions) {
  const editor = el('div', 'inbox-body');
  editor.id = 'remote-settings-editor';
  const options = sharingOptions(preview, current);
  const cancel = task(uiText('キャンセル', 'Cancel'), async () => {
    await draw();
    body.querySelector('#remote-edit-settings')?.scrollIntoView?.({ block: 'nearest' });
  });
  cancel.id = 'remote-cancel-settings';
  const save = task(
    uiText('変更を反映', 'Apply changes'),
    async () => {
      if (library.loadFailed || library.transferring) return;
      const selection = options.read();
      if (!sharingChanged(current, selection) || !confirmSettings(selection)) return;
      await changeRemoteSettings(current, selection.scope, selection.days, selection.details, selection.auto);
      await draw();
      tell(
        uiText(
          '接続を維持したまま共有設定を更新しました。',
          'Sharing settings updated. Your connection is unchanged.',
        ),
      );
      body.closest('details')?.querySelector('summary')?.scrollIntoView?.({ block: 'nearest' });
    },
    true,
  );
  save.id = 'remote-save-settings';
  const capacity = capacityPreview(save);
  function preview() {
    const selected = options.read();
    const valid = selected.scope.all || !!selected.scope.tag;
    capacity.preview(selected, valid && !library.loadFailed && sharingChanged(current, selected));
  }
  const actions = el('div', 'recovery-actions');
  actions.append(cancel, save);
  editor.append(
    hint(
      uiText(
        '接続を維持して、すべての接続済みAIに変更を反映します。保存前に対象を確認できます。',
        'Keep your connection and update sharing for all connected AI apps. Review the scope before saving.',
      ),
    ),
    ...options.fields,
    capacity.count,
    capacity.usage,
    actions,
  );
  body.append(editor);
  preview();
  options.choicesLabel.focus();
  editor.scrollIntoView?.({ block: 'start' });
  return { dispose: capacity.cancel };
}
