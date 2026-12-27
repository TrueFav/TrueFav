import { localDay, shiftDay } from '../lib/daily';
import { dailyText } from '../lib/daily-text';
import { noteUrl } from '../lib/note-url';
import type { Favorite } from '../lib/types';
import type { StyleId } from '../lib/usage-styles';
import { demoArticles, demoPosts, sample as t, sampleCards } from './demo';

// 操作には本物のカード表示・検索・詳細を使う。例文や検索語は外部から取り込まない。
export interface StyleSample {
  cards: Favorite[];
  prompt: string;
  label: string;
  exercise:
    | { kind: 'open'; id: string }
    | { kind: 'tag'; tag: string }
    | { kind: 'search'; term: string }
    | { kind: 'later' }
    | { kind: 'example'; answer: string };
}

// デモのメモも一覧とカード詳細で同じ内部リンクを使えるよう、通常のメモと同じURL形式にする。
function notes(...pairs: [string, string][]) {
  return sampleCards(
    pairs.map(([title, memo], i) => ({
      url: noteUrl('00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0')),
      text: '',
      title,
      memo,
      tags: [],
    })),
  );
}

function planner(): StyleSample {
  const today = localDay();
  const cards = notes(
    [
      dailyText('journal'),
      t(
        '週末は自分でパンを焼いてみたい。\n\n- [ ] 帰りにパンを買う\n- [ ] パンのレシピを探す',
        'I’d love to bake my own bread this weekend.\n\n- [ ] Buy bread on the way home\n- [ ] Find a bread recipe',
        '주말엔 직접 빵을 구워 보고 싶다.\n\n- [ ] 퇴근길에 빵 사기\n- [ ] 빵 레시피 찾기',
        '周末想试着自己烤面包。\n\n- [ ] 回家路上买面包\n- [ ] 找一份面包食谱',
        '週末想試著自己烤麵包。\n\n- [ ] 回家路上買麵包\n- [ ] 找一份麵包食譜',
      ),
    ],
    [
      shiftDay(today, -1),
      t(
        '寝る前の15分を読書の時間にしてみよう。',
        'Try reading for fifteen minutes before bed.',
        '자기 전 15분 동안 책을 읽어 보자.',
        '睡前试着读十五分钟书。',
        '睡前試著讀十五分鐘的書。',
      ),
    ],
  );
  cards.forEach((card, i) => {
    const journal = shiftDay(today, -i);
    card.daily = { journal };
    card.savedAt = card.updatedAt = new Date(journal + 'T00:00:00').toISOString();
  });
  return {
    cards,
    prompt: t(
      'PCでも確認した今日の予定を、帰り道にスマホで開く場面です。パンを買ったらチェックしてみましょう。',
      'On your way home, open the plan you reviewed on your computer and check off the bread you bought.',
      'PC에서 확인한 일정을 퇴근길에 스마트폰으로 엽니다. 빵을 샀다면 체크해 보세요.',
      '回家路上，用手机打开在电脑上看过的计划，买完面包就勾选。',
      '回家路上，用手機開啟在電腦上看過的計畫，買完麵包就打勾。',
    ),
    label: dailyText('journal'),
    exercise: { kind: 'open', id: cards[0].id },
  };
}

function collection(): StyleSample {
  const tag = t('配色', 'Palette', '배색', '配色', '配色');
  const cards = sampleCards([
    {
      name: 'Nami',
      handle: 'nami_sample',
      art: 'sea',
      tags: [tag],
      text: t(
        '波打ち際の青。',
        'Blue at the water’s edge.',
        '파도가 닿는 곳의 파란빛.',
        '海浪边的蓝。',
        '海浪邊的藍。',
      ),
    },
    {
      name: 'Rin',
      handle: 'rin_sample',
      art: 'type',
      tags: ['Aa'],
      text: t(
        '余白のあるポスター。',
        'A poster with room to breathe.',
        '여백을 살린 포스터.',
        '留白的海报。',
        '留白的海報。',
      ),
    },
    {
      name: 'Yui',
      handle: 'yui_sample',
      art: 'room',
      tags: [tag],
      text: t(
        '朝の光と木の色。',
        'Morning light on wood.',
        '아침 햇살과 나무 색.',
        '晨光和木色。',
        '晨光和木色。',
      ),
    },
  ]);
  return {
    cards,
    prompt: t(
      'スマホで集めた投稿をPCで見返す場面です。マイタグ「配色」で絞り込み、海と部屋の色を見比べましょう。',
      'Revisit posts you collected on your phone. Filter by Palette to compare the sea and the room on your computer.',
      '휴대폰으로 모은 게시물을 PC에서 살펴보세요. ‘배색’ 태그로 바다와 방의 색을 비교해 보세요.',
      '在电脑上回顾手机收藏的帖子。筛选“配色”标签，比较海边与房间的色彩。',
      '在電腦上回顧手機收藏的貼文。篩選「配色」標籤，比較海邊與房間的色彩。',
    ),
    label: '#' + tag,
    exercise: { kind: 'tag', tag },
  };
}

function bookmarks(): StyleSample {
  const term = t('窓際', 'window seat', '창가', '靠窗', '窗邊');
  const cards = sampleCards([
    {
      url: 'https://calendar.example/market',
      title: t('週末の朝市', 'Weekend market', '주말 아침 장터', '周末早市', '週末早市'),
      text: '',
      tags: [],
    },
    {
      url: 'https://cafe.example/menu',
      title: t('喫茶こもれび', 'Sunbeam Café', '햇살 카페', '树影咖啡馆', '樹影咖啡店'),
      text: '',
      tags: [],
      memo: t(
        '窓際なら静かに本が読めそう。',
        'The window seat looks quiet enough to read.',
        '창가에서 조용히 책 읽기 좋겠다.',
        '靠窗的位置很安静，适合读书。',
        '窗邊的座位很安靜，適合看書。',
      ),
    },
  ]);
  return {
    cards,
    prompt: t(
      'スマホで保存した店の名前を忘れても、メモの「窓際」で探せます。ここでは一覧で試せます。PCのChrome拡張では Alt＋Shift＋F でも検索できます。',
      'Forgot the café you saved on your phone? Try “window seat” from your note in this list. On a computer, the Chrome extension also lets you search with Alt+Shift+F.',
      '휴대폰에 저장한 카페 이름이 기억나지 않나요? 목록에서 메모에 적은 ‘창가’를 검색해 보세요. PC의 Chrome 확장 프로그램에서는 Alt+Shift+F로도 검색할 수 있어요.',
      '忘了手机上保存的店名？在列表中试着搜索备注里的“靠窗”。电脑上的 Chrome 扩展还可以按 Alt+Shift+F 搜索。',
      '忘了手機上儲存的店名？在清單中搜尋備註裡的「窗邊」。電腦上的 Chrome 擴充功能也可按 Alt+Shift+F 搜尋。',
    ),
    label: t('「窓際」で検索', 'Search for “window seat”', '‘창가’ 검색', '搜索“靠窗”', '搜尋「窗邊」'),
    exercise: { kind: 'search', term },
  };
}

function knowledge(): StyleSample {
  const label = t('写真の並べ方', 'Photo grid', '사진 배치', '照片排版', '照片排版');
  const title = t('段組みの実験', 'Column experiments', '단 구성 실험', '分栏实验', '分欄實驗');
  const cards = notes(
    [
      label,
      t(
        'スマホでは1列、広い画面では数列に。',
        'One column on a phone, several on a wide screen.',
        '휴대폰에서는 한 열, 넓은 화면에서는 여러 열.',
        '手机上一列，宽屏上多列。',
        '手機上一欄，寬螢幕上多欄。',
      ) +
        '\n\n[[' +
        title +
        ']]',
    ],
    [
      title,
      '`grid-template-columns: repeat(auto-fit, minmax(180px, 1fr))`\n\n' +
        t(
          '窓の幅を変えながら確認する。',
          'Resize the window to check the layout.',
          '창 너비를 바꿔 가며 확인하기.',
          '调整窗口宽度查看效果。',
          '調整視窗寬度查看效果。',
        ),
    ],
  );
  return {
    cards,
    prompt: t(
      '移動中にスマホに書いた疑問と、PCで試した結果をつなぎました。メモの「段組みの実験」を押してコードを確認しましょう。',
      'A question from your phone links to an experiment on your computer. Open “Column experiments” inside the note to see the code.',
      '이동 중 휴대폰에 쓴 질문과 PC로 실험한 결과를 연결했어요. 메모의 ‘단 구성 실험’을 눌러 코드를 확인해 보세요.',
      '把路上用手机记的问题与电脑上的实验结果关联起来。点击笔记中的“分栏实验”查看代码。',
      '把路上用手機記的問題與電腦上的實驗結果連起來。點選筆記中的「分欄實驗」查看程式碼。',
    ),
    label,
    exercise: { kind: 'open', id: cards[0].id },
  };
}

function reading(): StyleSample {
  // 通常のデモと同じ本文を使い、サンプルも「あとで見る」の集計から取り出す。
  const cards = demoPosts().filter((card) => demoArticles.get(card.url));
  cards[0].daily = { later: true };
  return {
    cards,
    prompt: t(
      '通勤中にスマホで「あとで見る」に入れた記事が1件。帰宅後にPCで開くように、記事の続きを読んでみましょう。',
      'One article went into Read later on your phone during the commute. Open it as you would on your computer at home.',
      '출근길에 휴대폰에서 나중에 읽으려고 저장한 글이 하나 있어요. 집에서 PC로 보듯 열어 보세요.',
      '通勤时在手机上把一篇文章加入了稍后阅读。试着像回家后用电脑一样打开它。',
      '通勤時用手機把一篇文章加入了稍後閱讀。試著像回家後用電腦一樣打開它。',
    ),
    label: dailyText('later'),
    exercise: { kind: 'later' },
  };
}

function travel(): StyleSample {
  const title = t('京都の朝市', 'Kyoto morning market', '교토 아침 시장', '京都早市', '京都早市');
  const list = t('お土産リスト', 'Gift list', '기념품 목록', '伴手礼清单', '伴手禮清單');
  const cards = notes(
    [
      title,
      t(
        '9時に駅前で集合。川沿いを歩いて朝市へ。',
        'Meet at the station at nine. Follow the river to the market.',
        '9시에 역 앞에서 만나 강을 따라 시장으로.',
        '九点在车站前集合，沿河走到早市。',
        '九點在車站前集合，沿河走到早市。',
      ) +
        '\n\n[[' +
        list +
        ']]',
    ],
    [
      list,
      t(
        '- [ ] ほうじ茶\n- [ ] 手ぬぐい',
        '- [ ] Roasted green tea\n- [ ] Cotton towel',
        '- [ ] 호지차\n- [ ] 면 손수건',
        '- [ ] 焙茶\n- [ ] 棉手巾',
        '- [ ] 焙茶\n- [ ] 棉手巾',
      ),
    ],
  );
  return {
    cards,
    prompt: t(
      'PCで立てた旅の計画を現地のスマホで確認。旅程の「お土産リスト」を開き、買ったものにチェックを入れましょう。',
      'Check a trip you planned on your computer from your phone at the market. Open “Gift list” in the itinerary and tick off a purchase.',
      'PC에서 짠 일정을 현장에서 휴대폰으로 확인해 보세요. 일정에서 ‘기념품 목록’을 열고 산 물건에 체크해 보세요.',
      '用手机查看在电脑上安排的行程。打开行程中的“伴手礼清单”，勾选已买的东西。',
      '用手機查看在電腦上安排的行程。開啟行程中的「伴手禮清單」，勾選已買的東西。',
    ),
    label: title,
    exercise: { kind: 'open', id: cards[0].id },
  };
}

function ai(): StyleSample {
  const tag = 'AI';
  const cards = notes(
    [
      t('図書室', 'Reading room', '도서실', '阅览室', '閱覽室'),
      t(
        '窓際の長椅子で本を開くと落ち着く。',
        'I love reading on the bench by the window.',
        '창가 긴 의자에서 책을 읽으면 마음이 편해진다.',
        '在窗边长椅上看书很放松。',
        '在窗邊長椅上看書很放鬆。',
      ),
    ],
    [
      t('本棚', 'Bookshelf', '책장', '书架', '書架'),
      t(
        '友人と好きな本を交換したい。',
        'I want to swap favorite books with friends.',
        '친구와 좋아하는 책을 바꿔 읽고 싶다.',
        '想和朋友交换喜欢的书。',
        '想和朋友交換喜歡的書。',
      ),
    ],
  );
  cards.forEach((card) => (card.tags = [tag]));
  return {
    cards,
    prompt: t(
      'スマホで残した2つのメモから、PCで「次の読書会は何をしよう？」と相談する例です。回答は作例で、AIには接続も送信もしません。',
      'Ask on your computer, “What could our book club do next?” See a sample reply based on two phone notes. This demo never connects to AI or sends data.',
      '휴대폰에 적은 두 메모를 바탕으로 PC에서 “다음 독서 모임에는 뭘 할까요?”라고 묻는 예시예요. 준비된 답변으로, AI에 연결하거나 데이터를 보내지 않아요.',
      '根据手机上的两条笔记，在电脑上问“下次读书会做什么好？”回答是预设示例，不会连接 AI 或发送数据。',
      '根據手機上的兩則筆記，在電腦上問「下次讀書會做什麼好？」回答是預設範例，不會連線至 AI 或傳送資料。',
    ),
    label: t('回答例を見る', 'See sample reply', '답변 예시 보기', '查看示例回答', '查看回答範例'),
    exercise: {
      kind: 'example',
      answer: t(
        '「図書室」の窓際で、好きな本を一冊ずつ交換する会はいかがでしょう。「本棚」のメモにあるように、お互いのお気に入りを読めます。',
        'Meet by the window from “Reading room”. Each friend can bring a favorite book to swap, just as you suggested in “Bookshelf”.',
        '‘도서실’ 메모의 창가에 모여 ‘책장’ 메모처럼 좋아하는 책을 한 권씩 바꿔 읽어 보는 건 어떨까요?',
        '可以像“阅览室”里写的那样，坐在窗边。再按“书架”里的想法，每个人带一本喜欢的书来交换。',
        '可以像「閱覽室」裡寫的那樣，坐在窗邊。再按照「書架」裡的想法，每個人帶一本喜歡的書來交換。',
      ),
    },
  };
}

export function styleSample(id: StyleId): StyleSample {
  return { journal: planner, collection, bookmarks, knowledge, reading, travel, ai }[id]();
}
