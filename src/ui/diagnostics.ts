import { backupState } from '../lib/auto-backup';
import { pendingKind } from '../lib/client';
import { uiText } from '../lib/i18n';
import { diagnosticReport, usesSync } from '../lib/storage-health';
import { button, el, icon } from './elements';
import { feedbackPreview } from './feedback-preview';
import { library, web } from './library-state';
import { browserUsage, checkStatus } from './storage-health';
import { edition } from './edition';

// 外部に渡すのはテンプレート名だけ。診断情報は本人が確認してから必要な部分を貼り付ける。
function issueLink(template: 'bug_report' | 'feature_request', label: string, prompt: string) {
  const choice = el('div', 'issue-choice');
  const link = el('a', 'issue-link', label);
  link.href = 'https://github.com/TrueFav/TrueFav/issues/new?template=' + template + '.yml';
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  link.append(icon('external'));
  const guide = el('p', 'field-hint', prompt);
  guide.id = 'issue-guide-' + template;
  link.setAttribute('aria-describedby', guide.id);
  choice.append(link, guide);
  return choice;
}

export const feedbackLabel = () => uiText('不具合・要望', 'Bugs & suggestions');

// 入力中の設定を破棄せず、各タブの下に診断内容を表示する。再表示時だけ再取得する。
export function issuePreview(
  version: string,
  supported: boolean,
  mobileSync?: () => import('../lib/sync').SyncState,
) {
  const section = el('section', 'issue-preview');
  section.id = 'issue-preview';
  section.hidden = true;
  const heading = el('h3', 'panel-title', feedbackLabel());
  heading.tabIndex = -1;
  const diagnosticLabel = uiText('不具合報告用の診断情報', 'Diagnostics for bug reports');
  const { preview, copy, result, display } = feedbackPreview(
    diagnosticLabel,
    uiText('診断情報をコピー', 'Copy diagnostics'),
  );
  preview.rows = 10;
  const actions = el('div', 'health-actions');
  actions.append(
    issueLink(
      'bug_report',
      uiText('GitHubで不具合を報告', 'Report an issue on GitHub'),
      uiText(
        'どの画面で何をしたら、どうなりましたか？ 例「一覧でタグを選んでも表示が変わらない」',
        'Which screen, what did you do and what happened? For example, “Choosing a tag did not filter the list.”',
      ),
    ),
    issueLink(
      'feature_request',
      uiText('GitHubで改善を提案', 'Suggest an improvement on GitHub'),
      uiText(
        '迷ったところだけでも教えてください。例「スマホで保存した記事をPCで探す方法がわからない」',
        'Tell us where you got stuck. For example, “How do I find an article on my computer after saving it on my phone?”',
      ),
    ),
  );
  section.append(
    heading,
    el(
      'p',
      'field-hint',
      uiText(
        'GitHubの投稿は公開されます。再現手順には架空の例を使い、認証コードや個人情報を貼らないでください。',
        'GitHub reports are public. Use sample data for steps to reproduce. Omit personal details and access codes.',
      ),
    ),
    actions,
    el('h4', 'panel-title', diagnosticLabel),
    el(
      'p',
      'panel-description',
      uiText(
        '下の情報だけをコピーできます。カードの内容、URL、アカウント情報は含みません。自動送信はしません。',
        'Copy only the details below. They exclude card content, URLs and accounts. Nothing is sent automatically.',
      ),
    ),
    preview,
    copy,
    result,
  );

  let revision = 0;
  const trigger = button(feedbackLabel(), 'button secondary small issue-trigger', () => {
    if (!section.hidden) return close();
    void show();
  });
  trigger.setAttribute('aria-controls', section.id);
  trigger.setAttribute('aria-expanded', 'false');
  function close() {
    ++revision;
    section.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    display('');
  }
  async function show({ standalone = false } = {}) {
    const current = ++revision;
    section.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    // 専用画面ではダイアログの見出しを使い、先頭の案内までスクロールで飛ばさない。
    heading.hidden = standalone;
    if (!standalone) {
      heading.focus();
      heading.scrollIntoView({ block: 'start' });
    }
    display('');
    preview.placeholder = uiText('確認中…', 'Checking…');
    const sync = mobileSync ? mobileSync() : library.sync;
    const [backup, percent, pending] = await Promise.all([
      checkStatus(backupState),
      browserUsage(),
      usesSync(sync) ? checkStatus(pendingKind) : undefined,
    ]);
    if (current !== revision || !section.isConnected) return;
    const report = diagnosticReport({
      version,
      mobile: !!mobileSync,
      web,
      edition,
      userAgent: navigator.userAgent,
      sync,
      pending,
      backup,
      supported,
      percent,
      loadFailed: library.loadFailed,
    });
    display(report);
  }
  return { section, trigger, show, close };
}
