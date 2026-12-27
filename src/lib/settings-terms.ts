const checklistTerms = [
  'チェックボックス',
  'チェックリスト',
  'checkbox',
  'checklist',
  '체크박스',
  '체크리스트',
  '复选框',
  '核取方塊',
  '清单',
  '清單',
];

// 実際に選べる項目の名前とキーワードだけを照合する。入力中の値や個人のデータは使わない。
export const settingSynonyms = [
  ['機種変更', '引き継ぎ', '引っ越し', '新しい端末', 'transfer', 'new device', '기기 변경', '换机', '換機'],
  ['バックアップ', '書き出し', 'backup', 'export', '백업', '备份', '備份'],
  ['取り込み', '取り込む', 'インポート', 'import', '가져오기', '导入', '匯入'],
  ['下書き', '書きかけ', '未保存', 'draft', '초안', '草稿'],
  ['オフライン', '控え', 'offline', '오프라인', '离线', '離線'],
  ['同期', 'クラウド', 'sync', 'cloud', '동기화', '同步'],
  ['端末認証', '指紋', '顔認証', 'biometric', 'fingerprint', 'face id', '지문', '指纹', '指紋'],
  ['サイトのアイコン', 'ファビコン', 'favicon', 'site icon', '파비콘', '网站图标', '網站圖示'],
  ['ダーク', '暗い', '夜間', 'dark', 'night mode', '다크', '深色', '暗色'],
  ['mcp', 'chatgpt', 'claude', 'codex', 'ai連携', 'ai connections', 'ai 연결', 'ai 连接', 'ai 連線'],
  checklistTerms,
];
export const normalizeSetting = (text: string) => text.normalize('NFKC').toLowerCase().trim();

// 同じ機能を探す語だけを共有する。端末固有の機能名は、利用可能な行でのみ追加する。
export const settingTerms = {
  profiles: 'PIN ロック password パスワード 暗号化 指紋',
  transfer: '引き継ぎ 機種変更 transfer',
  storageSize: '保存容量 storage usage 空き容量 サイズ 使用量 size',
  icons: 'favicon ファビコン',
  cloudAI: 'ChatGPT Claude Codex',
  storage: 'クラウド sync',
};

// 普段の言い方を、設定画面の用語とガイドの該当箇所の両方に対応させる。
// 文章全体が一致した時だけ使い、「ない」などの短い語では候補を広げない。
const helpTopics = [
  {
    phrases: [
      'データが消えた',
      '保存したのにない',
      'カードが消えた',
      'データがない',
      '一覧が空',
      'データが見つからない',
      'lost data',
      'my data disappeared',
      'missing cards',
      'data is missing',
      '데이터가 사라졌어요',
      '데이터가 사라짐',
      '数据丢失',
      '数据不见了',
      '資料遺失',
      '資料不見了',
    ],
    settings: [
      '保存先',
      '同期',
      '取り込む',
      '復元',
      'storage & sync',
      'restore',
      '동기화',
      '복원',
      '同步',
      '恢复',
      '還原',
    ],
    anchors: ['use-once', 'storage-restore', 'sync'],
  },
  {
    phrases: [
      '機種変更',
      '機種変',
      '引っ越し',
      'スマホを買い替えた',
      'スマホを変えた',
      '新しいスマホ',
      'スマホの買い替え',
      'new device',
      'new phone',
      'switch phones',
      'changed phones',
      '기기 변경',
      '새 휴대폰',
      '휴대폰을 바꿨어요',
      '换机',
      '換機',
      '换手机',
      '換手機',
      '新手机',
      '新手機',
    ],
    settings: [
      '機種変更',
      '引き継ぎ',
      'transfer',
      'another device',
      'new device',
      '기기 변경',
      '다른 기기',
      '새 기기',
      '换机',
      '換機',
      '新设备',
      '新裝置',
    ],
    anchors: ['local-care', 'sync', 'backup'],
  },
  {
    phrases: [
      'いいねが保存されない',
      'いいねで保存できない',
      'いいねが反応しない',
      'いいねが保存できない',
      'ブックマークが保存されない',
      'likes not saving',
      'likes are not saved',
      'likes not saved',
      '좋아요가 저장되지 않아요',
      '좋아요 저장 안 됨',
      '点赞未保存',
      '点赞没有保存',
      '按讚沒有儲存',
      '按讚未儲存',
    ],
    settings: ['SNS連携', 'social sites', '소셜 연동', '社交网站', '社交網站'],
    anchors: ['capture-check', 'capture-warning', 'social'],
  },
  {
    phrases: [
      '容量が足りない',
      '空き容量がない',
      '容量不足',
      '容量',
      '空き容量',
      'ストレージ不足',
      'out of space',
      'not enough space',
      'storage full',
      'low storage',
      '저장 공간 부족',
      '용량 부족',
      '空间不足',
      '空間不足',
    ],
    settings: [
      '保存容量',
      '容量の内訳',
      'storage breakdown',
      'storage usage',
      '저장 공간',
      '저장 용량',
      '存储空间',
      '儲存空間',
      '容量',
    ],
    anchors: ['storage-size', 'web-cleanup', 'local-care'],
  },
  {
    phrases: [
      '他の人に見られたくない',
      '人に見られたくない',
      '見られたくない',
      '隠したい',
      '鍵をかけたい',
      'メモをロック',
      'ロック',
      'プロファイル',
      'profile',
      'profiles',
      '프로필',
      '配置文件',
      '設定檔',
      'keep private',
      'hide my notes',
      'private notes',
      'lock notes',
      '비공개',
      '숨기기',
      '잠금',
      '不想让别人看到',
      '不想讓別人看到',
      '隐藏笔记',
      '隱藏筆記',
      '加锁',
      '上鎖',
    ],
    settings: ['プロファイル', 'ロック', 'profiles', '프로필', '配置文件', '設定檔'],
    anchors: ['profiles'],
  },
  {
    phrases: [
      '同期されない',
      '同期できない',
      '同期しない',
      '同期が止まった',
      '同期が遅い',
      'not syncing',
      'sync not working',
      '동기화 안 됨',
      '동기화가 안 돼요',
      '无法同步',
      '無法同步',
      '不同步',
    ],
    settings: ['同期', 'sync', '동기화', '同步'],
    anchors: ['sync-check', 'sync', 'sync-recovery'],
  },
  {
    phrases: ['同期', 'sync', '동기화', '同步', 'クラウド同期'],
    settings: [],
    anchors: ['sync', 'sync-backup', 'sync-check'],
  },
  {
    phrases: ['Google Drive', 'Dropbox', 'Drive', '保存先', 'Google Drive Dropbox'],
    settings: [],
    anchors: ['sync'],
  },
  {
    phrases: ['AI', 'MCP', 'AI連携', 'AI integration', 'AI 연결', 'AI 连接', 'AI 連線'],
    settings: ['mcp'],
    anchors: ['cloud-mcp', 'mcp', 'ai-code'],
  },
  {
    phrases: ['バックアップ', 'backup', 'back up', '백업', '备份', '備份'],
    settings: [],
    anchors: ['backup', 'sync-backup', 'local-care'],
  },
  {
    phrases: checklistTerms,
    settings: [],
    anchors: ['checklist'],
  },
  {
    phrases: [
      '画像が出ない',
      '画像が表示されない',
      'サムネが出ない',
      'サムネイル',
      '画像が切れる',
      'missing images',
      'images not showing',
      'missing thumbnails',
      '이미지가 안 보여요',
      '썸네일',
      '图片不显示',
      '圖片不顯示',
      '缩略图',
      '縮圖',
    ],
    settings: ['サムネイル', '画像', 'phixiv', 'thumbnail', 'image', '이미지', '图片', '圖片'],
    anchors: ['video-thumbnails', 'pixiv-covers', 'save'],
  },
];

const phraseKey = (text: string) =>
  normalizeSetting(text)
    .replace(/\s+/g, '')
    .replace(/[?。.!]+$/, '');
const topics = new Map(
  helpTopics.flatMap((topic) => topic.phrases.map((phrase) => [phraseKey(phrase), topic] as const)),
);
export const helpTopic = (query: string) => topics.get(phraseKey(query));

const relatedTerms = (query: string) => helpTopic(query)?.settings.map(normalizeSetting) ?? [];

// 設定一覧の各行を調べる前に、検索語の分割と質問文の解釈を一度だけ行う。
export function settingQuery(input: string) {
  const query = normalizeSetting(input);
  const words = query.split(/\s+/);
  const related = relatedTerms(query);
  const matches = (label: string, section = '') => matchesSetting(words, label, section, related);
  return { query, words, matches };
}

export function matchesSetting(
  words: string[],
  label: string,
  section = '',
  related = relatedTerms(words.join(' ')),
) {
  if (!words.length || !words[0]) return true;
  const topic = normalizeSetting(label);
  if (related.some((term) => topic.includes(term))) return true;
  const aliases = settingSynonyms.filter((group) => group.some((term) => topic.includes(term)));
  const includes = (word: string) =>
    topic.includes(word) || aliases.some((group) => group.some((term) => term.includes(word)));
  // 見出しだけの一致でその分類の全項目を並べない。
  const heading = normalizeSetting(section);
  return words.some(includes) && words.every((word) => includes(word) || heading.includes(word));
}
