import { GOOGLE_SCOPES } from '../src/lib/drive-scope.ts';

export function configureDrive(manifest, clientId) {
  if (clientId) manifest.oauth2 = { client_id: clientId, scopes: GOOGLE_SCOPES };
  else delete manifest.oauth2;
}

// Chrome Identity handles OAuth. Also narrow the unused web flow shipped in
// remotestoragejs beta.10 so it cannot ask for wider access after a 401.
export function scopeDriveAdapter(code, id) {
  if (!id.replaceAll('\\', '/').endsWith('/remotestoragejs/release/remotestorage.js')) return;
  const scoped = code.replace(
    /(["'])https:\/\/www\.googleapis\.com\/auth\/drive\1/g,
    JSON.stringify(GOOGLE_SCOPES[0]),
  );
  if (!scoped.includes(GOOGLE_SCOPES[0]))
    throw new Error('Review Google Drive OAuth scopes for this version of remotestoragejs.');
  // beta.10 の3種類の転送先は、configure 時に認証を localStorage にも複製する。
  // TrueFav の接続設定だけを残す。依存ライブラリの更新時には3か所すべてを再確認する。
  const writes =
    /localStorage\.setItem\(\w+,JSON\.stringify\(\{userAddress:this\.userAddress,[^{}()]*?token:this\.token[^{}()]*?\}\)\)/g;
  if (scoped.match(writes)?.length !== 3)
    throw new Error('Review the remoteStorage credential cache before building.');
  return scoped.replace(writes, '(void 0)');
}
