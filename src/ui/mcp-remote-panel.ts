import { hasMobilePublisher } from '../lib/mcp-publisher';
import { phixivPlugin } from '../integrations/artwork';
import { uiText } from '../lib/i18n';
import { sharingExpiresAt } from '../lib/mcp-duration';
import {
  remoteState,
  AutoApplyUnavailable,
  DropboxStorageFull,
  UnsupportedPhixiv,
  UnsupportedSettingsChange,
  StaleRemoteSettings,
  UnsupportedPhixivImages,
  PendingRemoteRequests,
  UnsupportedSharingPeriod,
  UnsupportedSplit,
} from '../lib/mcp-remote';
import { action, panelUpdates } from './dialogs';
import { button, el, guideLink, helpPath } from './elements';
import { web } from './library-state';
import { renderStats, splitLimit } from './mcp-remote/capacity';
import { hint, remoteWarning, type Remote, type RequestCount } from './mcp-remote/common';
import { showConnection } from './mcp-remote/connection';
import { showSetup } from './mcp-remote/setup';
import { remoteSelection, sharingChanged } from './mcp-remote/scope';
import { showSharingEditor } from './mcp-remote/settings';

export { remoteWarning };

const storeOrigin = 'chrome-extension://fccbmenenimjnpoimmbdpjmdbelmikeo';
const siteOrigin = 'https://truefav.github.io';

function failureMessage(error: unknown, split: boolean) {
  if (error instanceof AutoApplyUnavailable)
    return uiText(
      '接続は有効ですが、自動反映を開始できませんでした。「変更を確認」から手動で反映できます。サーバーの対応状況と通信を確認してください。',
      'Connected, but automatic changes could not start. Use Review changes to apply them manually. Check server support and your connection.',
    );
  if (error instanceof UnsupportedSettingsChange)
    return uiText(
      'このサーバーは接続中の設定変更に対応していません。現在の設定は維持されます。',
      'This server cannot change settings while connected. Your existing settings are unchanged.',
    );
  if (error instanceof StaleRemoteSettings)
    return uiText(
      '別の操作で共有設定が変更されました。最新の設定を確認してからやり直してください。',
      'Sharing settings changed elsewhere. Review the current settings and try again.',
    );
  if (error instanceof UnsupportedPhixivImages)
    return uiText(
      '画像URLの共有に対応しているか確認できません。サーバーを確認するか、画像URLの選択を外してください。',
      'Could not verify support for image URLs. Check the server or clear the image URL option.',
    );
  if (error instanceof PendingRemoteRequests)
    return uiText(
      '書き込みの許可を減らす前に「変更を確認」で、残っている変更を反映するか見送ってください。',
      'Use Review changes to apply or skip remaining changes before reducing write permissions.',
    );
  if (error instanceof DropboxStorageFull)
    return uiText(
      'Dropboxの空き容量が不足しています。空き容量を確認し、必要な容量を確保してから「今すぐ更新」を押してください。',
      'There isn’t enough space in Dropbox. Check your available storage, free up space, then select Update now.',
    );
  if (phixivPlugin && error instanceof UnsupportedPhixiv) return phixivPlugin.mcp.unsupported();
  if (error instanceof UnsupportedSplit)
    return uiText(
      'このサーバーでは分割保存の対応を確認できません。分割保存をオフにするか、接続先を確認してください。',
      'Could not verify split storage support. Turn off split storage or check the server.',
    );
  if (error instanceof UnsupportedSharingPeriod)
    return uiText(
      'このサーバーでは選択した期間の対応を確認できません。7日間を選ぶか、接続先を確認してください。',
      'Could not verify support for this period. Select 7 days or check the server.',
    );
  if (error instanceof RangeError) {
    if (split) return splitLimit();
    return uiText(
      '検索用データが4 MiBを超えたため、送信しませんでした。マイタグで対象を絞ってください。',
      'Nothing was uploaded. The search index exceeds 4 MiB. Narrow the selection using a personal tag.',
    );
  }
  return uiText(
    'MCPサーバーとの接続を確認できません。設定と通信状況を確認してください。',
    'Could not verify the MCP connection. Check the settings and network.',
  );
}

function settingsChanged(rendered?: Remote, entry?: Remote) {
  return (
    entry?.key !== rendered?.key ||
    entry?.automaticOps?.join() !== rendered?.automaticOps?.join() ||
    entry?.paused !== rendered?.paused ||
    entry?.settingsRevision !== rendered?.settingsRevision ||
    (!!entry && !!rendered && sharingChanged(rendered, remoteSelection(entry)))
  );
}

function needsRedraw(rendered?: Remote, entry?: Remote) {
  return (
    settingsChanged(rendered, entry) ||
    entry?.problem !== rendered?.problem ||
    entry?.unverified !== rendered?.unverified ||
    (!!entry &&
      !!rendered &&
      sharingExpiresAt(rendered) <= Date.now() &&
      sharingExpiresAt(entry) > Date.now())
  );
}

export function remoteControls(panel: HTMLElement, enabled: boolean, mobile = false, reviewOnOpen = false) {
  // 公式配布の2つの接続元だけに初期値を用意する。独自配布時は自分で接続先を選ぶ。
  const store = location.origin === storeOrigin;
  const official = store || location.origin === siteOrigin || (mobile && hasMobilePublisher());
  const box = el('details', 'recovery-panel mcp-remote');
  const status = hint('');
  status.setAttribute('role', 'status');
  const body = el('div', 'inbox-body');
  box.append(
    el(
      'summary',
      'panel-title',
      uiText('クラウドでAIと共有（MCP）', 'Share with AI via cloud storage (MCP)'),
    ),
    status,
  );
  if (web || store || mobile) {
    const guide = guideLink(
      uiText('ChatGPT・Claude・Claude Code・Codexの接続手順', 'ChatGPT, Claude, Claude Code and Codex setup'),
    );
    if (store || mobile) guide.href = new URL(helpPath('guide'), siteOrigin + '/').href;
    guide.hash = 'cloud-mcp';
    box.append(guide);
  }
  box.append(body);
  const summary = el('section', 'mcp-cloud-stats');
  summary.hidden = true;
  summary.setAttribute('aria-live', 'polite');
  panel.append(summary, box);
  let checked: RequestCount | undefined;
  let reviewNow: (() => Promise<void>) | undefined;
  let rendered: Remote | undefined;
  let setup: ReturnType<typeof showSetup> | undefined;
  let editor: ReturnType<typeof showSharingEditor> | undefined;
  let noteGoal = false;
  for (const goal of ['search', 'note'])
    box.addEventListener('truefav-setup-' + goal, () => {
      noteGoal = goal === 'note';
      setup?.updateGoal(noteGoal);
      box.open = true;
    });
  function updateStats(entry?: Remote) {
    box.toggleAttribute('data-configured', !!entry);
    if (checked?.key !== entry?.key || (rendered && rendered.settingsRevision !== entry?.settingsRevision))
      checked = undefined;
    renderStats(summary, entry, checked);
    if (enabled && entry?.allowed.length && !summary.classList.contains('is-warning')) {
      const quick = task(uiText('変更を確認', 'Review changes'), async () => {
        // パネルを開いただけではクラウドから未確認の内容を読み込まない。
        if (!box.open || !reviewNow) {
          box.open = true;
          await draw();
        }
        await reviewNow?.();
      });
      quick.id = 'remote-quick-review';
      if (checked?.count) quick.classList.replace('secondary', 'primary');
      summary.append(quick);
    }
  }
  panelUpdates.remote = () => {
    void remoteState()
      .then((entry) => {
        updateStats(entry);
        if (!box.open || busy) return;
        // 通常の更新中には入力・発行したコード・承認の選択を残す。
        if (editor ? settingsChanged(rendered, entry) : needsRedraw(rendered, entry)) {
          const stale = !!editor;
          run(async () => {
            await draw();
            if (stale) tell(failureMessage(new StaleRemoteSettings(), false), true);
          });
        }
      })
      .catch(() => tell(remoteWarning(), true));
  };
  let busy = false;
  function tell(message: string, error = false) {
    status.textContent = message;
    status.className = error ? 'recovery-error' : 'field-hint';
    if (error) status.scrollIntoView?.({ block: 'nearest' });
  }

  function run(work: () => Promise<void>) {
    if (busy) return;
    busy = body.inert = true;
    const working = uiText('処理中…', 'Working…');
    tell(working);
    body.setAttribute('aria-busy', 'true');
    void action(async () => {
      try {
        await work();
      } catch (error) {
        // 初回書き出しの失敗でも接続解除を表示する。コード入力前の失敗ならフォームを残す。
        const entry = await remoteState().catch(() => undefined);
        updateStats(entry);
        const split = editor
          ? !!body.querySelector('#remote-split:checked')
          : !!(entry?.split || body.querySelector('#remote-split:checked'));
        const changed =
          !!editor &&
          !(error instanceof StaleRemoteSettings) &&
          entry &&
          rendered &&
          entry.key === rendered.key &&
          entry.settingsRevision !== rendered.settingsRevision;
        // サーバーに送る前の入力エラーでは、変更しようとした選択を消さない。
        if (editor) {
          if (
            !entry ||
            settingsChanged(rendered, entry) ||
            error instanceof StaleRemoteSettings ||
            error instanceof PendingRemoteRequests
          )
            render(entry);
        } else if (entry) render(entry);
        const failure = failureMessage(error, split);
        tell(
          changed && entry?.problem
            ? failure +
                ' ' +
                uiText(
                  '新しい設定を端末に保存しました。「今すぐ更新」で反映をやり直してください。以前の共有内容が残っている可能性があります。',
                  'The new settings were saved on this device. Select Update now to retry. Previous content may still be shared.',
                )
            : failure,
          true,
        );
      } finally {
        busy = body.inert = false;
        body.removeAttribute('aria-busy');
        if (status.textContent === working) tell('');
        if (!box.open) clear();
      }
    });
  }
  function task(title: string, work: () => Promise<void>, primary = false) {
    return button(title, primary ? 'button primary small' : 'button secondary small', () => run(work));
  }

  function clear() {
    editor?.dispose();
    editor = undefined;
    setup?.dispose();
    setup = undefined;
    reviewNow = undefined;
    rendered = undefined;
    body.replaceChildren();
  }

  function render(entry?: Remote) {
    clear();
    rendered = entry;
    if (entry) {
      reviewNow = showConnection(body, entry, enabled, {
        task,
        tell,
        status,
        draw,
        editSettings() {
          clear();
          rendered = entry;
          tell('');
          editor = showSharingEditor(body, entry, { task, tell, draw });
        },
        recordCount(result) {
          checked = result;
        },
      });
    } else if (enabled) setup = showSetup(body, official, noteGoal, { task, tell, draw });
    else box.remove();
  }
  async function draw() {
    const entry = await remoteState();
    updateStats(entry);
    render(entry);
  }
  box.ontoggle = () => {
    if (box.open) {
      if (!body.childElementCount)
        run(async () => {
          await draw();
          // 通知箱から「変更を確認」を選んだときだけ、通常の確認画面へ直接進む。
          if (reviewOnOpen && box.open && box.isConnected) {
            reviewOnOpen = false;
            await reviewNow?.();
          }
        });
    } else if (!busy) clear();
  };
  void remoteState()
    .then((entry) => {
      updateStats(entry);
      if (!enabled && !entry) box.remove();
    })
    .catch(() => tell(remoteWarning(), true));
}
