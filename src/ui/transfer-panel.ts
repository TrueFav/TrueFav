import { uiText } from '../lib/i18n';
import { migrationFileTypes } from '../integrations/migrations';
import { rememberFailure } from '../lib/storage-health';
import { cardTransfer } from '../lib/transfer';
import { userErrorMessage } from '../lib/user-error';
import type { RestoreProgress as Progress } from './backup-flow';
import { panelUpdates, toast } from './dialogs';
import { isDemo, library, type LibraryView } from './library-state';
import { appendExports } from './transfer-export';
import { appendImports } from './transfer-import';

type Operation = 'backup' | 'encrypted' | 'html' | 'export' | 'import' | 'undo';
type Report = (operation: Operation, message: string, state: 'busy' | 'done' | 'error') => void;
type Work = (progress: Progress) => Promise<string>;
export type RunTransfer = (operation: Operation, initial: string, work: Work) => Promise<void>;

// タブを切り替えると設定欄が作り直される。作業中だけ、最新の欄に進捗を引き継ぐ。
let active: { operation: Operation; message: string; report: Report } | undefined;

// 形式の数が変わっても、表示名とファイル選択欄が同じ登録表を使う。
function formatList(labels: string[], conjunction: string) {
  if (!labels.length) return '';
  if (labels.length === 1) return labels[0];
  return labels.slice(0, -1).join(uiText('・', ', ')) + conjunction + labels.at(-1);
}

function transferError(error: unknown, operation: Operation) {
  if (operation === 'undo')
    return uiText(
      '取り込みを取り消せませんでした。もう一度お試しください。',
      'Could not undo the import. Please try again.',
    );
  if (operation === 'import') {
    // 構文エラーには、取り込んだファイルの一部が含まれることがある。
    if (error instanceof SyntaxError || error instanceof TypeError)
      return uiText(
        'ファイルを読み取れません。形式を確認するか、別のコピーを選んでください。',
        'Could not read the file. Check the format or choose another copy.',
      );
    if (error instanceof DOMException)
      return uiText(
        '取り込みが止まりました。ファイルと空き容量を確認し、同じファイルを選び直してください。',
        'Import stopped. Check the file and available space, then select it again.',
      );
  } else if (error instanceof DOMException) {
    return uiText(
      '書き出しが止まりました。保存先の権限と空き容量を確認して、もう一度お試しください。',
      'Export stopped. Check write access and available space, then try again.',
    );
  }
  // 途中まで復元できた件数や、MCPの上書きを防いだ場合の案内はそのまま残す。
  return userErrorMessage(
    error,
    uiText('バックアップを処理できませんでした。', 'Couldn’t process the backup.'),
  );
}

export function backupControls(panel: HTMLElement, { refresh }: LibraryView, transfer = cardTransfer) {
  const labels = transfer.formats.map(({ label }) => label);
  const names = formatList(labels, uiText('・', ' and '));
  const accepted = formatList(
    [
      ...new Set([
        '.tfbackup',
        'JSONL',
        'HTML',
        ...migrationFileTypes.exclusive.labels,
        ...labels,
        ...migrationFileTypes.shared.labels,
      ]),
    ],
    uiText('・', ' or '),
  );
  const run: RunTransfer = (...args) => perform(...args);
  const output = appendExports(panel, transfer, names, run);
  const input = appendImports(panel, transfer, accepted, run, refresh);
  const controls = { ...output.controls, ...input.controls };
  const focusTargets = [...input.focusTargets, ...output.focusTargets];
  for (const target of [output.status, input.status]) {
    target.setAttribute('role', 'status');
    target.setAttribute('aria-atomic', 'true');
  }

  const report: Report = (operation, message, state) => {
    const importing = operation === 'import' || operation === 'undo';
    const target = importing ? input.status : output.status;
    const other = importing ? output.status : input.status;
    const busy = state === 'busy';
    other.textContent = '';
    target.textContent = message;
    target.dataset.state = state;
    input.setBusy(busy);
    output.setBusy(busy);
    const control = controls[operation];
    if (busy) control.setAttribute('aria-busy', 'true');
    else control.removeAttribute('aria-busy');

    // 閉じたタブの結果だけトーストに回し、同じ内容を二度読み上げない。
    if (!busy && !target.isConnected) toast(message, state === 'error');
  };

  const perform = transferRunner(report, focusTargets, input);
}

export function transferRunner(
  report: Report,
  focusTargets: HTMLElement[],
  input: { clearFiles(): void; clearUndo(): void },
): RunTransfer {
  // 画像を含む全件の読み込みが並行して走らないよう、各形式の書き出しにも同じ制御を使う。
  async function run(operation: Operation, initial: string, work: Work) {
    if (isDemo && operation !== 'export') return;
    if (library.transferring) {
      input.clearFiles();
      toast(uiText('バックアップの処理が終わるまでお待ちください。', 'Wait for the backup to finish.'));
      return;
    }

    const focused = focusTargets.find((node) => node === document.activeElement);
    const job = { operation, report, message: initial };
    active = job;
    if (operation === 'import') input.clearUndo();
    library.transferring = true;
    try {
      job.report(operation, initial, 'busy');
      let lastUpdate = performance.now();
      const message = await work((text, phaseChanged) => {
        job.message = text;
        // 細かな件数を読み上げ続けない。処理の切り替わりと完了はすぐ伝える。
        if (!phaseChanged && performance.now() - lastUpdate < 750) return;
        lastUpdate = performance.now();
        job.report(operation, text, 'busy');
      });
      job.report(operation, message, 'done');
    } catch (error) {
      rememberFailure(error);
      job.report(operation, transferError(error, operation), 'error');
    } finally {
      active = undefined;
      library.transferring = false;
      panelUpdates.protection?.();
      // 同じファイルでの再試行を可能にし、処理中に移動したフォーカスは奪わない。
      input.clearFiles();
      if (focused?.isConnected && document.activeElement === document.body)
        focused.focus({ preventScroll: true });
    }
  }

  if (active) {
    active.report = report;
    report(active.operation, active.message, 'busy');
  }
  return run;
}
