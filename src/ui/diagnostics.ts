import { backupState } from '../lib/auto-backup';
import { countPending } from '../lib/client';
import { uiText } from '../lib/i18n';
import { diagnosticReport, usesSync } from '../lib/storage-health';
import { button, el, icon } from './elements';
import { library, web } from './library-state';
import { browserUsage, checkStatus } from './storage-health';
import { edition } from './edition';

// 入力中の設定を破棄せず、各タブの下に診断内容を表示する。再表示時だけ再取得する。
export function issuePreview(version: string, supported: boolean) {
  const section = el('section', 'issue-preview');
  section.id = 'issue-preview';
  section.hidden = true;
  const heading = el('h3', 'panel-title', uiText('不具合報告用の診断情報', 'Diagnostics for bug reports'));
  heading.tabIndex = -1;
  const preview = el('textarea', 'text-input');
  preview.rows = 8;
  preview.readOnly = true;
  preview.spellcheck = false;
  preview.setAttribute('aria-label', heading.textContent!);
  const result = el('p', 'field-hint');
  result.setAttribute('role', 'status');
  const actions = el('div', 'health-actions');
  const copy = button(uiText('診断情報をコピー', 'Copy diagnostics'), 'button primary small', async () => {
    const current = revision;
    try {
      await navigator.clipboard.writeText(report);
      if (current !== revision || !section.isConnected) return;
      result.textContent = uiText('コピーしました。', 'Copied.');
    } catch {
      if (current !== revision || !section.isConnected) return;
      preview.focus();
      preview.select();
      result.textContent = uiText('選択した内容を手動でコピーしてください。', 'Copy the selection manually.');
    }
  });
  const link = el('a', 'issue-link', uiText('GitHubで不具合を報告', 'Report an issue on GitHub'));
  link.href = 'https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml';
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  link.append(icon('external'));
  actions.append(copy, link);
  section.append(
    heading,
    el(
      'p',
      'panel-description',
      uiText(
        '下の情報だけをコピーできます。カードの内容、URL、アカウント情報は含みません。自動送信はしません。',
        'Copy only the details below. They exclude card content, URLs and accounts. Nothing is sent automatically.',
      ),
    ),
    preview,
    actions,
    result,
    el(
      'p',
      'field-hint',
      uiText(
        'GitHubの投稿は公開されます。再現手順には架空の例を使い、認証コードや個人情報を貼らないでください。',
        'GitHub reports are public. Use sample data for steps to reproduce. Omit personal details and access codes.',
      ),
    ),
  );

  let report = '';
  let revision = 0;
  const trigger = button(
    uiText('不具合の報告', 'Report a bug'),
    'button secondary small issue-trigger',
    () => {
      if (!section.hidden) return close();
      void show();
    },
  );
  trigger.setAttribute('aria-controls', section.id);
  trigger.setAttribute('aria-expanded', 'false');
  function close() {
    ++revision;
    section.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    report = preview.value = '';
    preview.style.height = '';
    result.textContent = '';
  }
  async function show() {
    const current = ++revision;
    section.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    heading.focus();
    heading.scrollIntoView({ block: 'start' });
    copy.disabled = true;
    preview.placeholder = uiText('確認中…', 'Checking…');
    const sync = library.sync;
    const [backup, percent, pending] = await Promise.all([
      checkStatus(backupState),
      browserUsage(),
      usesSync(sync) ? checkStatus(countPending) : undefined,
    ]);
    if (current !== revision || !section.isConnected) return;
    report = diagnosticReport({
      version,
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
    preview.value = report;
    // 狭い画面でも、コピーされる最後の行まで隠れないようにする。
    preview.style.height = preview.scrollHeight + 2 + 'px';
    copy.disabled = false;
  }
  return { section, trigger, close };
}
