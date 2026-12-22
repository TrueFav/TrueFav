import type { Favorite } from './types';
import { fold } from './query';

// 外部の辞書や変換サービスを呼ばない。固有名詞など、この語彙にない読みは
// マイタグにかなを加えると同じように探せる。複合語を優先して最長一致させる。
const readings = new Map(
  Object.entries({
    東京: 'とうきょう',
    京都: 'きょうと',
    大阪: 'おおさか',
    神戸: 'こうべ',
    奈良: 'なら',
    北海道: 'ほっかいどう',
    札幌: 'さっぽろ',
    福岡: 'ふくおか',
    名古屋: 'なごや',
    沖縄: 'おきなわ',
    横浜: 'よこはま',
    鎌倉: 'かまくら',
    渋谷: 'しぶや',
    新宿: 'しんじゅく',
    浅草: 'あさくさ',
    秋葉原: 'あきはばら',
    日本: 'にほん',
    海外: 'かいがい',
    旅: 'たび',
    旅行: 'りょこう',
    観光: 'かんこう',
    温泉: 'おんせん',
    旅館: 'りょかん',
    地図: 'ちず',
    交通: 'こうつう',
    鉄道: 'てつどう',
    電車: 'でんしゃ',
    自転車: 'じてんしゃ',
    駅: 'えき',
    予約: 'よやく',
    散歩: 'さんぽ',
    街歩き: 'まちあるき',
    公園: 'こうえん',
    庭園: 'ていえん',
    神社: 'じんじゃ',
    博物館: 'はくぶつかん',
    動物園: 'どうぶつえん',
    水族館: 'すいぞくかん',
    美術館: 'びじゅつかん',
    図書館: 'としょかん',
    花見: 'はなみ',
    花火: 'はなび',
    紅葉: 'こうよう',
    桜: 'さくら',
    夜景: 'やけい',
    風景: 'ふうけい',
    自然: 'しぜん',
    登山: 'とざん',
    海: 'うみ',
    山: 'やま',
    森: 'もり',
    天気: 'てんき',
    猫: 'ねこ',
    犬: 'いぬ',
    動物: 'どうぶつ',
    食事: 'しょくじ',
    喫茶店: 'きっさてん',
    喫茶: 'きっさ',
    珈琲: 'こーひー',
    紅茶: 'こうちゃ',
    日本茶: 'にほんちゃ',
    料理: 'りょうり',
    和食: 'わしょく',
    食堂: 'しょくどう',
    定食: 'ていしょく',
    寿司: 'すし',
    菓子: 'かし',
    朝食: 'ちょうしょく',
    昼食: 'ちゅうしょく',
    夕食: 'ゆうしょく',
    朝: 'あさ',
    夜: 'よる',
    店: 'みせ',
    写真: 'しゃしん',
    動画: 'どうが',
    映画: 'えいが',
    音楽: 'おんがく',
    演奏: 'えんそう',
    音声: 'おんせい',
    美術: 'びじゅつ',
    絵画: 'かいが',
    漫画: 'まんが',
    画像: 'がぞう',
    作品: 'さくひん',
    作家: 'さっか',
    書店: 'しょてん',
    古書店: 'こしょてん',
    古本: 'ふるほん',
    本屋: 'ほんや',
    小説: 'しょうせつ',
    読書: 'どくしょ',
    記事: 'きじ',
    日記: 'にっき',
    趣味: 'しゅみ',
    仕事: 'しごと',
    買い物: 'かいもの',
    商品: 'しょうひん',
    勉強: 'べんきょう',
    学習: 'がくしゅう',
    教育: 'きょういく',
    学校: 'がっこう',
    大学: 'だいがく',
    日本語: 'にほんご',
    英語: 'えいご',
    中国語: 'ちゅうごくご',
    韓国語: 'かんこくご',
    翻訳: 'ほんやく',
    技術: 'ぎじゅつ',
    開発: 'かいはつ',
    設計: 'せっけい',
    研究: 'けんきゅう',
    資料: 'しりょう',
    科学: 'かがく',
    情報: 'じょうほう',
    検索: 'けんさく',
    解説: 'かいせつ',
    入門: 'にゅうもん',
    初心者: 'しょしんしゃ',
    作り方: 'つくりかた',
    使い方: 'つかいかた',
    設定: 'せってい',
    公式: 'こうしき',
    保存: 'ほぞん',
  }),
);
const matcher = new RegExp([...readings.keys()].sort((a, b) => b.length - a.length).join('|'), 'g');
const cache = new WeakMap<Favorite, { text: string; reading: string }>();

function variants(text: string) {
  const basic = fold(text)
    .replace(/髙/g, '高')
    .replace(/﨑/g, '崎')
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/[À-ž]/g, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  const reading = /[一-龠]/.test(basic) ? basic.replace(matcher, (word) => readings.get(word)!) : basic;
  return { text: basic, reading };
}

function fields(item: Favorite) {
  let data = cache.get(item);
  if (!data) {
    // 入力中の追加照合は表示名とマイタグのみ。長文、URL、メモをあいまい一致で拾わない。
    const title = item.kind === 'post' ? item.author.name : item.title;
    data = variants([title.slice(0, 180), ...item.tags].join(' ').slice(0, 420));
    cache.set(item, data);
  }
  return data;
}

// 挿入・削除・置換・隣接2文字の入れ替えのいずれか1回だけ。距離行列を作らない。
export function oneEdit(a: string, b: string) {
  if (a.length > b.length) return oneEdit(b, a);
  if (b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length) return true;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}
function near(token: string, text: string) {
  if (token.length < 4 || token.length > 32 || !/^(?:[a-z]+|[ぁ-ゖー]+)$/.test(token)) return false;
  return text.match(/[a-z]{3,}|[ぁ-ゖー]{3,}/g)?.some((part) => oneEdit(token, part)) ?? false;
}

// 完全な検索式・除外語・URLは通常の一致だけにする。既存の検索結果を常に優先する。
export function quickMatcher(query: string) {
  if (query.length > 64) return;
  const normalized = query.normalize('NFKC');
  if (normalized.length > 64 || /[^\p{L}\p{N}\s]/u.test(normalized)) return;
  const terms = normalized.trim().split(/\s+/);
  if (!terms[0] || terms.length > 4 || terms.every((term) => term.length < 2)) return;
  const keys = terms.map(variants);
  return (item: Favorite) => {
    const data = fields(item);
    let score = 1;
    for (const term of keys) {
      if (data.text.includes(term.text) || data.reading.includes(term.reading)) continue;
      if (
        score === 2 ||
        (!near(term.text, data.text) && (term.text === term.reading || !near(term.reading, data.reading)))
      )
        return 0;
      score = 2;
    }
    return score;
  };
}
