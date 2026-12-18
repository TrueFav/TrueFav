import { isRegisteredProvider } from '../integrations/cloud';
import { restoreBackup, writeBackup } from '../lib/backup';
import type { CloudProvider } from '../lib/cloud-auth';
import { currentLanguage, uiText } from '../lib/i18n';
import { listLibraryPosts, subscribe } from '../lib/repository';
import { savedSyncProvider } from '../lib/sync';
import { userErrorMessage } from '../lib/user-error';
import { dialog, toast } from './dialogs';
import { button, el, icon } from './elements';
import { isDemo, library, memoEditors, providerNames, type LibraryView } from './library-state';

const website = 'https://truefav.github.io';
const extension = 'chrome-extension://fccbmenenimjnpoimmbdpjmdbelmikeo';
const ready = 'truefav:handoff-ready:1';
const accept = 'truefav:handoff-accept:1';
const count = (n: number) => n.toLocaleString(currentLanguage());
const noCards = () =>
  uiText(
    'このブラウザのWeb版にはカードがありません。以前使っていたプロファイルを確認してください。',
    'No cards found in this browser. Check the profile you used before.',
  );
const failed = () =>
  uiText(
    '引き継ぎを完了できませんでした。両方のタブを開いたままやり直すか、バックアップを取り込んでください。',
    'Could not finish the transfer. Retry with both tabs open or import a backup.',
  );
const returnToExtension = () =>
  uiText(
    '拡張版のタブに戻って、内容を確認してください。',
    'Return to the extension tab to review the transfer.',
  );

// 通常の一覧やデモでは起動しない。専用タブはクラウド同期もAI共有も開始しない。
export function handoffPage(app: HTMLElement) {
  if (
    location.origin !== website ||
    location.pathname !== '/handoff.html' ||
    location.search ||
    location.hash ||
    window !== window.top
  )
    return false;
  const opener = window.opener;
  const panel = el('main', 'handoff-card');
  const heading = el('div', 'handoff-heading');
  heading.append(icon('heart'), el('strong', '', 'TrueFav'));
  const status = el('p');
  status.setAttribute('role', 'status');
  const choices = el('div', 'handoff-choices');
  const exit = button(uiText('Web版を開く', 'Open web app'), 'button text-button', () => {
    location.replace('/index.html');
  });
  panel.append(
    heading,
    el('h1', '', uiText('Web版から引き継ぐ', 'Transfer from the web app')),
    status,
    choices,
    exit,
  );
  app.classList.add('handoff-page');
  app.replaceChildren(panel);
  status.textContent = uiText('拡張版を確認中…', 'Checking the extension…');

  const stop = () => {
    window.removeEventListener('message', connect);
    clearTimeout(timeout);
  };
  const timeout = window.setTimeout(() => {
    stop();
    status.textContent = failed();
  }, 10000);
  function connect(event: MessageEvent) {
    if (
      !opener ||
      !event.isTrusted ||
      event.source !== opener ||
      event.origin !== extension ||
      event.data !== accept ||
      event.ports.length !== 1
    )
      return;
    stop();
    window.opener = null;
    void offerTransfer(event.ports[0], choices, status);
  }
  window.addEventListener('message', connect);
  // 合図に件数・設定などを含めない。相手の確認が済むまでは保存領域も読まない。
  if (opener) opener.postMessage(ready, extension);
  else {
    stop();
    status.textContent = failed();
  }
  return true;
}

async function offerTransfer(port: MessagePort, choices: HTMLElement, status: HTMLElement) {
  let ended = false;
  const finish = (text: string, sent = false) => {
    if (ended) return;
    ended = true;
    port.close();
    choices.replaceChildren();
    status.textContent = text;
    if (sent) {
      const back = button(
        uiText('このタブを閉じて拡張版に戻る', 'Close this tab and return to the extension'),
        'button primary',
        () => window.close(),
        'arrow',
      );
      back.id = 'handoff-back';
      choices.append(back);
    }
  };
  port.onmessage = () => finish(failed());
  window.addEventListener(
    'pagehide',
    () => {
      if (!ended) port.postMessage(null);
      finish(failed());
    },
    { once: true },
  );
  try {
    const [cards, provider] = await Promise.all([listLibraryPosts(), savedSyncProvider()]);
    if (ended) return;
    const total = cards.length;
    if (!total && !provider) {
      port.postMessage({ empty: true });
      finish(noCards(), true);
      return;
    }
    status.textContent = total
      ? uiText(
          'このブラウザのWeb版にカードが{0}件あります。',
          'Found {0} cards in the web app in this browser.',
          count(total),
        )
      : noCards();
    if (provider) {
      const cloud = button(
        uiText('同じクラウドを使う', 'Use the same cloud storage'),
        'button primary',
        () => {
          port.postMessage({ provider });
          finish(returnToExtension(), true);
        },
        'cloud',
      );
      cloud.id = 'handoff-cloud';
      choices.append(
        el(
          'p',
          '',
          uiText(
            '同期先に{0}が設定されています。拡張版にサービス名だけを渡します。ログインは別に必要です。',
            'The web app is set up for {0}. Only the service name is passed to the extension. Sign in separately.',
            providerNames[provider],
          ),
        ),
        cloud,
      );
    }
    if (!total) return;
    const copy = button(
      uiText('カードをコピー', 'Copy cards'),
      provider ? 'button secondary' : 'button primary',
      () => void sendCopy(),
      'arrow',
    );
    copy.id = 'handoff-copy';
    choices.append(
      el(
        'p',
        '',
        uiText(
          'メモ、タグ、記事本文、添付画像を含むカードを、この端末内で一度だけコピーします。Web版のカードは残ります。設定やログイン情報は含みません。',
          'Copy cards once on this device, including notes, tags, articles and attached images. The originals stay in the web app. Settings and sign-in details are excluded.',
        ),
      ),
      copy,
    );

    async function sendCopy() {
      if (ended || copy.disabled) return;
      copy.disabled = true;
      choices.replaceChildren();
      status.textContent = uiText('バックアップを準備しています…', 'Preparing backup…');
      let changed = false;
      const unsubscribe = subscribe(() => {
        changed = true;
      });
      try {
        // バックアップと同じ範囲・形式を使い、端末内の専用ポートだけに渡す。
        const chunks: Blob[] = [];
        const stats = await writeBackup(
          async (chunk) => {
            if (ended || changed) throw new Error();
            chunks.push(chunk);
          },
          (n) => {
            status.textContent = uiText(
              '書き出し中… {0}件を処理しました。',
              'Exporting… {0} processed.',
              count(n),
            );
          },
        );
        if (ended || changed || stats.count !== total) throw new Error();
        port.postMessage({ file: new Blob(chunks) });
        finish(returnToExtension(), true);
      } catch {
        if (!ended) port.postMessage(null);
        finish(failed());
      } finally {
        unsubscribe();
      }
    }
  } catch {
    if (!ended) port.postMessage(null);
    finish(failed());
  }
}

type SelectProvider = (provider: CloudProvider) => void;

export function handoffButton(view: LibraryView, select: SelectProvider) {
  if (isDemo || location.origin !== extension || window !== window.top) return;
  return button(
    uiText('Web版から引き継ぐ', 'Transfer from the web app'),
    'button secondary handoff-open',
    () => {
      if (library.loadFailed || library.transferring || memoEditors.size) {
        toast(
          uiText(
            '編集中のメモや進行中の処理を終え、一覧を読み込んでからやり直してください。',
            'Finish any edits or ongoing operations and reload the library before trying again.',
          ),
          true,
        );
        return;
      }
      startTransfer(view, select);
    },
    'arrow',
  );
}

function startTransfer(view: LibraryView, select: SelectProvider) {
  const panel = dialog(uiText('Web版から引き継ぐ', 'Transfer from the web app'));
  const { box, body, footer, close } = panel;
  box.classList.add('handoff-dialog');
  const status = el('p');
  status.setAttribute('role', 'status');
  status.textContent = uiText(
    '新しいタブでWeb版を確認してください。開かない場合は、ポップアップを許可してやり直してください。',
    'Check the web app in the new tab. If it does not open, allow pop-ups and try again.',
  );
  body.append(status);
  const cancel = button(uiText('キャンセル', 'Cancel'), 'button secondary', close);
  cancel.id = 'handoff-cancel';
  footer.append(cancel);
  const child = window.open(website + '/handoff.html', '_blank');
  if (!child) return;
  let port: MessagePort | undefined;
  let waiting = true;
  const timer = window.setTimeout(expire, 600000);
  const startup = window.setTimeout(expire, 30000);
  const closed = window.setInterval(() => {
    if (!child || child.closed) expire();
  }, 1000);
  function stop() {
    waiting = false;
    clearTimeout(timer);
    clearTimeout(startup);
    clearInterval(closed);
    window.removeEventListener('message', receive);
    window.removeEventListener('pagehide', expire);
    port?.postMessage(null);
    port?.close();
  }
  function expire() {
    if (!waiting) return;
    stop();
    status.textContent = failed();
  }
  function receive(event: MessageEvent) {
    if (
      !child ||
      !box.open ||
      !event.isTrusted ||
      event.source !== child ||
      event.origin !== website ||
      event.data !== ready ||
      port
    )
      return;
    clearTimeout(startup);
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessageerror = expire;
    port.onmessage = ({ data }) => {
      if (!waiting || !box.open) return;
      stop();
      if (data?.empty === true) {
        status.textContent = noCards();
      } else if (isRegisteredProvider(data?.provider)) {
        const provider: CloudProvider = data.provider;
        status.textContent = uiText(
          'Web版の同期先は{0}です。設定を開くだけでは拡張版の接続先は変わりません。',
          'The web app uses {0}. Opening settings does not change the extension’s connection.',
          providerNames[provider],
        );
        const sync = button(
          uiText('保存先と同期', 'Storage & sync'),
          'button primary',
          () => select(provider),
          'cloud',
        );
        sync.id = 'handoff-sync';
        footer.append(sync);
      } else if (data?.file instanceof Blob) {
        void importCopy(data.file, view, panel, status);
      } else status.textContent = failed();
    };
    child.postMessage(accept, website, [channel.port2]);
  }
  box.addEventListener('close', stop, { once: true });
  window.addEventListener('pagehide', expire);
  window.addEventListener('message', receive);
}

async function importCopy(
  file: Blob,
  view: LibraryView,
  { box, body, footer, setDismissible }: ReturnType<typeof dialog>,
  status: HTMLElement,
) {
  let committing = false;
  let total = 0;
  status.textContent = uiText('ファイルを確認中… {0}件を確認しました。', 'Checking file… {0} checked.', '0');
  try {
    const result = await restoreBackup(
      file,
      (stats) =>
        new Promise<boolean>((resolve) => {
          if (!box.open || !stats.count) return resolve(false);
          total = stats.count;
          status.textContent = uiText(
            'カード{0}件、記事本文{1}件を確認しました。',
            'Verified {0} cards and {1} articles.',
            count(stats.count),
            count(stats.articles),
          );
          body.append(
            el(
              'p',
              '',
              uiText(
                '既存のカードは上書きせず、未取得の本文だけ補います。ゴミ箱や削除済みのカードは復活しません。',
                'Existing cards are kept. Only missing article text is filled in. Trashed or deleted cards stay deleted.',
              ),
            ),
            el(
              'p',
              'field-hint',
              uiText(
                '取り込んだカードにも、拡張版の同期やAI共有の設定が適用されます。',
                'Imported cards are subject to the extension’s sync and AI sharing settings.',
              ),
            ),
          );
          const confirm = button(uiText('取り込む', 'Import'), 'button primary', () => {
            if (!box.open || committing) return;
            if (library.transferring || library.loadFailed || memoEditors.size) return resolve(false);
            library.transferring = committing = true;
            setDismissible(false);
            footer.replaceChildren();
            status.textContent = uiText('復元中…', 'Restoring…');
            resolve(true);
          });
          confirm.id = 'handoff-confirm';
          footer.append(confirm);
          box.addEventListener('close', () => resolve(false), { once: true });
        }),
      (phase, n) => {
        if (!box.open && !committing) throw new Error();
        if (phase === 'check')
          status.textContent = uiText(
            'ファイルを確認中… {0}件を確認しました。',
            'Checking file… {0} checked.',
            count(n),
          );
        else
          status.textContent = uiText(
            '復元中… {1}件中{0}件を処理しました。',
            'Restoring… {0} of {1} processed.',
            count(n),
            count(total),
          );
      },
    );
    if (!result) {
      if (box.open) {
        footer.querySelector('#handoff-confirm')?.remove();
        status.textContent = failed();
      }
      return;
    }
    await view.refresh();
    box.close();
    if (library.loadFailed) return;
    toast(
      uiText(
        '追加 {0}件、本文復元 {1}件、スキップ {2}件。',
        'Cards added ({0}) · Articles restored ({1}) · Skipped ({2})',
        count(result.imported),
        count(result.restored),
        count(result.skipped),
      ),
    );
  } catch (error) {
    const message = userErrorMessage(error, failed());
    if (box.open) status.textContent = message;
    else if (committing) toast(message, true);
  } finally {
    if (committing) {
      library.transferring = false;
      setDismissible(true);
    }
  }
}
