import { phixivPlugin } from '../../integrations/artwork';
import { uiText } from '../../lib/i18n';
import { sharingExpiresAt } from '../../lib/mcp-duration';
import { disconnectRemote, forgetRemote, refreshRemote } from '../../lib/mcp-remote';
import { button, el } from '../elements';
import { library } from '../library-state';
import { remoteSelection, scopeSummary } from './scope';
import { remoteRequests } from './approvals';
import { automaticControls } from './automatic';
import { approvedAI } from './grants';
import { toolDiagnostics } from './diagnostics';
import {
  editSettingsLabel,
  hint,
  interval,
  remoteWarning,
  singleSearchHint,
  splitSearchHint,
  type PanelActions,
  type Remote,
  type ReviewActions,
} from './common';
import { inviteControls } from './invite';

export function showConnection(body: HTMLElement, state: Remote, enabled: boolean, controls: ReviewActions) {
  const { task, draw } = controls;
  const { key } = state;
  let reviewNow: (() => Promise<void>) | undefined;
  const connectionExpired =
    state.updatedAt > 0 && Date.now() >= sharingExpiresAt({ updatedAt: state.updatedAt, shareDays: 90 });
  body.append(
    el('strong', '', uiText('AIに登録するMCPサーバーのURL', 'MCP server URL for your AI app')),
    el('code', 'mcp-endpoint', state.origin + '/mcp'),
    el(
      'strong',
      '',
      state.all
        ? uiText('すべてのカード（今後の保存分を含む）', 'All cards, including future saves')
        : '#' + state.tag,
    ),
  );
  const actions = el('div', 'recovery-actions');
  // プラグインを外しても、以前アップロードした共有範囲は接続を解除するまで残り得る。
  if (state.phixiv === true) {
    body.append(hint(uiText('pixivの画像閲覧用リンクはオンです。', 'Viewing links for pixiv are on.')));
    if (state.phixivImages)
      body.append(
        hint(uiText('許可した作品の1枚目の画像URLも共有', 'Include the first image URL for approved works')),
      );
    else body.append(hint(uiText('1枚目の画像URLは共有していません。', 'First image URLs are not shared.')));
    if (phixivPlugin) body.append(hint(phixivPlugin.mcp.notice()), hint(phixivPlugin.mcp.trainingNotice()));
  }
  if (state.paused) {
    body.append(
      el(
        'p',
        'recovery-error',
        uiText(
          'この端末からの更新を停止しました。サーバーでは以前の共有が続いている可能性があります。接続解除をやり直してください。',
          'Updates on this device are paused. Previous data may still be shared by the server. Retry disconnecting.',
        ),
      ),
    );
  } else if (enabled) {
    const scope = scopeSummary(remoteSelection(state));
    body.append(hint(scope), hint(state.split ? splitSearchHint() : singleSearchHint()));
    if (phixivPlugin && state.phixiv !== true)
      body.append(hint(uiText('pixivの画像閲覧用リンクはオフです。', 'Viewing links for pixiv are off.')));
    body.append(hint(interval(state.shareDays)));
    if (!connectionExpired && controls.editSettings) {
      const edit = button(editSettingsLabel(), 'button secondary small', controls.editSettings);
      edit.id = 'remote-edit-settings';
      edit.disabled = library.loadFailed;
      actions.append(edit);
    }
    if (connectionExpired)
      body.append(
        el(
          'p',
          'recovery-error',
          uiText(
            '最終更新から90日が経過しました。接続を解除してから、もう一度接続してください。',
            'It has been 90 days since the last update. Disconnect, then connect again.',
          ),
        ),
      );
    else if (state.problem || state.unverified) body.append(el('p', 'recovery-error', remoteWarning(state)));
    else if (Date.now() >= sharingExpiresAt(state))
      body.append(
        hint(uiText('共有を再開するには今すぐ更新してください。', 'Update now to resume sharing.')),
      );
    else {
      const third = el('strong', '', uiText('3. AIアプリに接続する', '3. Connect your AI app'));
      body.prepend(third);
      const { requests, open } = remoteRequests(state, controls);
      if (state.allowed.length) {
        reviewNow = open;
        actions.append(task(uiText('変更を確認', 'Review changes'), open));
      }
      body.append(actions, requests);
      if (state.allowed.length) body.append(automaticControls(state));
      body.append(...inviteControls(key, task));
    }
    const refresh = task(uiText('今すぐ更新', 'Update now'), async () => {
      if (library.loadFailed || library.transferring) return;
      await refreshRemote(key);
      await draw();
      controls.tell(uiText('AI用の共有データを更新しました。', 'Updated the data shared with AI.'));
      controls.status.scrollIntoView?.({ block: 'nearest' });
    });
    refresh.disabled = library.loadFailed;
    if (!connectionExpired) actions.append(refresh);
  }
  if (!actions.parentNode) body.append(actions);
  if (enabled && !state.paused && !connectionExpired) {
    actions.after(
      hint(
        uiText(
          '「今すぐ更新」でAIに共有するカードを更新できます。AIアプリ側の操作一覧は更新されません。',
          'Update now refreshes the cards shared with AI. It does not refresh the AI app’s tool list.',
        ),
      ),
      toolDiagnostics(state),
      approvedAI(key, controls),
    );
  }
  // 自動更新モジュールが無効でも、既存の接続は解除できるようにする。
  appendDisconnect(actions, state, controls);
  return reviewNow;
}

function appendDisconnect(actions: HTMLElement, state: Remote, { task, tell, draw }: PanelActions) {
  const { key } = state;
  const stop = task(uiText('接続を解除', 'Disconnect'), async () => {
    if (
      !state.paused &&
      !window.confirm(
        uiText(
          'この共有を使うすべてのAIとの接続を解除し、クラウドの検索用データを削除しますか？ 届いている変更はクラウドに残ります。',
          'Disconnect all AI apps using this share and remove the cloud search index? Pending changes will remain in cloud storage.',
        ),
      )
    )
      return;
    const cleared = await disconnectRemote(key);
    await draw();
    tell(
      cleared
        ? uiText('接続を解除しました', 'Disconnected')
        : uiText(
            '接続を解除しました。クラウドに残っている検索用データは手動で削除してください。',
            'Disconnected. Remove any remaining cloud search data manually.',
          ),
      !cleared,
    );
  });
  stop.className = 'button danger-quiet small';
  actions.append(stop);
  if (state.paused)
    actions.append(
      task(uiText('この端末の接続設定だけを消す', 'Forget on this device only'), async () => {
        if (
          !window.confirm(
            uiText(
              'ここから解除をやり直せなくなります。クラウド側でMCPのアクセスを取り消し、共有内容を削除しましたか？',
              'You will lose the option to disconnect here. Have you revoked MCP access and removed shared content in your cloud storage?',
            ),
          )
        )
          return;
        await forgetRemote(key);
        await draw();
      }),
    );
}
