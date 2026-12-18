export const shareDaysOptions = [7, 30, 90] as const;
export type ShareDays = (typeof shareDaysOptions)[number];

// 古い接続や未知の値で有効期間を延長しない。
export function sharingExpiresAt(state: { updatedAt: number; shareDays?: ShareDays }) {
  const days = state.shareDays === 30 || state.shareDays === 90 ? state.shareDays : 7;
  return state.updatedAt + days * 86_400_000;
}
