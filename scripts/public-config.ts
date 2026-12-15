// この設定は配布する JavaScript に読み込まれる。項目が増えたら用途を確認してから許可する。
export function publicConfig(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('設定ファイルには公開用のIDを指定してください。');

  const keys = ['googleClientId', 'dropboxAppKey'];
  if (Object.keys(value).some((key) => !keys.includes(key)))
    throw new Error('設定できる項目は googleClientId と dropboxAppKey だけです。');

  const config = value as Record<string, unknown>;
  function field(name: string) {
    const raw = config[name];
    if (raw === undefined) return '';
    if (typeof raw !== 'string') throw new Error(name + ' は文字列で指定してください。');
    return raw.trim();
  }

  // クラウドを利用しないときは、どちらも空欄でよい。
  const googleClientId = field('googleClientId');
  const dropboxAppKey = field('dropboxAppKey');

  if (googleClientId && !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleClientId))
    throw new Error('GoogleのクライアントIDの形式が正しくありません。');
  if (dropboxAppKey && !/^[a-zA-Z0-9_-]{5,128}$/.test(dropboxAppKey))
    throw new Error('Dropboxのアプリキーの形式が正しくありません。');

  return { googleClientId, dropboxAppKey };
}
