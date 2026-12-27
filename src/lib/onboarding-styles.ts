import { currentLanguage, translator } from './i18n';
import { styleIds, styleTitle, type StyleId } from './usage-styles';

const t = translator({
  '7 ways to use TrueFav on phone and PC': [
    '스마트폰과 PC에서 쓰는 7가지 방법',
    '手机和电脑上的 7 种用法',
    '手機與電腦上的 7 種用法',
  ],
  'Try {0}': ['추천 활용법 · {0}', '推荐用法 · {0}', '推薦用法 · {0}'],
  'Choose a use case': ['활용법 선택', '选择使用方式', '選擇使用方式'],
  'Explore this example': ['활용 예시 보기', '查看使用示例', '查看使用範例'],
  'Sync settings': ['동기화 설정', '同步设置', '同步設定'],
  'Sync both devices with the same Google Drive or Dropbox folder to pick up where you left off. Sync is optional.':
    [
      '두 기기에서 같은 Google Drive 또는 Dropbox 폴더와 동기화하면 이어서 사용할 수 있어요. 동기화는 선택 사항이에요.',
      '两台设备同步到同一个 Google 云端硬盘或 Dropbox 文件夹，就能接着使用。同步可选。',
      '兩台裝置同步至同一個 Google 雲端硬碟或 Dropbox 資料夾，就能接著使用。同步為選用功能。',
    ],
  'Jot down ideas on your phone. In the evening, review open tasks on your PC.': [
    '떠오른 생각을 스마트폰에 적고 저녁에 PC에서 남은 할 일을 확인하세요.',
    '随时用手机记下灵感，晚上在电脑上查看未完成的任务。',
    '隨時用手機記下靈感，晚上在電腦上查看未完成的待辦事項。',
  ],
  'Save a post on your phone, tag it on your PC and find old favorites in Rediscover.': [
    '스마트폰에서 게시물을 저장하고 PC에서 태그를 붙여 보세요. 다시 발견에서 예전 글을 만날 수 있어요.',
    '用手机收藏帖子，在电脑上添加标签，用“重新发现”重温以前的收藏。',
    '用手機收藏貼文，在電腦上加上標籤，用「重新探索」重溫以前的收藏。',
  ],
  'Add a note to a link on your phone. Find it on your PC with Quick search in the Chrome extension.': [
    '스마트폰에서 링크에 메모를 남기고 PC에서 Chrome 확장 프로그램의 빠른 검색으로 찾으세요.',
    '用手机给链接写个备注，在电脑上用 Chrome 扩展的快速搜索找到它。',
    '用手機為連結寫個備註，在電腦上用 Chrome 擴充功能的快速搜尋找到它。',
  ],
  'Save a tutorial on your phone. Write up what you learned on your PC and link the tutorial to your note.': [
    '스마트폰에서 강좌를 저장하세요. PC에서 배운 내용을 정리하고 메모와 강좌를 연결하세요.',
    '用手机保存教程。在电脑上记下心得，再把教程和笔记关联起来。',
    '用手機儲存教學。在電腦上記下心得，再把教學和筆記建立關聯。',
  ],
  'On your phone, mark an article for later in its card details. Open it on your PC at the weekend.': [
    '스마트폰에서 글의 카드 상세 화면을 열어 나중에 보도록 표시하고 주말에 PC에서 읽어 보세요.',
    '用手机在文章的卡片详情中标记稍后查看，周末在电脑上慢慢读。',
    '用手機在文章的卡片詳細資料中標記稍後查看，週末在電腦上慢慢讀。',
  ],
  'Compare shops on your PC. Check your shopping list and saved places on your phone as you go.': [
    'PC에서 가게를 비교하고 외출할 때 스마트폰으로 쇼핑 목록과 저장한 장소를 확인하세요.',
    '在电脑上比较店铺，出门后用手机查看购物清单和收藏的地点。',
    '在電腦上比較店家，出門後用手機查看購物清單和收藏的地點。',
  ],
  'Save ideas on your phone. On your PC, pick a few to discuss with AI. Sync alone never shares them with AI.':
    [
      '스마트폰에 아이디어를 저장하고 PC에서 AI와 이야기할 것만 선택하세요. 동기화만으로 AI와 공유되지는 않아요.',
      '用手机记下想法，在电脑上挑选想和 AI 讨论的内容。仅同步不会分享给 AI。',
      '用手機記下想法，在電腦上挑選想與 AI 討論的內容。只同步不會分享給 AI。',
    ],
});

export const styleText = {
  heading: () => t('スマホとPCで使う7つのスタイル', '7 ways to use TrueFav on phone and PC'),
  suggested: (id: StyleId) => t('おすすめの使い方 · {0}', 'Try {0}', styleTitle(id, currentLanguage())),
  choose: () => t('活用スタイルを選ぶ', 'Choose a use case'),
  example: () => t('この使い方を詳しく見る', 'Explore this example'),
  sync: () => t('同期設定', 'Sync settings'),
  devices: () =>
    t(
      'スマホとPCで同じGoogle DriveまたはDropboxの保存先に同期すると、どちらでも続きを開けます。同期は任意です。',
      'Sync both devices with the same Google Drive or Dropbox folder to pick up where you left off. Sync is optional.',
    ),
};

// 長い紹介は公式ページで読める。アプリ内では、通信せずに次の一手を選べる短い例を使う。
export const styleExample: Record<StyleId, () => string> = {
  journal: () =>
    t(
      '移動中にスマホで思いついたことを書き足して、夜はPCで未完了の予定を確認。',
      'Jot down ideas on your phone. In the evening, review open tasks on your PC.',
    ),
  collection: () =>
    t(
      'スマホで好きな投稿を保存。PCでタグを付けて、「再発見」で懐かしい作品に再会。',
      'Save a post on your phone, tag it on your PC and find old favorites in Rediscover.',
    ),
  bookmarks: () =>
    t(
      'スマホでリンクにひとことメモ。PCではChrome拡張のクイック検索で、その言葉から探せます。',
      'Add a note to a link on your phone. Find it on your PC with Quick search in the Chrome extension.',
    ),
  knowledge: () =>
    t(
      'スマホで解説記事を保存。PCで学んだことをメモにまとめ、記事を関連付けておきましょう。',
      'Save a tutorial on your phone. Write up what you learned on your PC and link the tutorial to your note.',
    ),
  reading: () =>
    t(
      'スマホで記事のカード詳細から「あとで見る」に追加。週末はPCでゆっくり読みましょう。',
      'On your phone, mark an article for later in its card details. Open it on your PC at the weekend.',
    ),
  travel: () =>
    t(
      'PCでお店を比較して買い物リストを作成。出先ではスマホからリストと行き先を確認。',
      'Compare shops on your PC. Check your shopping list and saved places on your phone as you go.',
    ),
  ai: () =>
    t(
      'スマホに残したアイデアから、PCでAIに相談したいものを選びましょう。同期だけではAIに共有されません。',
      'Save ideas on your phone. On your PC, pick a few to discuss with AI. Sync alone never shares them with AI.',
    ),
};

export function styleKeywords() {
  return [
    styleText.heading(),
    styleText.choose(),
    ...styleIds.map((id) => styleTitle(id, currentLanguage())),
  ].join(' ');
}
