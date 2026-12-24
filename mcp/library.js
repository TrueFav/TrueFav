// ソースから実行するときだけ使う入口。配布版ではビルド時に変換した
// library.ts の JavaScript がこの場所に入り、読み込み用のフックは不要になる。
import { registerHooks } from 'node:module';

async function loadSource() {
  // ブラウザ版と共用するコードは、相対パスの .ts を省略している。
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const relative = specifier.startsWith('./') || specifier.startsWith('../');
      const hasExtension = /\.\w+$/.test(specifier);
      return next(relative && !hasExtension ? specifier + '.ts' : specifier, context);
    },
  });
  try {
    return await import('./library.ts');
  } finally {
    hook.deregister();
  }
}

export const {
  openLibrary,
  tools,
  validate,
  ToolError,
  siteName,
  phixivAvailable,
  validArtworkId,
  parseInbox,
  MAX_INBOX_BYTES,
  MAX_REQUEST_BYTES,
} = await loadSource();
