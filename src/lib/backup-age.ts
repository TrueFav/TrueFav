// 前日との日付境界ではなく、丸一日が何回経過したかを数える。
// 時計が戻った場合は「今保存した」と誤って表示しない。
export function elapsedBackupDays(at: number, now = Date.now()) {
  if (!Number.isFinite(at) || !Number.isFinite(now) || at <= 0 || at > now) return;
  return Math.floor((now - at) / 86_400_000);
}
