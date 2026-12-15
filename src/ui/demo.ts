import { withDomainTag } from '../lib/domain-tags';
import { demoCover } from './demo-cover';
import type { Bookmark, Favorite } from '../lib/types';
import type { SocialSource } from '../lib/social';

const art = (kind: 'room' | 'sea' | 'type' | 'coffee' | 'palette') => {
  const content = {
    palette: `<defs>
      <linearGradient id="dawn" x2="0" y2="1"><stop stop-color="#a4bfd0"/><stop offset=".54" stop-color="#f6be9c"/><stop offset="1" stop-color="#fae8c1"/></linearGradient>
      <linearGradient id="lake" x2="0" y2="1"><stop stop-color="#f7d4b4"/><stop offset="1" stop-color="#7ba7aa"/></linearGradient>
    </defs>
    <path fill="url(#dawn)" d="M0 0H600V380H0z"/>
    <circle cx="382" cy="135" r="63" fill="#fff0c9"/>
    <path fill="#c88b83" d="M0 107L110 147 162 122 206 137 250 114 339 170 420 151 560 108 600 125V221H0Z"/>
    <path fill="#7c7c97" d="M0 157L48 145 134 178 215 162 303 192 472 166 561 129 600 139V240H0Z"/>
    <path fill="url(#lake)" d="M0 210H600V380H0Z"/>
    <path fill="#426779" d="M0 115L115 189 181 199 264 221H0ZM600 157L502 201 464 207 426 218H600Z"/>
    <path fill="none" stroke="#fff0c9" stroke-width="4" stroke-linecap="round" d="M356 219h48m-58 10h41m-21 11h53m-67 13h43m-18 16h37m-73 18h52m-35 23h24"/>
    <path fill="#294a52" d="M0 227Q85 272 158 289T305 380H0ZM600 249Q495 319 391 332L314 380H600Z"/>
    <g fill="#294a52"><defs><path id="pine" d="M0 0l-11 32h5l-12 25h8l-16 34h23v13h6V91h23L10 57h8L6 32h5Z"/></defs>
    <use href="#pine" x="42" y="156"/><use href="#pine" x="91" y="187"/><use href="#pine" x="536" y="194"/><use href="#pine" x="574" y="167"/></g>
    <path fill="none" stroke="#426779" stroke-width="3" stroke-linecap="round" d="M139 74q11 0 18 8q4-12 17-14m21-21q10 1 14 7q4-8 12-10"/> `,
    room: `<rect width="600" height="380" fill="#e9e1d2"/><rect x="330" y="0" width="270" height="295" fill="#f6f0e6"/><path d="M0 295H600V380H0" fill="#c9ab85"/><path d="M0 295H600M0 335H600M150 295L105 380M380 295L410 380" stroke="#b99a78" stroke-width="2"/><rect x="54" y="25" width="207" height="210" rx="3" fill="#fcf9f0"/><rect x="66" y="37" width="183" height="186" fill="#aac1ad"/><path d="M66 150Q120 110 165 148T249 119V223H66" fill="#7d9878"/><path d="M158 37V223M66 130H249" stroke="#fcf9f0" stroke-width="9"/><path d="M249 37L435 295H260L66 223" fill="#fffbdd" opacity=".38"/><rect x="302" y="240" width="225" height="57" rx="16" fill="#aa7752"/><rect x="319" y="183" width="193" height="75" rx="18" fill="#bd8b64"/><rect x="328" y="195" width="76" height="54" rx="10" fill="#d5aa81"/><rect x="417" y="195" width="81" height="54" rx="10" fill="#ddbf91"/><path d="M320 295V326M509 295V326" stroke="#714e35" stroke-width="8"/><ellipse cx="181" cy="320" rx="78" ry="18" fill="#b28c64"/><path d="M139 317V358M221 317V358" stroke="#7c5b3c" stroke-width="7"/><ellipse cx="181" cy="309" rx="78" ry="17" fill="#e6d0aa"/><rect x="169" y="284" width="21" height="26" rx="4" fill="#f8f2dc"/><path d="M548 273L535 220M548 273L567 201M548 273V177" stroke="#607354" stroke-width="4"/><ellipse cx="533" cy="216" rx="10" ry="21" fill="#78916a" transform="rotate(-35 533 216)"/><ellipse cx="568" cy="198" rx="10" ry="22" fill="#6f875f" transform="rotate(25 568 198)"/><ellipse cx="548" cy="176" rx="11" ry="25" fill="#8a9b73"/><path d="M529 268H568L560 312H537Z" fill="#aa6d50"/>`,
    sea: `<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#c2dee4"/><stop offset="1" stop-color="#eaf1e6"/></linearGradient><linearGradient id="ocean" x2="0" y2="1"><stop stop-color="#5faaa8"/><stop offset="1" stop-color="#a5d2c5"/></linearGradient></defs><rect width="600" height="380" fill="url(#sky)"/><circle cx="466" cy="74" r="33" fill="#fff6dc"/><path d="M0 185Q100 140 195 178Q260 149 325 184H600V380H0" fill="#7b9f9b"/><path d="M0 204Q160 188 300 200T600 199V380H0" fill="url(#ocean)"/><path d="M0 310Q140 286 254 311T600 292V380H0" fill="#f0e4c7"/><path d="M0 300Q140 276 254 301T600 282" fill="none" stroke="#f6fbef" stroke-width="7"/><path d="M0 280Q140 256 254 281T600 262M80 228H186M341 237H448M253 260H314" fill="none" stroke="#dceee1" stroke-width="2"/><path d="M70 50Q90 45 105 51Q125 25 153 47Q178 45 194 59H70" fill="#f6f8f2" opacity=".7"/><path d="M432 319L452 349M455 316L478 343" stroke="#b7aa8d" stroke-width="3"/>`,
    type: `<rect width="600" height="380" fill="#ebe7f4"/><rect x="30" y="25" width="540" height="330" rx="6" fill="#f8f6fc"/><circle cx="480" cy="100" r="91" fill="#ded5f0"/><path d="M379 250L455 117L533 250Z" fill="#b9a8d5"/><text x="65" y="81" fill="#7f6d9e" font-family="sans-serif" font-size="14" letter-spacing="5">LESS, BUT BETTER.</text><text x="61" y="238" fill="#584973" font-family="Georgia,serif" font-size="138" letter-spacing="-9">Aa</text><path d="M69 277H309M69 290H250" stroke="#b8aace" stroke-width="3"/><text x="68" y="329" fill="#8d7caa" font-family="sans-serif" font-size="12" letter-spacing="4">A LITTLE ROOM TO BREATHE</text>`,
    coffee: `<rect width="600" height="380" fill="#e8d5bf"/><path d="M0 0H600V380H0" fill="#d2b38f"/><path d="M0 82H600M0 189H600M0 296H600" stroke="#c4a17b" stroke-width="2"/><rect x="43" y="55" width="225" height="285" rx="3" fill="#f6efdc" transform="rotate(-9 43 55)"/><path d="M80 95L232 71M87 123L238 99M99 208L250 184M105 235L256 211" stroke="#d8cbb6" stroke-width="3"/><path d="M91 163L240 139" stroke="#b9936c" stroke-width="9"/><ellipse cx="408" cy="218" rx="111" ry="91" fill="#a98560" opacity=".25"/><ellipse cx="399" cy="201" rx="108" ry="91" fill="#ede8da"/><ellipse cx="400" cy="195" rx="84" ry="72" fill="#faf6ec"/><path d="M473 179Q521 163 513 199Q505 225 473 209" fill="none" stroke="#faf6ec" stroke-width="18"/><ellipse cx="398" cy="183" rx="70" ry="59" fill="#795037"/><ellipse cx="398" cy="183" rx="61" ry="50" fill="#b9804d"/><path d="M399 210C347 176 370 156 399 177C427 152 453 181 399 210" fill="#f7e8cd"/><path d="M360 70Q347 43 364 22M397 83Q413 57 398 31" fill="none" stroke="#f6ebdb" stroke-width="5" opacity=".65"/>`,
  }[kind];
  return (
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 380">${content}</svg>`)
  );
};

export const demoPixivArt = () => art('palette');
const coffee = 'https://machi-note.example/kissa/morning';
const coast = 'https://tabi.example/walk/seaside';
const design = 'https://layout.example/notes/spacing';

// 実際のライブラリと同じく、全文検索に使う記事本文はカードと分けておく。
export const demoArticles = new Map([
  [
    coffee,
    '改札から5分、路地を入った先にある喫茶店。朝の一杯は、ネルドリップでじっくり抽出した深煎りのブレンドです。窓際の席からは電車も見えます。',
  ],
  [
    coast,
    '港を過ぎて青いベンチを曲がると、干潮の時間だけ潮だまりを観察できる岩場があります。橋を渡れば灯台はもうすぐです。',
  ],
]);

type Sample = { memo?: string; attachment?: string } & (
  | {
      title: string;
      url: string;
      text: string;
      tags: string[];
      postedAt?: string;
      social?: SocialSource;
      pixiv?: Bookmark['pixiv'];
      nicoAuthor?: Bookmark['nicoAuthor'];
      nicoTags?: string[];
      instagram?: Bookmark['instagram'];
      authorOverride?: string;
      textEdited?: true;
    }
  | {
      name: string;
      handle: string;
      text: string;
      tags: string[];
      art?: Parameters<typeof art>[0];
      link?: string;
      linkLabel?: string;
    }
);

const entries: Sample[] = [
  {
    title: '駅から歩ける、朝の喫茶店5軒',
    url: coffee,
    postedAt: '2026-10-17T00:30:00.000Z',
    text: '待ち合わせまでの一時間、どこで過ごそう。焼きたての厚切りトーストが名物の店から、ひとりで本を読める静かな店まで、駅から徒歩10分以内の喫茶店を集めました。朝食メニューの注文が何時までできるか、平日と週末で開店時間が変わるかも、一軒ずつ聞いてきました。巻末の地図には、自家焙煎の豆を量り売りするお店も載せています。',
    tags: ['珈琲', '行きたい'],
  },
  {
    name: '珈琲と日々',
    handle: 'coffee_sample',
    link: coffee,
    linkLabel: 'machi-note.example/kissa/mor…',
    text: 'この記事の3軒目、やっと行けた。\nmachi-note.example/kissa/mor…\n窓際の席から電車が見えるんだけど、窓が二重で店内は思いのほか静か。\n\n注文したのは卵サンドと深煎りのブレンド。読みかけの本を一章だけ、のつもりが気づけば一時間。\n\n帰りに自家焙煎の豆を100g買った。明日の朝が楽しみ。',
    tags: ['珈琲', '読書'],
  },
  {
    name: '暮らしの余白',
    handle: 'yohaku_sample',
    art: 'room',
    memo: '模様替えの参考に。\n窓際に置く本棚は低めに。\n週末に窓の下の高さを測って、文庫本が何段入るか確認する。',
    text: '本棚を窓の隣に移したら、朝の光だけで本が読めるようになった。',
    tags: ['暮らし', '読書'],
  },
  {
    name: 'アイデアの種',
    handle: 'idea_sample',
    text: '思いついたことは、タイトルだけでも書いておく。翌日見ると、自分でも何のことかわからない時があるけど。',
    tags: [],
  },
  {
    title: '旅のスケッチに使いたい配色',
    url: 'https://www.pixiv.net/artworks/999999999901',
    postedAt: '2026-10-13T12:31:00.000Z',
    pixiv: {
      title: '旅のスケッチに使いたい配色',
      author: '水瀬こより',
      authorId: '999999999901',
      tags: ['オリジナル', '風景', '夕暮れ', '湖畔', '山並み'],
    },
    text: '',
    memo: '次の表紙の参考に。夕焼けと水面の色の組み合わせが好き。',
    tags: ['配色', '旅'],
    social: { network: 'pixiv', actions: ['like', 'bookmark'] },
  },
  {
    title: '窓辺の本棚をつくる',
    url: 'https://www.youtube.com/watch?v=demo1234567',
    postedAt: '2026-09-02',
    text: '窓の下に収まる小さな本棚を、板を組み合わせて作ります。\n00:42 板の寸法を決める\n03:10 棚板を取り付ける\n06:25 蜜蝋ワックスで仕上げる',
    tags: ['暮らし'],
    social: { network: 'youtube', actions: ['like'] },
  },
  {
    title: '',
    url: 'https://bsky.app/profile/sora.example/post/3ldemo7sky222',
    postedAt: '2026-11-23T07:46:00.000Z',
    text: '日が沈んでからの15分、海と空の境目が消える時間が好き。今日は水平線の近くに、細い月も見えました。',
    tags: ['旅', '配色'],
    social: {
      network: 'bluesky',
      actions: ['like', 'bookmark'],
      author: { name: '空の観測帳', handle: 'sora.example' },
    },
  },
  {
    title: '',
    url: 'https://misskey.io/notes/demo7coffee',
    postedAt: '2026-11-22T02:28:00.000Z',
    text: '珈琲の香りを言葉で残す練習。\n今日は浅煎りの豆を少し粗めに。\nひと口目は白い花、少し冷めると黄桃のような甘み。\n\n週末は同じ豆で、湯温だけを変えてみます。',
    tags: ['珈琲'],
    social: {
      network: 'misskey',
      actions: ['like'],
      author: { name: '朝の焙煎室', handle: 'roast@misskey.io' },
    },
  },
  {
    name: '週末のよりみち',
    handle: 'yorimichi_sample',
    link: coast,
    art: 'sea',
    text: '海辺の散歩道、地図にある青いベンチが目印。ここから先は砂浜を歩けます。',
    tags: ['旅', '行きたい'],
  },
  {
    title: '海辺の駅から灯台まで、半日のお散歩地図',
    url: coast,
    postedAt: '2025-05-04',
    text: '小さな漁港と古い商店街を抜けて灯台へ。全長4kmの道を、休憩できるベンチやパン屋と一緒に紹介します。舗装された道だけを歩きたい人のための迂回ルートもあります。',
    tags: ['旅', '地図'],
  },
  {
    name: '本棚だより',
    handle: 'books_sample',
    text: '読み返すたびに、違うところに線を引きたくなる本がある。\n\n去年の自分が線を引いたのは、どんな一節だっただろう。',
    tags: ['読書', 'ことば'],
  },
  {
    title: '',
    url: 'https://books.example/reading-list',
    text: '',
    tags: ['読書', 'あとで読む'],
  },
  {
    name: 'つくるノート',
    handle: 'tsukuru_sample',
    link: design,
    art: 'type',
    text: '見出しの上と下、余白を少し変えるだけで段落のまとまりが見えてくる。作例を並べて見ると分かりやすい。',
    tags: ['デザイン', 'アイデア'],
  },
  {
    title: '文字と余白の小さな実験室',
    url: design,
    postedAt: '2026-11-26T04:00:00.000Z',
    text: '行間や段落の間隔を変えながら、日本語の組版を見比べられる作例集です。',
    tags: ['デザイン', 'あとで読む'],
  },
  {
    name: '朝ごはん手帖',
    handle: 'morning_sample',
    art: 'coffee',
    link: coffee + '?utm_source=x',
    linkLabel: 'machi-note.example/kissa/morning…',
    text: '駅前の喫茶店、開店直後に行くとまだパンが温かい。\n\n厚切りトーストにバターをたっぷり。\n次はこの地図の2軒目にも寄ってみよう。\n\nmachi-note.example/kissa/morning…',
    tags: ['珈琲', '暮らし'],
  },
  {
    name: 'ことばのメモ',
    handle: 'kotoba_sample',
    text: '旅先で買った文庫本に、切符をしおり代わりに挟んでおく。開くたびに、どこで読んだ本か思い出せる。',
    tags: ['ことば', '旅'],
  },
  {
    title: '',
    url: 'https://www.instagram.com/reel/TrueFavDemo/',
    postedAt: '2026-11-04T06:12:00.000Z',
    attachment: demoCover,
    instagram: { author: '夕景ノート' },
    text: '夕暮れの湖。金色の光が水面にゆっくり広がる様子を眺めていました。 #夕景',
    memo: '水面に映る光の色を参考にしたい。',
    tags: ['旅', '写真'],
  },
  {
    title: '',
    url: 'https://www.tiktok.com/@truefav_sample/video/7000000000000000001',
    postedAt: '2026-08-07',
    text: 'ミルクをゆっくり注いで、カップの中央に小さな葉っぱを描きます。',
    tags: ['珈琲'],
    social: { network: 'tiktok', actions: ['bookmark'] },
  },
  {
    title: '雨音とピアノ、静かな夜に',
    url: 'https://www.nicovideo.jp/watch/sm9999999901',
    postedAt: '2026-07-05T14:00:00.000Z',
    nicoAuthor: { name: '夜更けの鍵盤', id: '9999999901' },
    nicoTags: ['作業用BGM', 'ピアノ', '雨音', '癒し'],
    text: '',
    memo: '後半の静かな曲が好き。',
    tags: ['音楽'],
    social: { network: 'niconico', actions: ['like', 'bookmark'] },
  },
  {
    title: '雨上がりの商店街',
    url: 'https://seiga.nicovideo.jp/seiga/im9999999902',
    postedAt: '2026-09-10T09:30:00.000Z',
    nicoAuthor: { name: '街角スケッチ', id: '9999999902' },
    nicoTags: ['オリジナル', '背景', '商店街', '水彩画'],
    text: '',
    tags: ['風景', '配色'],
    social: { network: 'seiga', actions: ['bookmark'] },
  },
  {
    title: '',
    url: 'https://mastodon.social/@truefav_sample/123456789012345678',
    text: '小さな活版印刷の工房で、初めて自分の名刺を刷った。紙のへこみまでうれしい。',
    tags: ['デザイン'],
    postedAt: '2026-11-10T07:15:00.000Z',
    social: {
      network: 'mastodon',
      actions: ['like'],
      author: { name: '紙の手帖', handle: 'truefav_sample@mastodon.social' },
    },
  },
  {
    title: '',
    url: 'https://www.threads.com/@truefav_sample/post/TrueFavDemo',
    postedAt: '2026-11-01T02:40:00.000Z',
    text: '毎週日曜の朝にだけ開く、古本と焼き菓子のお店。',
    tags: ['読書'],
  },
  {
    title: '週末の小さな朝市',
    url: 'https://www.facebook.com/truefav.sample/posts/100000000000001',
    text: '',
    memo: '次に朝市を訪れたときに、焼きたてのパンを探す。',
    tags: ['旅'],
  },
  {
    title: '窓際で育てる小さなハーブ園',
    url: 'https://www.reddit.com/r/truefav_sample/comments/demo123/',
    postedAt: '2026-06-05T04:15:00.000Z',
    text: 'バジルとミントを別々の鉢に植えました。',
    textEdited: true,
    authorOverride: 'u/truefav_sample',
    tags: ['暮らし'],
  },
];

// 開き直したら編集前の状態に戻るよう、デモのカードは毎回作り直す。
export function demoPosts(): Favorite[] {
  return entries.map((entry, i): Favorite => {
    const savedAt = new Date(Date.UTC(2026, 11, 12 - i, 2)).toISOString();
    const common = {
      id: 'demo-' + (i + 1),
      text: entry.text,
      memo: entry.memo,
      savedAt,
      updatedAt: savedAt,
      ...(entry.attachment && {
        attachments: { images: [{ data: entry.attachment, share: true as const }], cover: 0 },
      }),
      tags: withDomainTag('url' in entry ? entry.url : 'https://x.com/', [...entry.tags]),
    };
    if ('url' in entry) {
      return {
        ...common,
        kind: 'bookmark',
        url: entry.url,
        title: entry.title || new URL(entry.url).hostname,
        postedAt: entry.postedAt,
        social: entry.social,
        authorOverride: entry.authorOverride,
        textEdited: entry.textEdited,
        pixiv: entry.pixiv,
        nicoAuthor: entry.nicoAuthor,
        nicoTags: entry.nicoTags,
        instagram: entry.instagram,
      };
    }
    const start = entry.linkLabel ? entry.text.indexOf(entry.linkLabel) : -1;
    return {
      ...common,
      kind: 'post',
      author: { name: entry.name, handle: entry.handle },
      url: 'https://x.com/',
      postedAt: new Date(Date.UTC(2026, 11, 12 - i, 1, 20)).toISOString(),
      media: entry.art ? [{ type: 'image', url: art(entry.art) }] : [],
      textLinks:
        entry.link && entry.linkLabel && start >= 0
          ? [{ start, end: start + entry.linkLabel.length, url: entry.link }]
          : undefined,
      links: entry.link ? [entry.link] : [],
      source: 'like',
    };
  });
}
