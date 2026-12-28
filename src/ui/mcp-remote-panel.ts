import { hasMobilePublisher } from '../lib/mcp-publisher';
import { phixivPlugin } from '../integrations/artwork';
import { uiText } from '../lib/i18n';
import { sharingExpiresAt } from '../lib/mcp-duration';
import {
  refreshRemote,
  remoteState,
  AutoApplyUnavailable,
  publisherIssue,
  type PublisherIssue,
  UnsupportedPhixiv,
  UnsupportedCheckOnly,
  UnsupportedSettingsChange,
  StaleRemoteSettings,
  UnsupportedPhixivImages,
  PendingRemoteRequests,
  UnsupportedSharingPeriod,
  UnsupportedSplit,
} from '../lib/mcp-remote';
import { action, panelUpdates, toast } from './dialogs';
import { beginButtonProgress } from './button-progress';
import { button, el, guideLink, helpPath } from './elements';
import { web } from './library-state';
import { renderStats, splitLimit } from './mcp-remote/capacity';
import { hint, remoteWarning, type Remote, type RequestCount } from './mcp-remote/common';
import { showConnection } from './mcp-remote/connection';
import { showSetup } from './mcp-remote/setup';
import { remoteSelection, sharingChanged } from './mcp-remote/scope';
import { showSharingEditor } from './mcp-remote/settings';

const storeOrigin = 'chrome-extension://fccbmenenimjnpoimmbdpjmdbelmikeo';
const siteOrigin = 'https://truefav.github.io';

function problemMessage(reason: PublisherIssue | undefined, split: boolean) {
  switch (reason) {
    case 'connect-timeout':
      return uiText(
        '送信前にMCPへの接続が時間切れになりました。別の回線でもう一度お試しください。',
        'The connection to MCP timed out before sending. Try again on a different network.',
      );
    case 'timeout':
      return uiText(
        'MCPの応答が時間内に届きませんでした。通信が安定してからもう一度お試しください。',
        'MCP timed out. Try again on a stable connection.',
      );
    case 'network':
      return uiText(
        'MCPから応答を受け取れませんでした。通信状況と接続先を確認してください。',
        'No response from MCP. Check the network and server address.',
      );
    case 'request':
      return uiText(
        '端末でMCPへの送信を開始できませんでした。アプリのバージョンを確認してください。',
        'The device could not start the MCP request. Check the app version.',
      );
    case 'response':
      return uiText(
        'MCPの応答を読み取れませんでした。処理結果を確認してください。',
        'Could not read the MCP response. Check the result of the operation.',
      );
    case 'storage':
      return uiText(
        '端末の空き容量が不足しています。空きを確保してからもう一度お試しください。',
        'Device storage is full. Free up space and try again.',
      );
    case 401:
      return uiText(
        'MCPでこの接続を認証できませんでした（HTTP 401）。AI連携の接続状態を確認してください。',
        'MCP could not authenticate this connection (HTTP 401). Check the AI connection.',
      );
    case 403:
      return uiText(
        'MCPがアクセスを拒否しました（HTTP 403）。接続元と接続先を確認してください。',
        'MCP denied access (HTTP 403). Check the app and server address.',
      );
    case 409:
      return uiText(
        'MCPで共有状態が一致しませんでした（HTTP 409）。最新の状態を確認してからやり直してください。',
        'MCP sharing conflict (HTTP 409). Check the latest state before retrying.',
      );
    case 429:
      return uiText(
        'MCPの利用回数の上限に達しました（HTTP 429）。しばらく待ってからお試しください。',
        'MCP rate limit reached (HTTP 429). Wait before trying again.',
      );
    case 'dropbox':
      return uiText(
        'Dropboxの空き容量が不足しています。空き容量を確認し、必要な容量を確保してから「今すぐ更新」を押してください。',
        'There isn’t enough space in Dropbox. Check your available storage, free up space, then select Update now.',
      );
    case 'size':
      return split
        ? splitLimit()
        : uiText(
            '検索用データが4 MiBを超えたため、送信しませんでした。マイタグで対象を絞ってください。',
            'Nothing was uploaded. The search index exceeds 4 MiB. Narrow the selection using a personal tag.',
          );
  }
  if (typeof reason === 'number' && Number.isInteger(reason) && reason >= 400 && reason < 600)
    return reason >= 500
      ? uiText(
          'MCPサーバー側で処理できませんでした（HTTP {0}）。しばらく待ってからお試しください。',
          'The MCP server could not complete the operation (HTTP {0}). Try again later.',
          reason,
        )
      : uiText(
          'MCPへのリクエストが拒否されました（HTTP {0}）。',
          'The MCP request was rejected (HTTP {0}).',
          reason,
        );
  return uiText(
    'MCPサーバーとの接続を確認できません。設定と通信状況を確認してください。',
    'Could not verify the MCP connection. Check the settings and network.',
  );
}

// 自動更新でも手動更新と同じ停止確認を使い、同じ警告を保存のたびに繰り返さない。
export function createRemoteUpdater() {
  let lastWarning = '';
  return async () => {
    try {
      await refreshRemote();
      lastWarning = '';
    } catch {
      const state = await remoteState().catch(() => undefined);
      if (state && (!state.problem || state.paused)) return;
      const warning = remoteWarning(state);
      const message = state?.problemReason
        ? problemMessage(state.problemReason, !!state.split) + ' ' + warning
        : warning;
      if (lastWarning !== message) toast(message, true);
      lastWarning = message;
    } finally {
      panelUpdates.remote?.();
    }
  };
}

function failureMessage(error: unknown, split: boolean) {
  if (error instanceof AutoApplyUnavailable)
    return uiText(
      '接続は有効ですが、自動反映を開始できませんでした。「変更を確認」から手動で反映できます。サーバーの対応状況と通信を確認してください。',
      'Connected, but automatic changes could not start. Use Review changes to apply them manually. Check server support and your connection.',
    );
  if (error instanceof UnsupportedCheckOnly)
    return uiText(
      'このサーバーではチェックの変更だけを許可できません。サーバーを更新するか、チェックの許可を外してください。',
      'This server does not support checkbox-only permission. Update the server or turn off checkbox changes.',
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
  return problemMessage(publisherIssue(error), split);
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
    entry?.problemReason !== rendered?.problemReason ||
    entry?.suspensionConfirmed !== rendered?.suspensionConfirmed ||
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
          // 開いた直後に概要を描き直すと、照会中のボタンも消える。件数の更新は照会後に行う。
          const current = await remoteState();
          render(current);
          if (!reviewNow) updateStats(current);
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

  function run(work: () => Promise<void>, control?: HTMLButtonElement) {
    if (busy) return;
    const finish = control && beginButtonProgress(control);
    busy = body.inert = true;
    // 自動更新には起点のボタンがない。手動操作では同じ状態を二重に読み上げない。
    const working = control ? '' : uiText('処理中…', 'Working…');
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
        finish?.();
        if (working && status.textContent === working) tell('');
        if (!box.open) clear();
      }
    });
  }
  function task(title: string, work: () => Promise<void>, primary = false) {
    const control = button(title, primary ? 'button primary small' : 'button secondary small', () =>
      run(work, control),
    );
    return control;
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
      // バックグラウンドや前回の失敗も、再送しなくても判断できるようにする。
      if (entry.problem && !entry.paused && entry.problemReason)
        tell(problemMessage(entry.problemReason, !!entry.split), true);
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
