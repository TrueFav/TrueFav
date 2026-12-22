import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { withLanguages, withMetadata, localePath } from './web-metadata.mjs';

const copy = {
  ja: [
    '移行ガイド',
    '30秒でわかるTrueFav',
    '使い方',
    'TrueFavを開く',
    '今まで集めたものを、ここへ。',
    '移行元を選び、まずは数件だけ試してみましょう。ブックマークはファイルなしでも取り込めます。',
    'ブラウザのブックマーク',
    'はてなブックマーク',
    '移行するサービスを選ぶ',
    '取り込み画面を開く',
    '取り込む内容は端末内で確認できます。追加したカードには現在の同期とAI共有の設定が適用されます。',
    '元のファイルは残しておきましょう。取り込み直後なら、同じタブで今回追加した未変更のカードをまとめてゴミ箱に移せます。再読み込みや次の取り込みの前に操作してください。',
    '取り込みの流れを動画で見る',
    'できることを、ひとつずつ。',
    'すべて30秒。日本語と英語の音声・字幕で、操作の流れを紹介します。',
    'サンプルデータを使ったデモです。共有メニューと同期先は図解で示しています。',
    '開いているタブも、保存したリンクも',
    '右クリックとSNSで保存',
    'ブックマークを選んで移行',
    'スマホで保存、PCで検索',
    '動画を開く',
    'Google Keep 公式ヘルプ',
    '保存先の使い分け',
    '操作ガイドを読む',
    'TrueFavのバックアップを復元するには',
    'JSONL・閲覧用HTMLは「バックアップとデータ管理」で検査・復元できます。',
  ],
  en: [
    'Migration guide',
    'TrueFav in 30 seconds',
    'Guide',
    'Open TrueFav',
    'Bring your collection with you.',
    'Choose a source and try a few items first. You can import bookmarks without a file.',
    'Browser bookmarks',
    'Hatena Bookmark',
    'Choose a source',
    'Open importer',
    'Preview the import on your device. Your current sync and AI sharing settings apply to imported cards.',
    'Keep the original file. Undo in this tab moves unchanged cards from the latest import to Trash. Do this before reloading or starting another import.',
    'Watch a bookmark import',
    'One feature at a time.',
    'Each 30-second video has English and Japanese narration and captions.',
    'Demos use sample data. The share sheet and cloud sync are illustrated.',
    'Find tabs and saved links',
    'Save with a right-click or a like',
    'Import selected bookmarks',
    'Save on mobile, find on desktop',
    'Open video',
    'Google Keep Help',
    'Where your cards go',
    'Read the guide',
    'Restoring a TrueFav backup?',
    'Check or restore JSONL and offline HTML under Backups & data.',
  ],
  ko: [
    '가져오기 가이드',
    '30초로 보는 TrueFav',
    '사용법',
    'TrueFav 열기',
    '모아 둔 자료를 한곳에.',
    '가져올 서비스를 선택하고 몇 개만 먼저 시도해 보세요. 북마크는 파일 없이도 가져올 수 있습니다.',
    '브라우저 북마크',
    '하테나 북마크',
    '가져올 서비스 선택',
    '가져오기 열기',
    '가져올 내용을 기기에서 미리 확인하세요. 가져온 카드에는 현재 동기화 및 AI 공유 설정이 적용됩니다.',
    '원본을 보관하세요. 새로고침하거나 다시 가져오기 전에 같은 탭에서 실행 취소하면, 방금 가져온 카드 중 수정하지 않은 카드만 휴지통으로 이동합니다.',
    '북마크 가져오기 영상',
    '기능을 하나씩 살펴보세요.',
    '각 30초 영상은 영어와 일본어 음성 및 자막을 제공합니다.',
    '예시 데이터로 시연합니다. 공유 메뉴와 동기화는 도식으로 설명합니다.',
    '열린 탭과 저장한 링크 찾기',
    '우클릭과 좋아요로 저장',
    '북마크 선택 가져오기',
    '모바일에서 저장하고 PC에서 검색',
    '동영상 열기',
    'Google Keep 도움말',
    '저장 위치 안내',
    '가이드 읽기',
    'TrueFav 백업을 복원하려면',
    '백업 및 데이터 관리에서 JSONL과 오프라인 HTML을 검사하고 복원할 수 있습니다.',
  ],
  'zh-CN': [
    '迁移指南',
    '30 秒了解 TrueFav',
    '使用指南',
    '打开 TrueFav',
    '把你的收藏带过来。',
    '选择来源，先试着导入几条。导入书签也可以不用文件。',
    '浏览器书签',
    'Hatena 书签',
    '选择来源',
    '打开导入界面',
    '在设备上预览要导入的内容。导入的卡片会沿用当前的同步和 AI 共享设置。',
    '请保留原文件。在刷新或下一次导入前，可以在此标签页撤销，把本次导入后未更改的卡片移至回收站。',
    '观看书签导入演示',
    '一次了解一个功能。',
    '每段 30 秒，提供英语和日语配音及字幕。',
    '使用示例数据演示。分享菜单和云同步为示意图。',
    '搜索打开的标签页和已保存的链接',
    '右键点击或点赞保存',
    '选择要导入的书签',
    '手机保存，电脑查找',
    '打开视频',
    'Google Keep 帮助',
    '存储位置说明',
    '查看指南',
    '需要恢复 TrueFav 备份？',
    '在备份和数据管理中检查或恢复 JSONL 和离线 HTML。',
  ],
  'zh-TW': [
    '移轉指南',
    '30 秒認識 TrueFav',
    '使用指南',
    '開啟 TrueFav',
    '把你的收藏帶過來。',
    '選擇來源，先試著匯入幾筆。匯入書籤也可以不用檔案。',
    '瀏覽器書籤',
    'Hatena 書籤',
    '選擇來源',
    '開啟匯入畫面',
    '在裝置上預覽要匯入的內容。匯入的卡片會套用目前的同步和 AI 分享設定。',
    '請保留原檔。在重新整理或下次匯入前，可在同一分頁復原，將這次匯入後未修改的卡片移到垃圾桶。',
    '觀看書籤匯入示範',
    '一次了解一項功能。',
    '每段 30 秒，提供英語和日語旁白及字幕。',
    '使用範例資料示範。分享選單及雲端同步為示意圖。',
    '搜尋開啟的分頁與儲存的連結',
    '按右鍵或按讚儲存',
    '選擇要匯入的書籤',
    '手機儲存，電腦尋找',
    '開啟影片',
    'Google Keep 說明',
    '儲存位置說明',
    '閱讀指南',
    '需要還原 TrueFav 備份？',
    '在備份與資料管理中檢查或還原 JSONL 與離線 HTML。',
  ],
};
const steps = {
  bookmarks: [
    '下のボタンでWeb版を開き、URLを1行に1件ずつ貼り付けるか、ブックマークHTMLを選びます。Chrome拡張ではブックマークを直接読み込めます。',
    'Open the web importer below. Paste one URL per line or choose a bookmarks HTML file. In the Chrome extension, you can read bookmarks directly from Chrome.',
    '아래 버튼으로 웹 버전을 열고 URL을 한 줄에 하나씩 붙여넣거나 북마크 HTML 파일을 선택하세요. Chrome 확장 프로그램에서는 북마크를 바로 가져올 수 있습니다.',
    '点击下方按钮打开网页版，每行粘贴一个网址，或选择书签 HTML 文件。使用 Chrome 扩展程序还可以直接读取 Chrome 书签。',
    '按下方按鈕開啟網頁版，每行貼上一個網址，或選取書籤 HTML 檔。使用 Chrome 擴充功能還可以直接讀取 Chrome 書籤。',
  ],
  enex: [
    'ノートをENEX形式で書き出し、タグで絞ります。添付ファイルと暗号化部分は移りません。',
    'Export notes as ENEX and filter by tag. Attachments and encrypted sections are omitted.',
    '노트를 ENEX로 내보내고 태그로 선택하세요. 첨부 파일과 암호화된 내용은 제외됩니다.',
    '将笔记导出为 ENEX，按标签选择。附件和加密内容不导入。',
    '將筆記匯出為 ENEX，依標籤選取。附件與加密內容不匯入。',
  ],
  markdown: [
    '保管庫のフォルダーや、展開したNotionの.mdを選びます。内部リンク、任意のタグ、メモ1件につき最大4枚のローカル画像も移せます。',
    'Select a vault folder or extracted Notion .md files. Keep internal links, optional tags and up to four local images per note.',
    '보관함 폴더나 압축을 푼 Notion의 .md 파일을 선택하세요. 내부 링크, 선택한 태그와 메모당 로컬 이미지 최대 4개를 가져올 수 있습니다.',
    '选择库文件夹或已解压的 Notion .md 文件。可保留内部链接、可选标签和每条笔记最多 4 张本地图片。',
    '選取資料庫資料夾或已解壓縮的 Notion .md 檔案。可保留內部連結、選用標籤及每則筆記最多 4 張本機圖片。',
  ],
  keep: [
    'Google TakeoutでKeepを書き出し、展開したKeepフォルダーのJSONを選択。メモやリスト、ラベルを移せます。添付とリマインダーは除きます。',
    'Export Keep with Google Takeout, unzip and choose JSON files from Keep. Import notes, lists and labels. Attachments and reminders are excluded.',
    'Google Takeout에서 Keep을 내보내고 압축을 푼 뒤 Keep 폴더의 JSON을 선택하세요. 메모, 목록, 라벨을 가져오며 첨부 및 알림은 제외됩니다.',
    '用 Google Takeout 导出 Keep，解压后选择 Keep 文件夹中的 JSON。可导入笔记、列表和标签，不含附件和提醒。',
    '用 Google Takeout 匯出 Keep，解壓縮後選取 Keep 資料夾中的 JSON。可匯入筆記、清單和標籤，不含附件和提醒。',
  ],
  notion: [
    '「マークダウンとCSV」で書き出したZIPを展開し、データベースのCSVを選択。URLの列を指定します。ページはMarkdownから取り込めます。',
    'Unzip a Markdown & CSV export. Choose the database CSV and its URL column. Use Markdown for pages.',
    'Markdown 및 CSV 내보내기 파일을 풀고 데이터베이스 CSV와 URL 열을 선택하세요. 페이지는 Markdown으로 가져오세요.',
    '解压 Markdown 和 CSV 导出包。选择数据库 CSV 并指定网址列。页面请用 Markdown 导入。',
    '解壓縮 Markdown 與 CSV 匯出檔，選取資料庫 CSV 並指定網址欄。頁面請用 Markdown 匯入。',
  ],
  raindrop: [
    '書き出したUTF-8のCSVを選び、移すコレクションを指定します。画像やハイライトは含みません。',
    'Choose an exported UTF-8 CSV and select collections. Images and highlights are excluded.',
    'UTF-8 CSV를 선택하고 컬렉션을 고르세요. 이미지와 강조 표시는 제외됩니다.',
    '选择导出的 UTF-8 CSV，按收藏集导入。不含图片和高亮。',
    '選取匯出的 UTF-8 CSV，依收藏集匯入。不含圖片和標示。',
  ],
  pocket: [
    '手元にある書き出し済みのCSVから、タグでリンクを選択します。ハイライトは移りません。',
    'Open a previously exported CSV and select links by tag. Highlights are omitted.',
    '이미 내보낸 CSV에서 태그로 링크를 선택하세요. 강조 표시는 제외됩니다.',
    '从之前导出的 CSV 中按标签选择链接。不含高亮。',
    '從之前匯出的 CSV 依標籤選取連結。不含標示。',
  ],
  hatena: [
    'はてなブックマークから書き出したHTMLを選びます。取り込むリンクとタグをプレビューで確認してください。',
    'Choose your exported Hatena HTML file and preview the links and tags before importing.',
    '내보낸 Hatena HTML을 선택하고 링크와 태그를 미리 확인하세요.',
    '选择 Hatena 导出的 HTML，先预览链接和标签。',
    '選取 Hatena 匯出的 HTML，先預覽連結和標籤。',
  ],
};
const escape = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const series = ['quick-search', 'chrome', 'migration', 'sync'];
const narration = ['ja', 'en'];

// 取り込み処理はアプリだけに置き、静的ガイドは同じ登録表から作る。
export async function writeLibraryPages(out, base) {
  const catalog = JSON.parse(await readFile('src/integrations/migrations/catalog.json', 'utf8'));
  const languages = Object.keys(copy);
  await writeFile(new URL('collections.css', out), await readFile('web/collections.css'));
  await mkdir(new URL('videos/', out), { recursive: true });
  for (const i of [1, 2, 3, 4])
    for (const voice of languages)
      for (const ext of narration.includes(voice) ? ['mp4', 'png', 'vtt'] : ['vtt']) {
        const path = 'videos/' + i + '-' + voice + '.' + ext;
        await writeFile(new URL(path, out), await readFile('web/' + path));
      }
  for (const [index, lang] of languages.entries()) {
    const c = copy[lang];
    const loc = localePath(lang);
    const root = loc ? '../../' : '../';
    const guide = root + 'guide/' + loc;
    const app = root + 'index.html?lang=' + lang;
    const migrate = root + 'migrate/' + loc;
    const videos = root + 'videos/' + loc;
    const link = (href, text, cls = '') =>
      '<a class="' + cls + '" href="' + escape(href) + '">' + escape(text) + '</a>';
    const cards = catalog
      .map(({ id, name, format }) => {
        if (!/^[a-z][a-z0-9-]*$/.test(id)) throw Error('Invalid migration source ID');
        const title = id === 'bookmarks' ? c[6] : id === 'hatena' ? c[7] : name;
        const tip = steps[id]?.[index];
        const help =
          id === 'keep'
            ? link('https://support.google.com/keep/answer/10017039?hl=' + lang, c[21] + ' ↗', 'help')
            : '';
        return (
          '<article id="' +
          id +
          '"><span class="type">' +
          escape(id === 'bookmarks' ? 'Chrome · URL · HTML' : format) +
          '</span><h2>' +
          escape(title) +
          '</h2><p>' +
          escape(tip || c[5]) +
          '</p>' +
          help +
          link(app + '#migrate=' + id, c[9] + ' →', 'cta') +
          '</article>'
        );
      })
      .join('');
    const grid = '<section aria-label="' + escape(c[8]) + '" class="grid">' + cards + '</section>';
    const transfer =
      '<div class="intro"><h1>' +
      c[4] +
      '</h1><p>' +
      c[5] +
      '</p>' +
      link(videos + '#episode-3', '▶  ' + c[12], 'play') +
      '</div><aside>' +
      c[10] +
      ' ' +
      link(guide + '#sync', c[22] + ' →') +
      '</aside>' +
      grid +
      '<aside>' +
      c[11] +
      '</aside><section class="backup"><h2>' +
      c[24] +
      '</h2><p>' +
      c[25] +
      '</p>' +
      link(guide + '#backup', c[23] + ' →') +
      '</section>';
    const voice = lang === 'ja' ? 'ja' : 'en';
    const clips = series
      .map((anchor, i) => {
        const num = i + 1;
        const file = root + 'videos/' + num + '-';
        const other = voice === 'ja' ? 'en' : 'ja';
        const caption = (v) =>
          '<track kind="captions" lang="' +
          v +
          '" srclang="' +
          v +
          '" label="' +
          (v === 'ja' ? '日本語' : 'English') +
          '" src="' +
          file +
          v +
          '.vtt">';
        const subtitles = languages
          .slice(2)
          .map(
            (l, i) =>
              '<track kind="subtitles" srclang="' +
              l +
              '" label="' +
              ['한국어', '简体中文', '繁體中文'][i] +
              '" src="' +
              file +
              l +
              '.vtt"' +
              (l === lang ? ' default' : '') +
              '>',
          )
          .join('');
        const player = (v) =>
          '<video controls playsinline preload="none" lang="' +
          v +
          '" aria-label="' +
          c[16 + i] +
          '" poster="' +
          file +
          v +
          '.png" width="432" height="768" src="' +
          file +
          v +
          '.mp4">' +
          caption(v) +
          (v === 'en' ? subtitles : '') +
          link(file + v + '.mp4', c[20]) +
          '</video>';
        return (
          '<article id="episode-' +
          num +
          '"><span class="type">0' +
          num +
          '　/　0:30</span><h2>' +
          c[16 + i] +
          '</h2>' +
          player(voice) +
          '<details><summary>' +
          (other === 'ja' ? '日本語' : 'English') +
          '</summary>' +
          player(other) +
          '</details>' +
          link(i === 2 ? migrate : guide + '#' + anchor, (i === 2 ? c[0] : c[23]) + ' →', 'cta') +
          '</article>'
        );
      })
      .join('');
    const gallery =
      '<div class="intro"><h1>' +
      c[13] +
      '</h1><p>' +
      c[14] +
      '</p></div><section class="grid films">' +
      clips +
      '</section><aside>' +
      c[15] +
      '</aside>';
    for (const video of [false, true]) {
      const path = (video ? 'videos/' : 'migrate/') + loc;
      const title = c[video ? 1 : 0];
      const rule =
        "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'" +
        (video ? "; media-src 'self'" : '');
      const html =
        '<!doctype html><html lang="' +
        lang +
        '"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="' +
        rule +
        '"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="' +
        escape(c[video ? 14 : 5]) +
        '"><title>' +
        title +
        ' | TrueFav</title><link rel="icon" href="' +
        root +
        'icons/192.png"><link rel="stylesheet" href="' +
        root +
        'collections.css"></head><body><header><a class="brand" href="' +
        root +
        '"><img width="34" height="34" alt="" src="' +
        root +
        'icons/192.png">TrueFav<span>.</span></a><a class="language" href="' +
        root +
        '">Language</a>' +
        link(app, c[3], 'open') +
        '</header><main><nav>' +
        link(root + 'about/' + loc, 'TrueFav') +
        ' / ' +
        link(guide, c[2]) +
        ' / ' +
        title +
        '</nav>' +
        (video ? gallery : transfer) +
        '</main><footer>' +
        link(guide, c[2]) +
        link(video ? migrate : videos, c[video ? 0 : 1]) +
        link(
          root + 'privacy.html#privacy' + (loc ? '-' + lang : ''),
          ['プライバシー', 'Privacy', '개인정보', '隐私', '隱私'][index],
        ) +
        '</footer></body></html>';
      await mkdir(new URL(path, out), { recursive: true });
      await writeFile(new URL(path + 'index.html', out), withMetadata(withLanguages(html, lang), base, path));
    }
  }
}
