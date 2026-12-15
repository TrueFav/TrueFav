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
  return scoped;
}
