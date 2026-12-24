// 実際に選べる項目の名前とキーワードだけを照合する。入力中の値や個人のデータは使わない。
const synonyms = [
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
];
export const normalizeSetting = (text: string) => text.normalize('NFKC').toLowerCase().trim();

// 見出しだけの一致でその分類の全項目を並べない。
export function matchesSetting(words: string[], label: string, section = '') {
  if (!words.length || !words[0]) return true;
  const topic = normalizeSetting(label);
  const aliases = synonyms.filter((group) => group.some((term) => topic.includes(term)));
  const matches = (word: string) =>
    topic.includes(word) || aliases.some((group) => group.some((term) => term.includes(word)));
  const heading = normalizeSetting(section);
  return words.some(matches) && words.every((word) => matches(word) || heading.includes(word));
}
