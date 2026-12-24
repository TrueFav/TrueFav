import {
  CleanupBlocked,
  isDifferenceList,
  reviewWebCopy,
  verifyExtensionCopy,
  type CleanupProof,
} from '../lib/handoff-cleanup';
import { currentLanguage, uiText } from '../lib/i18n';
import { localLabel } from '../lib/local-care-labels';
import { button, el } from './elements';
import {
  aiHandoffHelp,
  backupWarning,
  differenceList,
  type CardDifference,
  type HandoffTarget,
} from './handoff-help';
import { library } from './library-state';

export const cleanupTitle = () => uiText('Web版の容量を解放', 'Free up web app storage');

function reason(error: unknown) {
  const issue =
    error instanceof CleanupBlocked
      ? error.issue
      : error instanceof Error && error.message === 'pending'
        ? 'pending'
        : undefined;
  switch (issue) {
    case 'offline':
      return localLabel.stopCleanup();
    case 'draft':
      return uiText(
        'Web版に未保存のメモがあります。下書きを復元して保存するか、不要な下書きを破棄してからお試しください。',
        'There are unsaved notes in the web app. Restore and save the drafts or discard them before continuing.',
      );
    case 'syncChanged':
      return uiText(
        '拡張版の同期状態が変わりました。同期を確認して、もう一度照合してください。',
        'Sync in the extension changed. Check sync and compare again.',
      );
    case 'open':
      return uiText(
        'このブラウザで開いているほかのTrueFavのWeb版を閉じ、もう一度お試しください。',
        'Close the other TrueFav web app tabs in this browser and try again.',
      );
    case 'pending':
      return uiText(
        'Web版に未送信の変更があるか、同期を確認できません。両方の同期を完了してからやり直してください。',
        'The web app has unsent changes or sync could not be verified. Finish syncing both libraries and try again.',
      );
    case 'original':
      return uiText(
        'Web版にこのPCのファイルとの関連付けがあります。ファイルへのアクセスを守るため、削除を中止しました。',
        'The web app has links to local files. Removal was stopped to preserve access to those files.',
      );
    case 'sharing':
      return uiText(
        'Web版でAI共有が設定されています。共有の更新や依頼の受け取りに使っている間は削除できません。',
        'AI sharing is configured in the web app. Removal is unavailable while it can update shared data or receive requests.',
      );
    case 'trash':
      return uiText(
        'Web版のゴミ箱にカードがあります。必要なカードを復元して引き継いでください。ゴミ箱の操作も同期されます。',
        'There are cards in the web app’s trash. Restore and transfer any you need. Changes to the trash also sync.',
      );
    case 'empty':
      return uiText(
        'このブラウザのWeb版には削除対象のカードがありません。',
        'There are no cards to remove from the web app in this browser.',
      );
    case 'changed':
      return uiText(
        '照合後にWeb版の内容が変わりました。もう一度、最初から照合してください。',
        'The web app changed after comparison. Start a new comparison.',
      );
    case 'mismatch':
      return uiText(
        '拡張版で同じ内容を確認できないカードや記事があります。両方の内容を確認し、同期または引き継ぎを済ませてください。',
        'Some cards or articles could not be matched in the extension. Check both libraries and finish syncing or transferring.',
      );
    default:
      return uiText(
        '安全に削除できることを確認できませんでした。両方のタブを開いたまま、もう一度お試しください。',
        'Could not verify that removal is safe. Keep both tabs open and try again.',
      );
  }
}

function deadline(signal: AbortSignal) {
  return AbortSignal.any([signal, AbortSignal.timeout(120000)]);
}

function nextMessage(port: MessagePort, signal: AbortSignal) {
  return new Promise<MessageEvent['data']>((resolve, reject) => {
    signal.throwIfAborted();
    const stop = () => {
      port.removeEventListener('message', receive);
      signal.removeEventListener('abort', stop);
      reject(signal.reason);
    };
    const receive = (event: MessageEvent) => {
      signal.removeEventListener('abort', stop);
      resolve(event.data);
    };
    port.addEventListener('message', receive, { once: true });
    signal.addEventListener('abort', stop, { once: true });
  });
}

// 拡張版は不一致の位置と同期・バックアップ案内の要否を返す。
// 両方が fields: 1 に対応する場合だけ、不一致の項目名も返す。
// 1つの専用ポートでプレビューと最終確認を1回ずつ。内容・ID・認証情報は渡さない。
export function serveCleanup(
  port: MessagePort,
  signal: AbortSignal,
  close: (target?: HandoffTarget) => void,
) {
  // 読み取り終了直後に戻るボタンが押されても、完了通知と取り違えない。
  port.onmessage = ({ data }) => {
    if (signal.aborted) return;
    if (data === 'return') close();
    if (data === 'storage' || data === 'data' || data === 'ai') close(data);
  };
  void (async () => {
    let salt: string | undefined;
    for (const final of [false, true]) {
      const data = await nextMessage(port, signal);
      if (
        data?.final !== final ||
        typeof data.salt !== 'string' ||
        data.salt.length !== 36 ||
        (salt && salt !== data.salt) ||
        !Array.isArray(data.cards) ||
        !data.cards.length ||
        !data.cards.every((value: unknown) => typeof value === 'string' && /^[\da-f]{64}$/.test(value))
      )
        throw new Error();
      salt = data.salt;
      const check = deadline(signal);
      let matched = false;
      let explaining = false;
      let missing: number[] = [];
      let warn = true;
      await verifyExtensionCopy(
        data.salt,
        data.cards,
        async (yes, positions, syncReady) => {
          check.throwIfAborted();
          matched = yes;
          missing = positions;
          warn = !syncReady || library.sync.status !== 'connected' || !!library.sync.pendingMemoCount;
          if (!yes && missing.length && data.fields === 1) {
            return {
              receive: () => {
                if (!explaining) {
                  explaining = true;
                  port.postMessage({ final, yes, missing, warn, fields: 1 });
                }
                return nextMessage(port, check);
              },
              send: (changes) => port.postMessage({ changes }),
            };
          }
          // 読み取りを終えるまで拡張版のデータは変更されない。操作待ちには持ち越さない。
          if (yes && final) {
            port.postMessage({ final, yes, missing, warn });
            if ((await nextMessage(port, check)) !== 'finished') throw new Error();
          }
        },
        check,
      );
      if (!explaining && (!final || !matched)) port.postMessage({ final, yes: matched, missing, warn });
      if (!matched) break;
    }
  })().catch(() => {
    if (signal.aborted) return;
    port.postMessage(null);
  });
}

function summary(proof: CleanupProof) {
  const unit = proof.bytes >= 1000000 ? 'MB' : 'KB';
  const amount = Math.max(0.1, proof.bytes / (unit === 'MB' ? 1000000 : 1000));
  const size = amount.toLocaleString(currentLanguage(), { maximumFractionDigits: 1 }) + ' ' + unit;
  return uiText(
    'カード{0}件と記事本文{1}件が拡張版と一致しました。削除するデータは約{2}です。',
    'Matched {0} cards and {1} articles in the extension. About {2} of data will be removed.',
    proof.cards.length.toLocaleString(currentLanguage()),
    proof.articles.toLocaleString(currentLanguage()),
    size,
  );
}

export function offerCleanup(port: MessagePort, choices: HTMLElement, status: HTMLElement, received: string) {
  const session = new AbortController();
  const salt = crypto.randomUUID();
  const leave = (target?: HandoffTarget) => {
    session.abort();
    port.postMessage(target ?? 'return');
    port.onmessage = ({ data }) => {
      if (data === received) window.close();
    };
    window.setTimeout(() => window.close(), 1500);
  };
  const back = button(uiText('拡張版に戻る', 'Return to the extension'), 'button secondary', () => leave());
  back.id = 'cleanup-return';
  const cancel = button(uiText('キャンセル', 'Cancel'), 'button secondary', () => leave());
  cancel.id = 'cleanup-cancel';
  window.addEventListener(
    'pagehide',
    () => {
      session.abort();
      port.close();
    },
    { once: true },
  );
  let differences: CardDifference[] = [];
  let warned = false;
  const blocked = (error: unknown) => {
    if (session.signal.aborted || status.id) return;
    status.id = 'cleanup-blocked';
    status.textContent = reason(error);
    choices.replaceChildren(back);
    if (differences.length) choices.prepend(differenceList(differences));
    if (error instanceof CleanupBlocked && error.issue === 'sharing') {
      const ai = button(
        uiText('拡張版のAI連携を開く', 'Open AI integration in the extension'),
        'button secondary',
        () => leave('ai'),
      );
      ai.id = 'cleanup-ai';
      choices.prepend(aiHandoffHelp(true), ai);
    }
  };
  port.onmessageerror = () => {
    blocked(null);
    session.abort();
  };
  port.onmessage = ({ data }) => {
    if (!data) {
      blocked(null);
      session.abort();
    }
  };

  async function review(expected?: CleanupProof) {
    const final = !!expected;
    status.textContent = uiText(
      'メモ、タグ、添付画像、記事本文を含めて照合しています…',
      'Comparing cards, including notes, tags, attached images and article text…',
    );
    choices.replaceChildren();
    const signal = deadline(session.signal);
    let matched = false;
    try {
      const proof = await reviewWebCopy(
        salt,
        expected,
        async (cards, labels) => {
          signal.throwIfAborted();
          port.postMessage({ salt, cards, final, fields: 1 });
          const result = await nextMessage(port, signal);
          if (
            result?.final !== final ||
            typeof result.yes !== 'boolean' ||
            typeof result.warn !== 'boolean' ||
            !Array.isArray(result.missing) ||
            result.missing.length > labels.length ||
            !Array.from<number>(result.missing).every(
              (i, j) =>
                Number.isInteger(i) && i >= 0 && i < labels.length && (!j || i > result.missing[j - 1]),
            ) ||
            (result.yes && (result.missing.length || result.fields !== undefined))
          )
            throw new Error();
          matched = result.yes;
          if (!matched) {
            differences = result.missing.map((i: number) => ({ label: labels[i] }));
            if (result.fields === 1 && differences.length) {
              let offset = 0;
              return {
                positions: result.missing,
                exchange: async (hashes) => {
                  port.postMessage(hashes);
                  const reply = await nextMessage(port, signal);
                  if (!Array.isArray(reply?.changes) || reply.changes.length !== hashes.length)
                    throw new Error();
                  for (const reasons of reply.changes) {
                    if (!isDifferenceList(reasons)) throw new Error();
                    differences[offset++].reasons = reasons;
                  }
                },
              };
            }
          }
          // 確認を読んでいる間に拡張版の同期が止まった場合も、警告を飛ばさない。
          if (final && matched && !warned && result.warn) throw new CleanupBlocked('syncChanged');
          warned = result.warn;
          return matched;
        },
        signal,
      );
      if (final) {
        status.id = 'cleanup-done';
        status.textContent = uiText(
          'このPCのWeb版からカードを削除しました。次回から拡張版を優先して開きます。',
          'Cards were removed from the web app on this PC. TrueFav will open the extension by default.',
        );
        choices.replaceChildren(back);
        return;
      }
      signal.throwIfAborted();
      status.textContent = summary(proof);
      const confirm = button(
        uiText('このPCのWeb版から削除', 'Remove from the web app on this PC'),
        'button danger',
      );
      confirm.id = 'cleanup-confirm';
      confirm.addEventListener('click', (event) => {
        if (event.isTrusted && confirm.isConnected && !session.signal.aborted) void review(proof);
      });
      choices.replaceChildren(
        el(
          'p',
          '',
          uiText(
            'このブラウザのWeb版の同期を停止して、照合したカードを削除します。拡張版、クラウド、スマホ、元のファイル、自動バックアップはそのままです。',
            'Sync will stop in this browser’s web app and the matched cards will be removed there. The extension, cloud, phone, original files and automatic backups are unchanged.',
          ),
        ),
        el(
          'p',
          '',
          uiText(
            'ピン留めは照合しません。ピン留めの記録はこのWeb版に残ります。必要なピンが拡張版にもあるか確認してください。',
            'Pins are not compared. Pin records stay in this web app. Check that the extension has the pins you need.',
          ),
        ),
        el(
          'p',
          '',
          uiText(
            'このPCのWeb版のメモ変更履歴とAIによる変更の取り消し履歴も消えます。この操作は取り消せません。次回から拡張版を優先して開きます。',
            'This also clears note history and the undo history for AI changes in the web app on this PC. Removal cannot be undone. TrueFav will open the extension by default.',
          ),
        ),
        cancel,
        confirm,
      );
      if (warned) choices.prepend(backupWarning(leave));
      cancel.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } catch (error) {
      blocked(error);
    } finally {
      if (final && matched) port.postMessage('finished');
    }
  }

  status.textContent = uiText(
    '同期のログイン画面を含め、ほかのWeb版のタブを閉じてください。このPCで、Web版の全カードが拡張版にあるか確認します。',
    'Close other web app tabs, including sign-in pages for sync. TrueFav will check on this PC that every web app card is in the extension.',
  );
  const check = button(uiText('照合する', 'Compare'), 'button primary');
  check.id = 'cleanup-check';
  check.addEventListener('click', (event) => {
    if (event.isTrusted && check.isConnected && !session.signal.aborted) void review();
  });
  choices.append(
    el(
      'p',
      '',
      uiText(
        '照合だけでは削除されません。通常のゴミ箱を使うと削除も同期されるのでご注意ください。',
        'Comparing does not delete anything. Using the regular trash also syncs deletions.',
      ),
    ),
    check,
    cancel,
  );
}
