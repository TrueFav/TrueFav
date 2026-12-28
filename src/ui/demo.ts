import { withDomainTag } from '../lib/domain-tags';
import { currentLanguage, uiText } from '../lib/i18n';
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

// 表示言語で切り替えるのは固定の作例だけ。実際のカードや利用者の入力は変換しない。
export function sample<T>(ja: T, en: T, ko: T, simplified: T, traditional: T): T {
  return { ja, en, ko, 'zh-CN': simplified, 'zh-TW': traditional }[currentLanguage()];
}

// 通常デモの検索ボタンとサイドバーの案内には、同じ作例の検索語を使う。
export function demoSearchExamples(searchArticles: boolean) {
  const lang = currentLanguage();
  const [articleTerm, ...examples] = {
    ja: ['ネルドリップ', '自家焙煎', '表紙', '海辺', '余白 -本棚'],
    en: ['cloth filter', 'coffee', 'sunset', 'watercolor', 'reading -coffee'],
    ko: ['융 필터', '커피', '노을', '수채화', '독서 -커피'],
    'zh-CN': ['绒布滤网', '咖啡', '晚霞', '水彩画', '阅读 -咖啡'],
    'zh-TW': ['絨布濾網', '咖啡', '晚霞', '水彩畫', '閱讀 -咖啡'],
  }[lang];
  const terms = [
    ...(searchArticles ? [articleTerm] : []),
    ...examples,
    'Bluesky',
    'Misskey',
    'Instagram',
    'Facebook',
    'TikTok',
    uiText('ニコニコ動画', 'Niconico Video'),
    uiText('ニコニコ静画', 'Niconico Seiga'),
    ...(lang === 'ja' ? ['作業用BGM', '水彩画'] : []),
    'Mastodon',
    'Threads',
    'Reddit',
  ];
  const tip = searchArticles
    ? uiText('「{0}」で検索。\n記事本文も探せます。', 'Search for “{0}” in saved articles.', articleTerm)
    : uiText('検索する言葉やタグを変えてみてください。', 'Try another search or change the filters.');
  return { terms, tip };
}

// 実際のライブラリと同じく、全文検索に使う記事本文はカードと分けておく。
export const demoArticles = {
  get(url: string) {
    if (url === coffee)
      return sample(
        '改札から5分、路地を入った先にある喫茶店。朝の一杯は、ネルドリップでじっくり抽出した深煎りのブレンドです。窓際の席からは電車も見えます。',
        'Five minutes from the station, look for a narrow lane on the left. The barista pours hot water slowly through a flannel cloth filter for a rich, dark morning blend. Take the window seat to watch the trains go by.',
        '역에서 5분쯤 걸어 골목으로 들어서면 나오는 카페. 아침에는 융 필터로 천천히 내린 진한 다크 로스트 블렌드를 마실 수 있어요. 창가에 앉으면 기차도 보여요.',
        '出站步行五分钟，拐进小巷就是这家咖啡馆。清晨的第一杯，是用绒布滤网慢慢冲出的深烘拼配咖啡。坐在窗边还能看到火车。',
        '出站走五分鐘，轉進巷子就到了。早晨的第一杯，是用絨布濾網慢慢手沖的深焙配方咖啡。坐在窗邊還能看見火車。',
      );
    if (url === coast)
      return sample(
        '港を過ぎて青いベンチを曲がると、干潮の時間だけ潮だまりを観察できる岩場があります。橋を渡れば灯台はもうすぐです。',
        'Just past the harbor, turn at the blue bench. At low tide you can pick your way between tide pools on the rocks. Cross the bridge and the lighthouse is just ahead.',
        '항구를 지나 파란 벤치에서 꺾으면 썰물 때만 웅덩이를 관찰할 수 있는 바위 지대가 나옵니다. 다리를 건너면 등대가 바로 앞이에요.',
        '过了港口，在蓝色长椅处转弯，就能看到一片礁石。只有退潮时才能观察潮池。过了桥，灯塔就不远了。',
        '經過漁港，在藍色長椅旁轉彎，就會看見一片礁岩。退潮時才能觀察潮池。過了橋，燈塔就快到了。',
      );
  },
};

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

function sampleEntries(): Sample[] {
  return [
    {
      title: sample(
        '駅から歩ける、朝の喫茶店5軒',
        'Five cafés for breakfast near the station',
        '역에서 걸어갈 수 있는 아침 카페 5곳',
        '车站附近适合吃早餐的 5 家咖啡馆',
        '從車站走得到的 5 間早餐咖啡館',
      ),
      url: coffee,
      postedAt: '2026-10-17T00:30:00.000Z',
      text: sample(
        '待ち合わせまでの一時間、どこで過ごそう。焼きたての厚切りトーストが名物の店から、ひとりで本を読める静かな店まで、駅から徒歩10分以内の喫茶店を集めました。朝食メニューの注文が何時までできるか、平日と週末で開店時間が変わるかも、一軒ずつ聞いてきました。巻末の地図には、自家焙煎の豆を量り売りするお店も載せています。',
        'An hour to spare before meeting a friend? These five cafés are within a ten-minute walk of the station. One makes thick slices of toast with bread fresh from the oven. Another has quiet corners for reading alone. We checked breakfast hours and weekend opening times at each one. The map at the end also shows which cafés sell coffee beans roasted in-house.',
        '약속까지 한 시간, 어디서 보낼까? 갓 구운 두툼한 토스트로 유명한 곳부터 혼자 조용히 책을 읽기 좋은 곳까지, 역에서 걸어서 10분 안에 있는 카페를 모았습니다. 아침 메뉴 주문 마감 시간과 평일과 주말의 영업시간 차이도 직접 물어봤어요. 글 끝의 지도에는 직접 볶은 커피 원두를 무게 단위로 파는 곳도 표시했습니다.',
        '离约好的时间还有一小时，去哪儿坐坐？从以厚切吐司出名的小店，到适合一个人安静读书的角落，我们选了几家从车站步行十分钟就能到的咖啡馆。还逐家问了早餐供应到几点，周末开门时间和平时有没有区别。文末地图上也标出了散卖自烘咖啡豆的店。',
        '離約好的時間還有一小時，去哪裡坐坐？從招牌現烤厚片吐司，到適合一個人安靜讀書的角落，我們挑了幾間從車站走十分鐘就能到的咖啡館。還逐間問了早餐供應到幾點，週末開店時間和平日有沒有不同。文末地圖也標出可以秤重買自家烘焙咖啡豆的店。',
      ),
      tags: sample(
        ['珈琲', '行きたい'],
        ['Coffee', 'Places to go'],
        ['커피', '가고 싶은 곳'],
        ['咖啡', '想去'],
        ['咖啡', '想去'],
      ),
    },
    {
      name: sample('珈琲と日々', 'Coffee Diaries', '커피와 나날', '咖啡日记', '咖啡日記'),
      handle: 'coffee_sample',
      link: coffee,
      linkLabel: 'machi-note.example/kissa/mor…',
      text: sample(
        'この記事の3軒目、やっと行けた。\nmachi-note.example/kissa/mor…\n窓際の席から電車が見えるんだけど、窓が二重で店内は思いのほか静か。\n\n注文したのは卵サンドと深煎りのブレンド。読みかけの本を一章だけ、のつもりが気づけば一時間。\n\n帰りに自家焙煎の豆を100g買った。明日の朝が楽しみ。',
        'I finally tried the third place on this list.\nmachi-note.example/kissa/mor…\nYou can watch the trains from the window seat. The double glazing keeps the café surprisingly quiet.\n\nI ordered an egg sandwich and a dark roast. I meant to read one chapter. An hour went by.\n\nI brought home 100 g of their house-roasted coffee for tomorrow morning.',
        '이 글에서 세 번째로 소개한 카페에 드디어 다녀왔다.\nmachi-note.example/kissa/mor…\n창가 자리에서 기차가 보이는데 이중창이라 생각보다 조용했다.\n\n달걀 샌드위치와 다크 로스트 블렌드를 주문했다. 읽던 책 한 장만 더 읽으려다 어느새 한 시간.\n\n돌아오는 길에 직접 볶은 원두도 100g 샀다. 내일 아침이 기다려진다.',
        '终于去了文章里的第三家店。\nmachi-note.example/kissa/mor…\n从窗边能看见火车，双层玻璃让店里比想象中安静得多。\n\n点了鸡蛋三明治和深烘拼配咖啡。原本只打算把手上的书再读一章，回过神来已经过了一小时。\n\n走前买了 100 克店里自己烘的豆子。开始期待明天早上了。',
        '終於去了文章裡的第三間店。\nmachi-note.example/kissa/mor…\n坐在窗邊就看得到火車，雙層玻璃讓店裡比想像中安靜許多。\n\n點了雞蛋三明治和深焙配方咖啡。本來只打算把手上的書再讀一章，回過神來已經過了一小時。\n\n回家前買了 100 克店裡自己烘的豆子。好期待明天早上。',
      ),
      tags: sample(
        ['珈琲', '読書'],
        ['Coffee', 'Reading'],
        ['커피', '독서'],
        ['咖啡', '阅读'],
        ['咖啡', '閱讀'],
      ),
    },
    {
      name: sample('暮らしの余白', 'Room to Breathe', '일상의 여백', '生活留白', '生活留白'),
      handle: 'yohaku_sample',
      art: 'room',
      memo: sample(
        '模様替えの参考に。\n窓際に置く本棚は低めに。\n週末に窓の下の高さを測って、文庫本が何段入るか確認する。',
        'Ideas for rearranging the room.\nKeep the new bookcase low.\nMeasure the space under the window this weekend and see how many rows of paperbacks will fit.',
        '방을 꾸밀 때 참고하기.\n창가에는 낮은 책장을 두자.\n주말에 창문 아래 높이를 재서 문고본을 몇 단까지 꽂을 수 있는지 확인하기.',
        '重新布置房间时参考。\n窗边放个矮书架。\n周末量一下窗台高度，看看能放几层口袋书。',
        '重新布置房間時參考。\n窗邊放個矮書櫃。\n週末量一下窗台高度，看看能放幾層袖珍書。',
      ),
      text: sample(
        '本棚を窓の隣に移したら、朝の光だけで本が読めるようになった。',
        'I moved the bookcase next to the window. Now there’s enough morning light for reading without a lamp.',
        '책장을 창가로 옮기고 나니 아침 햇살만으로도 책을 읽을 수 있게 됐다.',
        '把书架挪到窗边后，只靠晨光就能读书了。',
        '把書櫃挪到窗邊後，光靠晨光就能看書了。',
      ),
      tags: sample(
        ['暮らし', '読書'],
        ['Home', 'Reading'],
        ['생활', '독서'],
        ['生活', '阅读'],
        ['生活', '閱讀'],
      ),
    },
    {
      name: sample('アイデアの種', 'Seeds of Ideas', '아이디어 씨앗', '灵感种子', '靈感種子'),
      handle: 'idea_sample',
      text: sample(
        '思いついたことは、タイトルだけでも書いておく。翌日見ると、自分でも何のことかわからない時があるけど。',
        'I write down every idea, even if it’s just a title. By the next day I sometimes have no idea what I meant.',
        '떠오른 생각은 제목만이라도 적어 둔다. 다음 날 보면 나도 무슨 뜻인지 모를 때가 있지만.',
        '想到什么就记下来，哪怕只写个标题。虽然第二天再看，有时连自己也不知道是什么意思。',
        '想到什麼就記下來，哪怕只寫個標題。雖然隔天再看，有時連自己也看不懂。',
      ),
      tags: [],
    },
    {
      title: sample(
        '旅のスケッチに使いたい配色',
        'A color palette for my travel sketchbook',
        '여행 스케치에 쓰고 싶은 색 조합',
        '想用在旅行速写里的配色',
        '想用在旅行速寫裡的配色',
      ),
      url: 'https://www.pixiv.net/artworks/999999999901',
      postedAt: '2026-10-13T12:31:00.000Z',
      pixiv: {
        title: sample(
          '旅のスケッチに使いたい配色',
          'A color palette for my travel sketchbook',
          '여행 스케치에 쓰고 싶은 색 조합',
          '想用在旅行速写里的配色',
          '想用在旅行速寫裡的配色',
        ),
        author: sample('水瀬こより', 'Koyori Minase', '미나세 코요리', '水濑小依', '水瀨小依'),
        authorId: '999999999901',
        tags: sample(
          ['オリジナル', '風景', '夕暮れ', '湖畔', '山並み'],
          ['Original', 'Landscape', 'Dusk', 'Lakeside', 'Mountains'],
          ['오리지널', '풍경', '해 질 녘', '호숫가', '산맥'],
          ['原创', '风景', '黄昏', '湖畔', '群山'],
          ['原創', '風景', '黃昏', '湖畔', '群山'],
        ),
      },
      text: '',
      memo: sample(
        '次の表紙の参考に。夕焼けと水面の色の組み合わせが好き。',
        'For my next cover. I love the way the sunset colors play against the blue of the lake.',
        '다음 표지에 참고하기. 노을과 수면의 색 조합이 마음에 든다.',
        '给下次做封面留个参考。喜欢晚霞和水面的配色。',
        '留著做下次封面的參考。喜歡晚霞和水面的配色。',
      ),
      tags: sample(['配色', '旅'], ['Color', 'Travel'], ['배색', '여행'], ['配色', '旅行'], ['配色', '旅行']),
      social: { network: 'pixiv', actions: ['like', 'bookmark'] },
    },
    {
      title: sample(
        '窓辺の本棚をつくる',
        'Build a bookcase under a window',
        '창가에 놓을 책장 만들기',
        '动手做个窗边书架',
        '動手做個窗邊書櫃',
      ),
      url: 'https://www.youtube.com/watch?v=demo1234567',
      postedAt: '2026-09-02',
      text: sample(
        '窓の下に収まる小さな本棚を、板を組み合わせて作ります。\n00:42 板の寸法を決める\n03:10 棚板を取り付ける\n06:25 蜜蝋ワックスで仕上げる',
        'A simple wooden bookcase that fits below the windowsill.\n00:42 Measure the boards\n03:10 Fit the shelves\n06:25 Finish with beeswax',
        '나무판을 조립해 창문 아래에 꼭 맞는 작은 책장을 만듭니다.\n00:42 판 크기 정하기\n03:10 선반 달기\n06:25 밀랍 왁스로 마감하기',
        '用木板做个刚好能放在窗台下的小书架。\n00:42 确定木板尺寸\n03:10 安装搁板\n06:25 用蜂蜡收尾',
        '用木板做個剛好能放在窗台下的小書櫃。\n00:42 決定木板尺寸\n03:10 安裝層板\n06:25 用蜂蠟收尾',
      ),
      tags: sample(['暮らし'], ['Home'], ['생활'], ['生活'], ['生活']),
      social: { network: 'youtube', actions: ['like'] },
    },
    {
      title: '',
      url: 'https://bsky.app/profile/sora.example/post/3ldemo7sky222',
      postedAt: '2026-11-23T07:46:00.000Z',
      text: sample(
        '日が沈んでからの15分、海と空の境目が消える時間が好き。今日は水平線の近くに、細い月も見えました。',
        'I love those fifteen minutes after sunset when the line between sea and sky disappears. Today there was a sliver of moon right above the horizon.',
        '해가 진 뒤 15분, 바다와 하늘의 경계가 사라지는 시간이 좋다. 오늘은 수평선 근처에 가느다란 달도 보였다.',
        '喜欢日落后的那十五分钟，海天之间的界线消失了。今天还在海平面附近看见了一弯细月。',
        '喜歡日落後的那十五分鐘，海天之間的界線消失了。今天還在海平面附近看見一彎細月。',
      ),
      tags: sample(['旅', '配色'], ['Travel', 'Color'], ['여행', '배색'], ['旅行', '配色'], ['旅行', '配色']),
      social: {
        network: 'bluesky',
        actions: ['like', 'bookmark'],
        author: {
          name: sample('空の観測帳', 'Sky Journal', '하늘 관찰 일지', '天空观察簿', '天空觀察筆記'),
          handle: 'sora.example',
        },
      },
    },
    {
      title: '',
      url: 'https://misskey.io/notes/demo7coffee',
      postedAt: '2026-11-22T02:28:00.000Z',
      text: sample(
        '珈琲の香りを言葉で残す練習。\n今日は浅煎りの豆を少し粗めに。\nひと口目は白い花、少し冷めると黄桃のような甘み。\n\n週末は同じ豆で、湯温だけを変えてみます。',
        'Trying to put the aroma of coffee into words.\nI ground today’s light roast a little coarser.\nWhite blossoms on the first sip, then the sweetness of a ripe peach as it cooled.\n\nThis weekend I’ll use the same beans and change just the water temperature.',
        '커피 향을 글로 남기는 연습.\n오늘은 약하게 볶은 원두를 조금 굵게 갈았다.\n첫 모금에선 흰 꽃 향이 나고 조금 식으니 황도 같은 단맛이 난다.\n\n주말에는 같은 원두로 물 온도만 바꿔 봐야지.',
        '练习用文字记录咖啡香气。\n今天把浅烘豆磨粗了一点。\n第一口有白花香，稍凉后尝到了黄桃般的甜味。\n\n周末用同一款豆子，只改水温试试。',
        '練習用文字記下咖啡香氣。\n今天把淺焙豆磨粗了一點。\n第一口有白花香，稍微放涼後喝到了黃桃般的甜味。\n\n週末用同一款豆子，只改水溫試試。',
      ),
      tags: sample(['珈琲'], ['Coffee'], ['커피'], ['咖啡'], ['咖啡']),
      social: {
        network: 'misskey',
        actions: ['like'],
        author: {
          name: sample('朝の焙煎室', 'Morning Roastery', '아침 로스팅실', '晨间烘焙室', '晨間烘豆室'),
          handle: 'roast@misskey.io',
        },
      },
    },
    {
      name: sample('週末のよりみち', 'Weekend Detours', '주말의 샛길', '周末绕个弯', '週末繞個彎'),
      handle: 'yorimichi_sample',
      link: coast,
      art: 'sea',
      text: sample(
        '海辺の散歩道、地図にある青いベンチが目印。ここから先は砂浜を歩けます。',
        'Look for the blue bench marked on the map. That’s where the coast path meets the beach, and you can walk the rest of the way on the sand.',
        '해변 산책길에서는 지도에 표시된 파란 벤치를 찾아보세요. 여기부터 모래사장을 걸을 수 있어요.',
        '走海边小路时，认准地图上的蓝色长椅。从这里开始就能沿着沙滩走了。',
        '沿海邊散步時，找找地圖上標的藍色長椅。從這裡開始就能沿著沙灘走了。',
      ),
      tags: sample(
        ['旅', '行きたい'],
        ['Travel', 'Places to go'],
        ['여행', '가고 싶은 곳'],
        ['旅行', '想去'],
        ['旅行', '想去'],
      ),
    },
    {
      title: sample(
        '海辺の駅から灯台まで、半日のお散歩地図',
        'A half-day walk from the seaside station to the lighthouse',
        '바닷가 역에서 등대까지, 반나절 산책 지도',
        '从海边车站到灯塔，半日散步地图',
        '從海邊車站到燈塔，半日散步地圖',
      ),
      url: coast,
      postedAt: '2025-05-04',
      text: sample(
        '小さな漁港と古い商店街を抜けて灯台へ。全長4kmの道を、休憩できるベンチやパン屋と一緒に紹介します。舗装された道だけを歩きたい人のための迂回ルートもあります。',
        'Follow this four-kilometer route past a little fishing harbor and along an old shopping street. The map marks the benches and bakeries on the way to the lighthouse, with an alternative route that stays on paved paths.',
        '작은 어항과 오래된 상점가를 지나 등대까지 걷는 4km 코스입니다. 쉬어 갈 벤치와 빵집, 포장도로로만 걷는 우회로도 표시했어요.',
        '穿过小渔港和老商街，走到灯塔。全程 4 公里，沿途可以歇脚的长椅和面包店都标好了。还有一条全程走铺装路面的绕行路线。',
        '穿過小漁港和老商店街，走到燈塔。全程 4 公里，沿途可以休息的長椅和麵包店都標好了。也有一條全程走鋪面道路的替代路線。',
      ),
      tags: sample(['旅', '地図'], ['Travel', 'Maps'], ['여행', '지도'], ['旅行', '地图'], ['旅行', '地圖']),
    },
    {
      name: sample('本棚だより', 'From the Bookshelf', '독서 편지', '阅读来信', '閱讀來信'),
      handle: 'books_sample',
      text: sample(
        '読み返すたびに、違うところに線を引きたくなる本がある。\n\n去年の自分が線を引いたのは、どんな一節だっただろう。',
        'I keep reading the same book. Every time, I want to underline a different passage.\n\nI wonder which lines caught my eye last year.',
        '다시 읽을 때마다 다른 곳에 밑줄을 긋고 싶은 책이 있다.\n\n작년의 나는 어느 구절에 밑줄을 그었을까.',
        '有些书每次重读，都想在不同的地方画线。\n\n去年的我，画下了哪句话呢？',
        '有些書每次重讀，都想在不同的地方畫線。\n\n去年的我，畫下了哪句話呢？',
      ),
      tags: sample(
        ['読書', 'ことば'],
        ['Reading', 'Words'],
        ['독서', '말과 글'],
        ['阅读', '文字'],
        ['閱讀', '文字'],
      ),
    },
    {
      title: '',
      url: 'https://books.example/reading-list',
      text: '',
      tags: sample(
        ['読書', 'あとで読む'],
        ['Reading', 'Read later'],
        ['독서', '나중에 읽기'],
        ['阅读', '稍后读'],
        ['閱讀', '稍後閱讀'],
      ),
    },
    {
      name: sample('つくるノート', 'Making Notes', '만들기 노트', '创作笔记', '創作筆記'),
      handle: 'tsukuru_sample',
      link: design,
      art: 'type',
      text: sample(
        '見出しの上と下、余白を少し変えるだけで段落のまとまりが見えてくる。作例を並べて見ると分かりやすい。',
        'Change the space above and below a heading just a little and you can see which paragraphs belong together. Try comparing these examples side by side.',
        '제목 위아래의 여백만 조금 바꿔도 문단의 구분이 또렷해진다. 예시를 나란히 놓고 보면 차이가 잘 보인다.',
        '稍微调整一下标题上下的留白，段落层次就清楚了。把例子并排放着看最直观。',
        '稍微調整標題上下的留白，段落層次就清楚了。把範例排在一起看最明顯。',
      ),
      tags: sample(
        ['デザイン', 'アイデア'],
        ['Design', 'Ideas'],
        ['디자인', '아이디어'],
        ['设计', '灵感'],
        ['設計', '靈感'],
      ),
    },
    {
      title: sample(
        '文字と余白の小さな実験室',
        'A small lab for type and spacing',
        '글자와 여백의 작은 실험실',
        '文字与留白小实验室',
        '文字與留白小實驗室',
      ),
      url: design,
      postedAt: '2026-11-26T04:00:00.000Z',
      text: sample(
        '行間や段落の間隔を変えながら、日本語の組版を見比べられる作例集です。',
        'Adjust the space between lines and paragraphs to see how it changes the feel of a page set in Japanese.',
        '줄 간격과 문단 간격을 바꿔 가며 일본어 조판을 비교해 볼 수 있는 예시 모음입니다.',
        '这组示例可以调整行距和段距，比较不同的日文排版效果。',
        '這組範例能調整行距和段落間距，比較不同的日文排版效果。',
      ),
      tags: sample(
        ['デザイン', 'あとで読む'],
        ['Design', 'Read later'],
        ['디자인', '나중에 읽기'],
        ['设计', '稍后读'],
        ['設計', '稍後閱讀'],
      ),
    },
    {
      name: sample('朝ごはん手帖', 'Breakfast Notes', '아침 식사 수첩', '早餐手记', '早餐手記'),
      handle: 'morning_sample',
      art: 'coffee',
      link: coffee + '?utm_source=x',
      linkLabel: 'machi-note.example/kissa/morning…',
      text: sample(
        '駅前の喫茶店、開店直後に行くとまだパンが温かい。\n\n厚切りトーストにバターをたっぷり。\n次はこの地図の2軒目にも寄ってみよう。\n\nmachi-note.example/kissa/morning…',
        'Get to the café by the station right as it opens and the bread is still warm.\n\nThick toast with plenty of butter. Next time I’ll try the second stop on this map.\n\nmachi-note.example/kissa/morning…',
        '역 앞 카페는 문을 열자마자 가면 빵이 아직 따뜻하다.\n\n두툼한 토스트에 버터를 듬뿍.\n다음엔 이 지도의 두 번째 가게도 들러 봐야지.\n\nmachi-note.example/kissa/morning…',
        '车站前的那家店，刚开门就去的话，面包还是热的。\n\n厚切吐司抹上满满的黄油。\n下次也去试试地图上的第二家。\n\nmachi-note.example/kissa/morning…',
        '車站前的那間店，剛開門就去的話，麵包還是熱的。\n\n厚片吐司抹上滿滿的奶油。\n下次也去試試地圖上的第二間。\n\nmachi-note.example/kissa/morning…',
      ),
      tags: sample(
        ['珈琲', '暮らし'],
        ['Coffee', 'Home'],
        ['커피', '생활'],
        ['咖啡', '生活'],
        ['咖啡', '生活'],
      ),
    },
    {
      name: sample('ことばのメモ', 'Words to Keep', '기억할 말', '字句随记', '字句隨記'),
      handle: 'kotoba_sample',
      text: sample(
        '旅先で買った文庫本に、切符をしおり代わりに挟んでおく。開くたびに、どこで読んだ本か思い出せる。',
        'When I buy a paperback on a trip, I use my train ticket as a bookmark. Every time I open the book, I remember where I was when I read it.',
        '여행지에서 산 문고본에 기차표를 책갈피로 끼워 둔다. 펼칠 때마다 어디서 읽었는지 떠오른다.',
        '在旅途中买的口袋书里夹一张车票当书签。每次翻开，都能想起当时在哪里读这本书。',
        '在旅行時買的小書裡夾張車票當書籤。每次翻開，都能想起當時在哪裡讀這本書。',
      ),
      tags: sample(
        ['ことば', '旅'],
        ['Words', 'Travel'],
        ['말과 글', '여행'],
        ['文字', '旅行'],
        ['文字', '旅行'],
      ),
    },
    {
      title: '',
      url: 'https://www.instagram.com/reel/TrueFavDemo/',
      postedAt: '2026-11-04T06:12:00.000Z',
      attachment: demoCover,
      instagram: { author: sample('夕景ノート', 'Evening Light', '노을 노트', '暮色笔记', '暮色筆記') },
      text: sample(
        '夕暮れの湖。金色の光が水面にゆっくり広がる様子を眺めていました。 #夕景',
        'I stayed by the lake at dusk and watched the gold spread slowly across the water. #sunset',
        '해 질 녘의 호수. 금빛이 수면에 천천히 번지는 모습을 바라봤어요. #노을',
        '黄昏的湖边。静静看着金色的光在水面上慢慢铺开。 #晚霞',
        '黃昏的湖邊。靜靜看著金色的光在水面上慢慢鋪開。 #晚霞',
      ),
      memo: sample(
        '水面に映る光の色を参考にしたい。',
        'Try these colors when painting reflections on water.',
        '물에 비친 빛깔을 참고하고 싶다.',
        '想参考水面上倒映的光色。',
        '想參考水面倒映的光影色彩。',
      ),
      tags: sample(
        ['旅', '写真'],
        ['Travel', 'Photography'],
        ['여행', '사진'],
        ['旅行', '摄影'],
        ['旅行', '攝影'],
      ),
    },
    {
      title: '',
      url: 'https://www.tiktok.com/@truefav_sample/video/7000000000000000001',
      postedAt: '2026-08-07',
      text: sample(
        'ミルクをゆっくり注いで、カップの中央に小さな葉っぱを描きます。',
        'Pour the milk slowly to draw a small leaf in the middle of the cup.',
        '우유를 천천히 부어 컵 한가운데 작은 잎을 그립니다.',
        '慢慢倒入牛奶，在杯子中央画出一片小叶子。',
        '慢慢倒入牛奶，在杯子中央畫出一片小葉子。',
      ),
      tags: sample(['珈琲'], ['Coffee'], ['커피'], ['咖啡'], ['咖啡']),
      social: { network: 'tiktok', actions: ['bookmark'] },
    },
    {
      title: sample(
        '雨音とピアノ、静かな夜に',
        'Rain and piano for a quiet evening',
        '빗소리와 피아노, 고요한 밤에',
        '雨声与钢琴，送给安静的夜晚',
        '雨聲與鋼琴，送給安靜的夜晚',
      ),
      url: 'https://www.nicovideo.jp/watch/sm9999999901',
      postedAt: '2026-07-05T14:00:00.000Z',
      nicoAuthor: {
        name: sample('夜更けの鍵盤', 'Midnight Keys', '한밤의 건반', '深夜琴键', '深夜琴鍵'),
        id: '9999999901',
      },
      nicoTags: sample(
        ['作業用BGM', 'ピアノ', '雨音', '癒し'],
        ['Study music', 'Piano', 'Rain', 'Relaxing'],
        ['작업용 음악', '피아노', '빗소리', '힐링'],
        ['工作背景音乐', '钢琴', '雨声', '放松'],
        ['工作背景音樂', '鋼琴', '雨聲', '放鬆'],
      ),
      text: '',
      memo: sample(
        '後半の静かな曲が好き。',
        'My favorite is the quiet piece in the second half.',
        '후반부의 조용한 곡이 좋다.',
        '喜欢后半段那首安静的曲子。',
        '喜歡後半段那首安靜的曲子。',
      ),
      tags: sample(['音楽'], ['Music'], ['음악'], ['音乐'], ['音樂']),
      social: { network: 'niconico', actions: ['like', 'bookmark'] },
    },
    {
      title: sample(
        '雨上がりの商店街',
        'The shopping street after the rain',
        '비 갠 뒤의 상점가',
        '雨后的商店街',
        '雨後的商店街',
      ),
      url: 'https://seiga.nicovideo.jp/seiga/im9999999902',
      postedAt: '2026-09-10T09:30:00.000Z',
      nicoAuthor: {
        name: sample('街角スケッチ', 'Street Sketches', '거리 스케치', '街角速写', '街角速寫'),
        id: '9999999902',
      },
      nicoTags: sample(
        ['オリジナル', '背景', '商店街', '水彩画'],
        ['Original', 'Background art', 'Shopping street', 'Watercolor'],
        ['오리지널', '배경', '상점가', '수채화'],
        ['原创', '背景', '商店街', '水彩画'],
        ['原創', '背景', '商店街', '水彩畫'],
      ),
      text: '',
      tags: sample(
        ['風景', '配色'],
        ['Landscape', 'Color'],
        ['풍경', '배색'],
        ['风景', '配色'],
        ['風景', '配色'],
      ),
      social: { network: 'seiga', actions: ['bookmark'] },
    },
    {
      title: '',
      url: 'https://mastodon.social/@truefav_sample/123456789012345678',
      text: sample(
        '小さな活版印刷の工房で、初めて自分の名刺を刷った。紙のへこみまでうれしい。',
        'I printed my first business cards at a little letterpress studio. I keep running my thumb over the tiny dents in the paper.',
        '작은 활판 인쇄 공방에서 내 명함을 처음 찍어 봤다. 종이에 찍힌 자국까지 마음에 든다.',
        '在一家小小的活版印刷工坊，第一次印了自己的名片。连纸上的压痕都让人开心。',
        '在一間小小的活版印刷工作室，第一次印了自己的名片。連紙上的壓痕都讓人開心。',
      ),
      tags: sample(['デザイン'], ['Design'], ['디자인'], ['设计'], ['設計']),
      postedAt: '2026-11-10T07:15:00.000Z',
      social: {
        network: 'mastodon',
        actions: ['like'],
        author: {
          name: sample('紙の手帖', 'Paper Journal', '종이 수첩', '纸上手记', '紙上手記'),
          handle: 'truefav_sample@mastodon.social',
        },
      },
    },
    {
      title: '',
      url: 'https://www.threads.com/@truefav_sample/post/TrueFavDemo',
      postedAt: '2026-11-01T02:40:00.000Z',
      text: sample(
        '毎週日曜の朝にだけ開く、古本と焼き菓子のお店。',
        'A shop that sells secondhand books and fresh pastries. Open Sunday mornings only.',
        '일요일 아침에만 문을 여는 헌책과 구움과자 가게.',
        '只在周日早上开门的旧书和点心店。',
        '只在週日早上營業的二手書與烘焙點心店。',
      ),
      tags: sample(['読書'], ['Reading'], ['독서'], ['阅读'], ['閱讀']),
    },
    {
      title: sample(
        '週末の小さな朝市',
        'A small weekend farmers’ market',
        '주말 아침 장터',
        '周末小早市',
        '週末小市集',
      ),
      url: 'https://www.facebook.com/truefav.sample/posts/100000000000001',
      text: '',
      memo: sample(
        '次に朝市を訪れたときに、焼きたてのパンを探す。',
        'Look for the stall selling bread straight from the oven next time.',
        '다음에 아침 시장에 가면 갓 구운 빵을 찾아보자.',
        '下次逛早市时找找刚出炉的面包。',
        '下次逛早市時找找剛出爐的麵包。',
      ),
      tags: sample(['旅'], ['Travel'], ['여행'], ['旅行'], ['旅行']),
    },
    {
      title: sample(
        '窓際で育てる小さなハーブ園',
        'A tiny herb garden on the windowsill',
        '창가의 작은 허브 정원',
        '窗台上的小香草园',
        '窗台上的小香草園',
      ),
      url: 'https://www.reddit.com/r/truefav_sample/comments/demo123/',
      postedAt: '2026-06-05T04:15:00.000Z',
      text: sample(
        'バジルとミントを別々の鉢に植えました。',
        'I planted the basil and mint in separate pots.',
        '바질과 민트를 따로 화분에 심었어요.',
        '把罗勒和薄荷分开种在两个花盆里了。',
        '把羅勒和薄荷分開種在兩個花盆裡了。',
      ),
      textEdited: true,
      authorOverride: 'u/truefav_sample',
      tags: sample(['暮らし'], ['Home'], ['생활'], ['生活'], ['生活']),
    },
  ];
}

// 開き直したら編集前の状態に戻るよう、デモのカードは毎回作り直す。
export function demoPosts(): Favorite[] {
  return sampleCards(sampleEntries());
}

export function sampleCards(entries: Sample[]): Favorite[] {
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
