// 公開する情報は版番号に限定する。旧アプリが読む android と ios は文字列または null のまま。
export type MobileRelease = {
  android: string | null;
  ios: string | null;
  androidVersionCode?: number;
  androidDebugVersionCode?: number;
};

export function validBuildCode(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_100_000_000;
}

function version(value: unknown) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value))
    throw Error('Invalid mobile version');
  return value;
}

export function mobileRelease(value: unknown): MobileRelease {
  if (!value || typeof value !== 'object') throw Error('Invalid mobile release');
  const raw = value as Record<string, unknown>;
  const result: MobileRelease = { android: version(raw.android), ios: version(raw.ios) };
  for (const field of ['androidVersionCode', 'androidDebugVersionCode'] as const) {
    if (raw[field] === undefined) continue;
    if (!result.android || !validBuildCode(raw[field])) throw Error('Invalid Android build');
    result[field] = raw[field];
  }
  return result;
}
