// 端末が受け取れる外部の変更を、リモートとの照合後に一度だけ取り込む。
// 同期先の認証情報やカードは渡さない。追加された変更は通常の未送信分として扱う。
type Input = (canRun: () => boolean) => Promise<void>;
type Slot = { pull: Input; background: boolean };
const sources = new Set<Slot>();

export function registerSyncInput(pull: Input, background = false) {
  const slot = { pull, background };
  sources.add(slot);
  return () => {
    sources.delete(slot);
  };
}

export async function receiveSyncInput(active: () => boolean) {
  if (!sources.size || !active()) return;
  // 起動中のアプリにOSのジョブが届いても、2経路から同じ変更を取得しない。
  const slots = Array.from(sources).reverse();
  const current = slots.find((slot) => slot.background) ?? slots[0];
  let expired = false;
  const canRun = () => !expired && sources.has(current) && active();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    // 前面の同期をAI側のタイムアウトまで待たせない。AndroidのジョブはOS側で制限する。
    if (current.background) return await current.pull(canRun);
    const limit = new Promise<void>((resolve) => {
      timeout = setTimeout(() => {
        expired = true;
        resolve();
      }, 6000);
    });
    await Promise.race([current.pull(canRun), limit]);
  } catch {
    // 接続先の異なる機能が停止していても、通常のクラウド同期は完了させる。
  } finally {
    expired = true;
    clearTimeout(timeout);
  }
}
