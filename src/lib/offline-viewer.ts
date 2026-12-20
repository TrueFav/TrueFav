import { writeBackup, type BackupExtras } from './backup';
import { currentLanguage, uiText } from './i18n';
import { readerScript, readerStyle } from './offline-reader';

// 検査済みJSONLをそのまま取り出せるよう、HTMLのテキストとして必要な2文字だけをエスケープする。
// JSON.stringify により改行や制御文字は既にエスケープ済み。保存内容を属性やスクリプトには埋め込まない。
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

async function digest(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

async function pageStart() {
  const lang = currentLanguage();
  const title = uiText('オフラインのコレクション', 'Offline library');
  const search = uiText(
    'タイトル・投稿者・本文・メモ・タグを検索',
    'Search titles, authors, text, notes and tags',
  );
  const tags = uiText('すべてのタグ', 'All tags');
  const labels = {
    cards: uiText('カード', 'Cards'),
    saved: uiText('保存日', 'Saved on'),
    exported: uiText('書き出し日', 'Exported on'),
    post: uiText('投稿', 'Post'),
    note: uiText('メモ', 'Note'),
    file: uiText('ファイル', 'File'),
    web: uiText('Webページ', 'Web page'),
    article: uiText('保存した記事本文', 'Saved article'),
    excerpt: uiText('保存した記事の抜粋', 'Saved excerpt'),
    original: uiText('元のリンクを開く', 'Open original'),
    image: uiText('添付画像', 'Attached image'),
    empty: uiText('カードはありません。', 'This library is empty.'),
    none: uiText('該当するカードはありません', 'No matching cards'),
  };
  const encode = (s: string) => digest(new TextEncoder().encode(s).buffer);
  const styleHash = await encode(readerStyle);
  const scriptHash = await encode(readerScript);

  // 許可するのは固定の表示処理とスタイル、埋め込みの画像のみ。外部スクリプトや通信は許可しない。
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'sha256-${styleHash}'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="format-detection" content="telephone=no,email=no,address=no">
<meta http-equiv="x-dns-prefetch-control" content="off">
<title>TrueFav · ${title}</title>
<style>${readerStyle}</style>
</head>
<body>
<header>
  <div class="brand"><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#be644d"/><path fill="#fffaf4" d="M16 25 7.8 16.7C2 10.4 10.8 3.7 16 10c5.2-6.3 14 .4 8.2 6.7Z"/></svg>TrueFav</div>
  <button id="save-backup" disabled><svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2v11M6 9l4 4 4-4M3 13v4h14v-4"/></svg>${uiText('復元用JSONLを保存', 'Save restore JSONL')}</button>
</header>
<main>
  <h1>${title}</h1>
  <p class="subtle">${uiText('このファイルは暗号化されていません。元のリンクを開いたときだけ外部サイトに接続します。', 'This private copy is unencrypted. Only opening an original link connects to an external site.')}</p>
  <noscript>${uiText('JavaScriptが有効なブラウザでこのファイルを開いてください。', 'Open this file in a browser with JavaScript enabled.')}</noscript>
  <progress id="pending" aria-label="${title}" hidden></progress>
  <p id="problem" hidden role="alert">${uiText('ファイルが不完全か破損している可能性があります。TrueFavからもう一度書き出してください。', 'This copy may be incomplete or damaged. Export a new copy from TrueFav.')}</p>
  <section id="library" hidden>
    <div id="filters" role="search">
      <label><svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8.5" cy="8.5" r="6"/><path d="m13 13 5 5"/></svg>
        <input id="search" type="search" autocomplete="off" spellcheck="false" aria-label="${search}" placeholder="${search}"></label>
      <select id="tag" aria-label="${tags}"><option value="">${tags}</option></select>
      <button id="clear">${uiText('絞り込みを解除', 'Clear filters')}</button>
    </div>
    <div class="stats"><output id="count" role="status"></output><time id="created"></time></div>
    <div id="results" tabindex="-1"></div>
    <nav id="pages" hidden>
      <button id="previous">${uiText('前のページ', 'Previous page')}</button>
      <span id="position"></span>
      <button id="next">${uiText('次のページ', 'Next page')}</button>
    </nav>
  </section>
</main>
<dialog id="preview"><button id="close" aria-label="${uiText('閉じる', 'Close')}">×</button><img alt="${labels.image}"></dialog>
<div hidden id="labels">${escape(JSON.stringify(labels))}</div>
<script>${readerScript}</script>
<div hidden id="data">
`;
}

// 通常のバックアップと同じ読み取り・検査・除外条件を通す。書き出し時に全件を文字列化しない。
export async function writeOfflineHtml(
  write: (chunk: Blob) => Promise<void>,
  progress?: (count: number) => void,
  options?: BackupExtras,
) {
  await write(new Blob([await pageStart()]));
  const stats = await writeBackup(
    async (chunk) => {
      const bytes = await chunk.arrayBuffer();
      const hash = await digest(bytes);
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      await write(new Blob(['<pre hidden data-hash="' + hash + '">', escape(text), '</pre>\n']));
    },
    progress,
    undefined,
    undefined,
    options,
  );
  await write(new Blob(['</div>\n</body>\n</html>\n']));
  return stats;
}
