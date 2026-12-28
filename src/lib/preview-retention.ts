// すぐにスクロールを戻したときは読み込み済みの枠を再利用する。
// 操作した枠は件数で追い出さず、従来どおり待ち時間だけで解放する。
export function createPreviewRetention(limit: number, graceMs: number) {
  const recent = new Set<() => void>();
  let scheduled: ReturnType<typeof setTimeout> | undefined;

  // 画面を戻すとき、先に画面外へ出る枠の通知が届くことがある。
  // 同じスクロールで画面内に戻った枠を待機列から外してから古い順に解放する。
  function trimOverflow() {
    scheduled = undefined;
    for (const trim of recent) {
      if (recent.size <= limit) break;
      trim();
    }
  }

  return function retain(expire: () => void, inUse: () => boolean) {
    const timer = setTimeout(() => {
      recent.delete(trim);
      expire();
    }, graceMs);

    function cancel() {
      clearTimeout(timer);
      recent.delete(trim);
    }

    function trim() {
      recent.delete(trim);
      if (inUse()) return;
      clearTimeout(timer);
      expire();
    }

    if (!inUse()) {
      recent.add(trim);
      if (recent.size > limit) scheduled ??= setTimeout(trimOverflow, 0);
    }
    return cancel;
  };
}
