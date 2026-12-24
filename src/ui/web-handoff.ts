import { isRegisteredProvider } from '../integrations/cloud';
import { backupBlob, InterruptedRestore } from '../lib/backup';
import type { CloudProvider } from '../lib/cloud-auth';
import { currentLanguage, uiText } from '../lib/i18n';
import { officialSite as website, storeId } from '../lib/launcher-protocol';
import { handoffSummary, subscribe } from '../lib/repository';
import { savedSyncProvider } from '../lib/sync';
import { userErrorMessage } from '../lib/user-error';
import {
  imageNoteCompatibilityNotice,
  pinBackupNotice,
  restoreLibrary,
  shortcutChoice,
  shortcutSummary,
} from './backup-flow';
import { dialog, toast } from './dialogs';
import { button, el, icon } from './elements';
import { cleanupTitle, offerCleanup, serveCleanup } from './handoff-cleanup';
import { isDemo, library, memoEditors, providerNames, type LibraryView } from './library-state';
import { showSettings } from './settings';
import { aiHandoffHelp } from './handoff-help';

const extension = 'chrome-extension://' + storeId;
const ready = 'truefav:handoff-ready:1';
const accept = 'truefav:handoff-accept:1';
// 旧版でもコピーと同期先の引き継ぎはできる。容量解放だけは双方の対応を確認する。
const readyWithCleanup = 'truefav:handoff-ready:2';
const acceptWithCleanup = 'truefav:handoff-accept:2';
const readyWithShortcuts = 'truefav:handoff-ready:3';
const acceptWithShortcuts = 'truefav:handoff-accept:3';
const readyWithPins = 'truefav:handoff-ready:4';
const acceptWithPins = 'truefav:handoff-accept:4';
const cleanupAccept = 'truefav:handoff-cleanup:1';
const received = 'truefav:handoff-received:1';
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
      (event.data !== accept &&
        event.data !== acceptWithCleanup &&
        event.data !== acceptWithShortcuts &&
        event.data !== acceptWithPins &&
        event.data !== cleanupAccept) ||
      event.ports.length !== 1
    )
      return;
    stop();
    window.opener = null;
    if (event.data === cleanupAccept) {
      exit.remove();
      panel.querySelector('h1')!.textContent = cleanupTitle();
      offerCleanup(event.ports[0], choices, status, received);
      return;
    }
    if (event.data === accept) {
      const notice = el(
        'aside',
        'launcher-note',
        uiText(
          '引き継ぎはできます。Web版の容量を解放するには、Chrome拡張版が0.19.4以降に更新されたら、拡張版の一覧を開き直してください。',
          'You can still transfer cards. To free up web app storage, reopen the extension library once Chrome has updated TrueFav to 0.19.4 or later.',
        ),
      );
      notice.id = 'handoff-update-extension';
      choices.before(notice);
    }
    void offerTransfer(event.ports[0], choices, status, event.data);
  }
  window.addEventListener('message', connect);
  // 合図に件数・設定などを含めない。相手の確認が済むまでは保存領域も読まない。
  if (opener) {
    // 同じ相手には送信した順で届く。新版は最初の合図でポートを確定し、旧版は次の合図だけを扱う。
    opener.postMessage(readyWithPins, extension);
    opener.postMessage(readyWithShortcuts, extension);
    opener.postMessage(readyWithCleanup, extension);
    opener.postMessage(ready, extension);
  } else {
    stop();
    status.textContent = failed();
  }
  return true;
}

async function offerTransfer(port: MessagePort, choices: HTMLElement, status: HTMLElement, protocol: string) {
  const supportsPins = protocol === acceptWithPins;
  const supportsShortcuts = supportsPins || protocol === acceptWithShortcuts;
  let ended = false;
  const transfer = new AbortController();
  const finish = (text: string, sent = false) => {
    if (ended) return;
    ended = true;
    transfer.abort();
    if (!sent) port.close();
    choices.replaceChildren();
    status.textContent = text;
    if (sent) {
      // 拡張側が受け取ったら元のタブへ戻る。旧版や自動で閉じられない環境にはボタンを残す。
      const retire = window.setTimeout(() => port.close(), 5000);
      port.onmessage = ({ data }) => {
        clearTimeout(retire);
        port.close();
        if (data === received) window.close();
      };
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
    const [{ count: total, hasImageNotes }, provider] = await Promise.all([
      handoffSummary(),
      savedSyncProvider(),
    ]);
    if (ended) return;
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
          port.postMessage({ provider, returnOnReceipt: true });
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
    const extras = shortcutChoice('handoff-shortcuts', !supportsPins);
    choices.append(
      el(
        'p',
        '',
        uiText(
          'メモ、タグ、記事本文、添付画像を含むカードを、この端末内で一度だけコピーします。Web版のカードは残ります。設定やログイン情報は含みません。',
          'Copy cards once on this device, including notes, tags, articles and attached images. The originals stay in the web app. Settings and sign-in details are excluded.',
        ),
      ),
      el(
        'p',
        'field-hint',
        supportsPins
          ? pinBackupNotice()
          : uiText(
              'この拡張版ではカードのピン留めをコピーできません。ピン留めも引き継ぐには拡張版を0.21.5以降に更新してください。',
              'This extension cannot copy card pins. Update it to 0.21.5 or later to transfer them.',
            ),
      ),
      // 旧プロトコルでは0.20.6の前後を判別できないため、必要な版を案内する。
      ...(hasImageNotes && !supportsPins ? [imageNoteCompatibilityNotice()] : []),
      ...(supportsShortcuts ? [extras.label] : []),
      copy,
      aiHandoffHelp(false),
    );

    async function sendCopy() {
      if (ended || copy.disabled) return;
      copy.disabled = true;
      choices.replaceChildren();
      status.textContent = uiText('バックアップを準備しています…', 'Preparing backup…');
      const unsubscribe = subscribe(() => transfer.abort());
      try {
        // バックアップと同じ範囲・形式を使い、端末内の専用ポートだけに渡す。
        const { file, stats } = await backupBlob(
          (n) => {
            status.textContent = uiText(
              '書き出し中… {0}件を処理しました。',
              'Exporting… {0} processed.',
              count(n),
            );
          },
          transfer.signal,
          {
            includeShortcuts: supportsShortcuts && extras.input.checked,
            legacyHandoff: !supportsPins,
          },
        );
        if (ended || transfer.signal.aborted || stats.count !== total) throw new Error();
        port.postMessage({ file, returnOnReceipt: true });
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

// 専用タブを閉じるだけでは、別のWeb版タブが選ばれることがある。
// 受信した拡張のタブを先に選ぶ。ほかの一覧は探さず、Web版からタブIDも受け取らない。
async function returnToHandoffTab(port: MessagePort) {
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab?.id !== undefined) {
      const active = await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(active?.windowId ?? tab.windowId, { focused: true });
    }
  } catch {
    // タブの自動切り替えができなくても、従来どおり受信を通知する。
  } finally {
    port.postMessage(received);
    port.close();
  }
}

export function releaseButton(view: LibraryView) {
  if (isDemo || location.origin !== extension || window !== window.top) return;
  const release = button(cleanupTitle(), 'button secondary', () => startTransfer(view));
  release.id = 'handoff-release';
  return release;
}

export function handoffButton(view: LibraryView, select: SelectProvider) {
  if (isDemo || location.origin !== extension || window !== window.top) return;
  return button(
    uiText('Web版から引き継ぐ', 'Transfer from the web app'),
    'button secondary handoff-open',
    () => startTransfer(view, select),
    'arrow',
  );
}

function startTransfer(view: LibraryView, select?: SelectProvider) {
  document.getElementById('handoff-complete')?.remove();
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
  const panel = dialog(select ? uiText('Web版から引き継ぐ', 'Transfer from the web app') : cleanupTitle());
  const session = new AbortController();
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
  function stop(acknowledge = false) {
    if (!waiting) return;
    waiting = false;
    session.abort();
    clearTimeout(timer);
    clearTimeout(startup);
    clearInterval(closed);
    window.removeEventListener('message', receive);
    window.removeEventListener('pagehide', expire);
    if (acknowledge && port) {
      void returnToHandoffTab(port);
      return;
    }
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
      (event.data !== ready &&
        event.data !== readyWithCleanup &&
        event.data !== readyWithShortcuts &&
        event.data !== readyWithPins) ||
      port
    )
      return;
    const compatible = event.data !== ready;
    if (!select && !compatible) {
      // 旧Web版に削除や取り込みを要求しない。専用タブだけ閉じて、拡張版で次の手順を案内する。
      stop();
      child.close();
      status.id = 'handoff-update-web';
      status.textContent = uiText(
        'Web版が古いため、カードは削除していません。公式Web版を0.19.4以降に更新し、Web版のタブをすべて閉じてから、もう一度お試しください。',
        'Your web app is out of date. No cards were removed. Update the official web app to 0.19.4 or later, close all web app tabs and try again.',
      );
      const retry = button(uiText('再試行', 'Retry'), 'button primary', () => startTransfer(view));
      retry.id = 'handoff-release-retry';
      footer.append(retry);
      return;
    }
    clearTimeout(startup);
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessageerror = expire;
    if (!select) {
      serveCleanup(port, session.signal, (target?: 'storage' | 'data' | 'ai') => {
        stop(true);
        close();
        if (target) showSettings(view, target);
      });
      child.postMessage(cleanupAccept, website, [channel.port2]);
      return;
    }
    port.onmessage = ({ data }) => {
      if (!waiting || !box.open) return;
      const autoReturn =
        data?.returnOnReceipt === true && (data.file instanceof Blob || isRegisteredProvider(data.provider));
      stop(autoReturn);
      if (data?.empty === true) {
        status.textContent = noCards();
      } else if (isRegisteredProvider(data?.provider)) {
        const provider: CloudProvider = data.provider;
        if (autoReturn) return select(provider);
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
    child.postMessage(
      event.data === readyWithPins
        ? acceptWithPins
        : event.data === readyWithShortcuts
          ? acceptWithShortcuts
          : compatible
            ? acceptWithCleanup
            : accept,
      website,
      [channel.port2],
    );
  }
  box.addEventListener('close', () => stop(), { once: true });
  window.addEventListener('pagehide', expire);
  window.addEventListener('message', receive);
}

async function importCopy(
  file: Blob,
  view: LibraryView,
  panel: ReturnType<typeof dialog>,
  status: HTMLElement,
) {
  const { box, body, footer, setDismissible } = panel;
  let committing = false;
  body.replaceChildren(status);
  try {
    const result = await restoreLibrary(
      file,
      (stats) =>
        new Promise<boolean>((resolve) => {
          if (!box.open || !stats.count) return resolve(false);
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
          if (stats.shortcuts) body.append(el('p', '', shortcutSummary(stats)));
          const cancel = () => resolve(false);
          const confirm = button(uiText('取り込む', 'Import'), 'button primary', () => {
            if (!box.open || committing) return;
            box.removeEventListener('close', cancel);
            if (library.transferring || library.loadFailed || memoEditors.size) return resolve(false);
            library.transferring = committing = true;
            setDismissible(false);
            footer.replaceChildren();
            resolve(true);
          });
          confirm.id = 'handoff-confirm';
          footer.append(confirm);
          box.addEventListener('close', cancel, { once: true });
        }),
      (message) => {
        if (!box.open && !committing) throw new Error();
        status.textContent = message;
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
    toast(result);
    const cleanup = releaseButton(view);
    if (cleanup) {
      document.getElementById('handoff-complete')?.remove();
      const notice = el('aside', 'launcher-note launcher-unavailable');
      notice.id = 'handoff-complete';
      cleanup.removeAttribute('id');
      notice.append(
        el(
          'span',
          '',
          uiText(
            'Web版にもカードが残っています。内容を照合してから、このPCのWeb版だけを整理できます。',
            'The web app still has a copy. Compare the two libraries before removing the web copy on this PC.',
          ),
        ),
        cleanup,
        button(uiText('閉じる', 'Close'), 'button text-button', () => notice.remove()),
      );
      document.querySelector('.topbar')?.after(notice);
    }
  } catch (error) {
    const partial = error instanceof InterruptedRestore;
    const message = partial
      ? uiText(
          'コピーが途中で止まりました。カード{0}件、記事本文{1}件は保存済みです。',
          'Copy interrupted. Saved {0} cards and {1} articles.',
          count(error.imported),
          count(error.restored),
        )
      : userErrorMessage(error, failed());
    if (box.open) {
      status.textContent = message;
      if (!committing) return;
      // 受け取ったBlobはこの画面が開いている間だけ保持。再検査して、もう一度承認を求める。
      body.replaceChildren(
        status,
        el(
          'p',
          'field-hint',
          uiText(
            '空き容量を確認してから再試行してください。保存済みのカードは上書きしません。この画面を閉じた場合は、Web版からもう一度コピーできます。',
            'Check available storage and retry. Saved cards are kept. If you close this dialog, copy from the web app again.',
          ),
        ),
      );
      const cancel = button(uiText('キャンセル', 'Cancel'), 'button secondary', panel.close);
      cancel.id = 'handoff-cancel';
      const retry = button(uiText('再試行', 'Retry'), 'button primary', () => {
        retry.remove();
        void importCopy(file, view, panel, status);
      });
      retry.id = 'handoff-retry';
      footer.replaceChildren(cancel, retry);
    } else if (committing) toast(message, true);
  } finally {
    if (committing) {
      library.transferring = false;
      setDismissible(true);
    }
  }
}
