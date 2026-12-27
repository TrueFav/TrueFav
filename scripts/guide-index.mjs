import { readFile } from 'node:fs/promises';
import { withGuideStyles } from './guide-styles.ts';
import { Window } from 'happy-dom';
import { extractGuide } from '../src/lib/guide-search.ts';
import { localePath, pageLocales } from './web-metadata.mjs';

// 公開用HTMLと同じ抽出器を使う。アプリには画像・リンク先・HTMLを入れず、
// 開いた言語の文章だけを検索時に展開する。設定画面から通信する必要はない。
export async function guideDefines() {
  const win = new Window({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
    },
  });
  const texts = {};
  try {
    for (const lang of pageLocales) {
      const url = new URL('../web/guide/' + localePath(lang) + 'index.html', import.meta.url);
      const doc = new win.DOMParser().parseFromString(
        withGuideStyles(await readFile(url, 'utf8'), lang),
        'text/html',
      );
      const entries = extractGuide(doc);
      if (doc.documentElement.lang !== lang || !entries.length)
        throw Error('Missing TrueFav guide content for ' + lang);
      texts[lang] = JSON.stringify(entries);
    }
  } finally {
    await win.happyDOM.close();
  }
  return { __TRUEFAV_GUIDE_INDEX__: JSON.stringify(texts) };
}

// npm run dev でも配布版と同じ索引を使う。
export default async () => ({ define: await guideDefines() });
