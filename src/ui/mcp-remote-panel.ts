import { phixivPlugin } from '../integrations/artwork';
import { uiText } from '../lib/i18n';
import { sharingExpiresAt } from '../lib/mcp-duration';
import {
  remoteState,
  DropboxStorageFull,
  UnsupportedPhixiv,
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

export { remoteWarning };

const storeOrigin = 'chrome-extension://fccbmenenimjnpoimmbdpjmdbelmikeo';
const siteOrigin = 'https://truefav.github.io';

function failureMessage(error: unknown, split: boolean) {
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
      '検索用データが4 MiBを超えたため、送信しませんでした。マイタグで対象を絞ってください。接続済みの場合は、接続を解除してから範囲を選び直せます。',
      'Nothing was uploaded. The search index exceeds 4 MiB. Narrow the selection using a personal tag. If already connected, disconnect before choosing a new scope.',
    );
  }
  return uiText(
    'MCPサーバーとの接続を確認できません。設定と通信状況を確認してください。',
    'Could not verify the MCP connection. Check the settings and network.',
  );
}

function needsRedraw(rendered?: Remote, entry?: Remote) {
  return (
    entry?.key !== rendered?.key ||
    entry?.paused !== rendered?.paused ||
    entry?.phixiv !== rendered?.phixiv ||
    entry?.problem !== rendered?.problem ||
    entry?.unverified !== rendered?.unverified ||
    (!!entry &&
      !!rendered &&
      sharingExpiresAt(rendered) <= Date.now() &&
      sharingExpiresAt(entry) > Date.now())
  );
}

export function remoteControls(panel: HTMLElement, enabled: boolean) {
  // 公式配布の2つの接続元だけに初期値を用意する。独自配布時は自分で接続先を選ぶ。
  const store = location.origin === storeOrigin;
  const official = store || location.origin === siteOrigin;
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
  if (web || store) {
    const guide = guideLink(
      uiText('ChatGPT・Claude・Claude Code・Codexの接続手順', 'ChatGPT, Claude, Claude Code and Codex setup'),
    );
    if (store) guide.href = new URL(helpPath('guide'), siteOrigin + '/').href;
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
  let noteGoal = false;
  for (const goal of ['search', 'note'])
    box.addEventListener('truefav-setup-' + goal, () => {
      noteGoal = goal === 'note';
      setup?.updateGoal(noteGoal);
      box.open = true;
    });
  function updateStats(entry?: Remote) {
    box.toggleAttribute('data-configured', !!entry);
    if (checked?.key !== entry?.key) checked = undefined;
    renderStats(summary, entry, checked);
    if (enabled && entry?.allowed.length && !summary.classList.contains('is-warning')) {
      const quick = task(uiText('依頼を確認', 'Check requests'), async () => {
        // 折りたたまれた状態からでも、利用者が押したときだけ依頼を読み込む。
        if (!box.open || !reviewNow) {
          box.open = true;
          await draw();
        }
        await reviewNow?.();
      });
      quick.id = 'remote-quick-review';
      summary.append(quick);
    }
  }
  panelUpdates.remote = () => {
    void remoteState()
      .then((entry) => {
        updateStats(entry);
        if (!box.open || busy) return;
        // 通常の更新中には入力・発行したコード・承認の選択を残す。
        if (needsRedraw(rendered, entry)) run(draw);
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
        if (entry) render(entry);
        tell(failureMessage(error, !!(entry?.split || body.querySelector('#remote-split:checked'))), true);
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
      if (!body.childElementCount) run(draw);
    } else if (!busy) clear();
  };
  void remoteState()
    .then((entry) => {
      updateStats(entry);
      if (!enabled && !entry) box.remove();
    })
    .catch(() => tell(remoteWarning(), true));
}
