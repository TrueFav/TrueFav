import type { McpJob } from '../integrations/automation/contract';
import { phixivPlugin } from '../integrations/artwork';
import { currentLanguage, uiText } from '../lib/i18n';
import {
  acknowledgeMcpFile,
  mcpState,
  pauseMcpExport,
  stopMcpExport,
  type McpState,
} from '../lib/mcp-export';
import { panelUpdates, toast } from './dialogs';
import { button, el } from './elements';

export const mcpWarning = () =>
  uiText(
    'MCP用ファイルを更新できません。以前の内容が残っている可能性があります。AI連携で確認してください。',
    'MCP update failed. Older data may still be shared. Check AI settings.',
  );

export const mcpPaused = () =>
  uiText(
    'MCPの更新は休止中です。以前のファイルには共有内容が残っています。再開するには対応版で一度停止し、新しいファイルを選んでください。',
    'MCP updates are paused. The old file may still contain shared data. To restart, stop updates in a supported build and choose a new file.',
  );

export async function pauseSharingIfNeeded() {
  try {
    const state = await pauseMcpExport();
    if (state) toast(state.paused ? mcpPaused() : mcpWarning(), true);
  } catch {
    toast(mcpWarning(), true);
  }
}

export function mcpControls(panel: HTMLElement, job?: McpJob) {
  const box = el('details', 'recovery-panel mcp-export');
  const heading = el(
    'summary',
    'panel-title',
    uiText('MCP用ファイルの自動更新', 'Automatic MCP file updates'),
  );
  const controls = el('div');
  const status = el('p', 'field-hint');
  status.setAttribute('role', 'status');
  box.append(heading, controls, status);
  panel.append(box);

  let busy = false,
    active = false;

  const tell = (message: string, error = false) => {
    status.className = error ? 'recovery-error' : 'field-hint';
    status.textContent = message;
    if (error) box.open = true;
  };

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    controls.inert = true;
    tell(uiText('処理中…', 'Working…'));

    try {
      await work();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') tell('');
      else
        tell(
          active
            ? mcpWarning()
            : uiText(
                '新しい空の .jsonl ファイルを選び、書き込みを許可してください。',
                'Choose a new empty .jsonl file and allow writing.',
              ),
          true,
        );
    } finally {
      busy = controls.inert = false;
    }
  };

  const show = (state?: McpState) => {
    if (!!state !== active) panelUpdates.inbox?.();
    active = !!state;
    box.toggleAttribute('data-configured', active);
    controls.replaceChildren();
    delete controls.dataset.mcpEditing;
    tell('');

    // 以前書き出したファイルはプラグインを外しても残る。共有を停止するまで設定を示す。
    if (state?.phixiv && (!phixivPlugin || !job || state.paused || state.unverified)) {
      controls.append(
        el(
          'p',
          'field-hint',
          uiText('pixivの画像閲覧用リンクはオンです。', 'Viewing links for pixiv are on.'),
        ),
      );
      if (state.phixivImages)
        controls.append(
          el(
            'p',
            'field-hint',
            uiText('許可した作品の1枚目の画像URLも共有', 'Include the first image URL for approved works'),
          ),
        );
      if (phixivPlugin) controls.append(el('p', 'field-hint', phixivPlugin.mcp.trainingNotice()));
    }

    // 確認できなかったファイルには触れず、設定の記録だけを解除する。
    if (state?.unverified) {
      tell(
        uiText(
          '「{0}」への書き出しを確認できませんでした。自動更新は停止中です。共有内容が残っている可能性があります。AIとの接続を切り、ファイルを確認して、不要な場合は手動で削除してください。',
          'Could not confirm the export to “{0}”. Updates are off, but shared data may remain. Disconnect your AI client, check the file and delete it manually if no longer needed.',
          state.name,
        ),
        true,
      );
      controls.append(
        button(
          uiText('ファイルを確認したので設定を解除', 'I checked the file. Clear settings'),
          'button secondary small',
          () => void run(async () => show(await acknowledgeMcpFile(state))),
        ),
      );
      return;
    }

    // 共有停止とファイル確認は、更新機能を同梱しない版にも残す。
    const actions = el('div', 'recovery-actions');
    if (job && !state?.paused) {
      try {
        job.showSettings({ controls, actions, state, run, show, tell });
      } catch {
        // 追加機能の画面に問題があっても、既存の共有は停止できる。
        controls.replaceChildren();
        actions.replaceChildren();
        tell(mcpWarning(), true);
      }
    } else if (!state) {
      box.remove();
      return;
    } else {
      tell(mcpPaused(), true);
    }

    if (!state) return;
    actions.append(
      button(
        uiText('自動更新を停止', 'Stop automatic updates'),
        'button danger-quiet small',
        () =>
          void run(async () => {
            // 自動更新が止まっても、書き込み権限が失われているとファイルに古い内容が残る。
            const cleared = await stopMcpExport();
            if (job) show();
            else controls.replaceChildren();
            tell(
              cleared
                ? uiText(
                    '自動更新を停止し、MCP用ファイルを空にしました。',
                    'Updates stopped and the MCP file was cleared.',
                  )
                : uiText(
                    '自動更新を停止しました。以前のファイルが残っていれば手動で削除してください。',
                    'Updates stopped. Delete the old file manually if it still exists.',
                  ),
              !cleared,
            );
          }),
      ),
    );

    controls.append(
      el(
        'p',
        'field-hint',
        uiText(
          '{0} · {1}件 · 最終更新 {2}',
          '{0} · {1} cards · Last updated {2}',
          state.name,
          state.count,
          new Date(state.updatedAt).toLocaleString(currentLanguage()),
        ),
      ),
      el(
        'p',
        'field-hint',
        !job || state.paused
          ? uiText(
              '停止するとこのファイルの共有内容を消去します。',
              'Stopping clears the shared data from this file.',
            )
          : uiText(
              'MCPサーバーにこのファイルと --follow を指定してください。停止するとこのファイルの共有内容を消去します。',
              'Use this file with --follow on the MCP server. Stopping clears the shared data from this file.',
            ),
      ),
      actions,
    );

    if (job && !state.paused && state.problem) tell(mcpWarning(), true);
  };

  // 共有開始前の入力を、自動更新の通知で消さないようにする。
  panelUpdates.mcp = (state) => {
    if (controls.dataset.mcpEditing && state && !state.paused && !state.unverified) return;
    if (box.isConnected && !busy && (active || state)) show(state);
  };

  void mcpState()
    .then((state) => {
      if (state) box.open = true;
      show(state);
    })
    .catch(() => tell(mcpWarning(), true));
}
