// 同期するタブは Web Locks で決まる。この通知は待機中の表示にだけ使う。
// アカウント、カード、エラー本文は別タブへ送らない。
const states = ['local', 'connecting', 'syncing', 'connected', 'error', 'review'] as const;
type OwnerStatus = (typeof states)[number];
export type OtherTabStatus = OwnerStatus | 'unknown';

export function watchSyncTab(onChange: (status: OtherTabStatus) => void) {
  let channel: BroadcastChannel | undefined;
  let ownStatus: OwnerStatus | undefined;
  let reported: OtherTabStatus | undefined;

  function report(status: OtherTabStatus) {
    if (ownStatus || status === reported) return;
    reported = status;
    onChange(status);
  }

  // 起動直後はどのタブも一度ロックを待つ。通常の起動では待機案内を出さない。
  const timer = setTimeout(() => {
    if (!reported) report('unknown');
  }, 400);

  function ask() {
    if (!ownStatus) channel?.postMessage('status?');
  }

  try {
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('truefav-sync-status');
      channel.onmessage = ({ data }) => {
        if (data === 'status?' && ownStatus) channel?.postMessage(ownStatus);
        else if (states.includes(data)) report(data);
      };
      window.addEventListener('pageshow', ask);
      ask();
    }
  } catch {
    // 通知を使えないブラウザでも、同期やロックの引き継ぎを妨げない。
    channel?.close();
    channel = undefined;
  }

  return {
    announce(status: OwnerStatus) {
      clearTimeout(timer);
      if (status === ownStatus) return;
      ownStatus = status;
      channel?.postMessage(status);
    },
    close() {
      clearTimeout(timer);
      if (typeof window !== 'undefined') window.removeEventListener('pageshow', ask);
      channel?.close();
    },
  };
}
