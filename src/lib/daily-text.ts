import { translator } from './i18n';
const t = translator({
  Today: ['오늘', '今天', '今天'],
  Board: ['보드', '看板', '看板'],
  'Nothing yet': ['아직 없음', '暂无', '暫無'],
  'Saved today': ['오늘 저장', '今天保存', '今天儲存'],
  'Saved in 7 days': ['최근 7일간 저장', '近 7 天保存', '近 7 天儲存'],
  'Daily note': ['오늘의 메모', '今日笔记', '今日筆記'],
  'For later': ['나중에 보기', '稍后查看', '稍後查看'],
  Continue: ['이어 보기', '继续查看', '繼續查看'],
  'Open tasks': ['미완료', '待办', '待辦'],
  Reminders: ['다시 보기', '提醒', '提醒'],
  Rediscover: ['다시 발견', '重新发现', '重新探索'],
  Calendar: ['저장 달력', '保存日历', '儲存日曆'],
  Cards: ['카드', '卡片', '卡片'],
  Tags: ['태그', '标签', '標籤'],
  'Weekly recap': ['주간 요약', '每周回顾', '每週回顧'],
  Recap: ['저장 요약', '保存回顾', '儲存回顧'],
  'Saved around this time': ['이맘때 저장한 카드 보기', '查看这段时间保存的卡片', '查看這段時間儲存的卡片'],
  'Show another 3 cards': ['다른 카드 3개 보기', '再看 3 张', '再看 3 張'],
  'Last {0} days': ['최근 {0}일', '最近 {0} 天', '最近 {0} 天'],
  'Previous {0} days': ['이전 {0}일', '此前 {0} 天', '此前 {0} 天'],
  'Change from previous period': ['이전 기간 대비', '与上期相比', '與上期相比'],
  'Save entry': ['기록하기', '记下来', '記下來'],
  'A thought or something to do': [
    '생각이나 할 일을 적어 보세요',
    '记下想法或待办事项',
    '記下想法或待辦事項',
  ],
  'Insert a task': ['할 일 삽입', '插入待办事项', '插入待辦事項'],
  'Entries go into one note per day. Choose “Include daily notes” to see them in your library and search. Your usual sync and AI sharing settings apply.':
    [
      '같은 날의 메모에 추가합니다. 목록과 검색에서 보려면 ‘오늘의 메모 포함’을 선택하세요. 일반 메모와 같은 동기화 및 AI 공유 설정이 적용됩니다.',
      '同一天的内容会追加到同一篇笔记。选择“包含每日笔记”即可在列表和搜索中查看。沿用普通笔记的同步和 AI 共享设置。',
      '同一天的內容會附加到同一篇筆記。選擇「包含每日筆記」即可在清單和搜尋中查看。沿用一般筆記的同步與 AI 分享設定。',
    ],
  'Past daily notes': ['지난 메모', '往日笔记', '過去的筆記'],
  Done: ['완료', '完成', '完成'],
  Remove: ['해제', '移除', '移除'],
  'Show more': ['더 보기', '显示更多', '顯示更多'],
  'No items to show.': ['표시할 항목이 없습니다.', '暂无内容。', '暫無內容。'],
  'Add cards from their details. Done removes them from this list and keeps the cards.': [
    '카드 상세 화면에서 추가하세요. 완료해도 원래 카드는 남습니다.',
    '可从卡片详情添加。完成后原卡片仍会保留。',
    '可從卡片詳細資料加入。完成後仍會保留原卡片。',
  ],
  'Your Continue selection syncs. Your place in notes and saved articles stays on this device.': [
    '이어 보기 표시는 동기화됩니다. 메모와 저장한 글에서 읽던 위치는 이 기기에만 남습니다.',
    '“继续查看”的标记会同步。笔记和已保存文章的阅读位置只保留在此设备上。',
    '「繼續查看」的標記會同步。筆記和已儲存文章的閱讀位置只保留在此裝置上。',
  ],
  'Recently opened on this device': [
    '이 기기에서 최근에 연 카드',
    '此设备上最近打开的卡片',
    '此裝置上最近開啟的卡片',
  ],
  'Checking an item completes it in the original note.': [
    '선택하면 원래 메모에서도 완료로 표시됩니다.',
    '勾选后原笔记也会标为完成。',
    '勾選後原筆記也會標為完成。',
  ],
  'Cards appear in Reminders on the board from the selected date.': [
    '지정한 날부터 보드의 다시 보기에 표시됩니다.',
    '从指定日期起，卡片会出现在看板的“提醒”中。',
    '從指定日期起，卡片會出現在看板的「提醒」中。',
  ],
  'Show again on': ['다시 볼 날짜', '再次显示日期', '再次顯示日期'],
  Tomorrow: ['내일', '明天', '明天'],
  'In a week': ['일주일 후', '一周后', '一週後'],
  Upcoming: ['예정', '即将到来', '即將到來'],
  'Due now': ['오늘까지', '已到期', '已到期'],
  'Revisit a daily selection of cards saved at least a week ago.': [
    '일주일 이상 전에 저장한 카드를 매일 돌아보세요.',
    '每天重温一周前或更早保存的卡片。',
    '每天重溫一週前或更早儲存的卡片。',
  ],
  'Previous month': ['이전 달', '上个月', '上個月'],
  'Next month': ['다음 달', '下个月', '下個月'],
  'Cards saved': ['저장한 카드', '保存的卡片', '儲存的卡片'],
  'Copy prompt': ['질문 복사', '复制提问', '複製提問'],
  Copied: ['복사했습니다', '已复制', '已複製'],
  'Based on these saved card counts and tags, suggest how my interests may be changing and what to explore next.':
    [
      '최근 저장한 카드 수와 태그를 보고 관심사의 변화와 다음에 살펴볼 주제를 제안해 주세요.',
      '请根据最近保存的卡片数量和标签，分析我的兴趣变化并推荐下一步探索的主题。',
      '請根據最近儲存的卡片數量與標籤，分析我的興趣變化並推薦下一步探索的主題。',
    ],
  'Draft a question for AI': ['AI 질문 초안', 'AI 提问草稿', 'AI 提問草稿'],
  'Includes tag names. Review before pasting it yourself. Nothing is sent automatically.': [
    '태그 이름이 포함됩니다. 확인 후 직접 붙여 넣으세요. 자동 전송하지 않습니다.',
    '含标签名称。请检查后自行粘贴，不会自动发送。',
    '含標籤名稱。請檢查後自行貼上，不會自動傳送。',
  ],
  'Unable to update. Please reopen this view.': [
    '업데이트할 수 없습니다. 다시 열어 주세요.',
    '无法更新，请重新打开。',
    '無法更新，請重新開啟。',
  ],
  Saved: ['저장했습니다', '已保存', '已儲存'],
  'Discard the unsaved entry?': [
    '저장하지 않은 내용을 버릴까요?',
    '放弃未保存的内容吗？',
    '要捨棄未儲存的內容嗎？',
  ],
  'For later, continue and reminders': [
    '나중에 보기 · 이어 보기 · 다시 보기',
    '稍后查看、继续查看和提醒',
    '稍後查看、繼續查看和提醒',
  ],
  'Save this page for later': ['이 페이지 나중에 보기', '保存此页以便稍后查看', '儲存此頁以便稍後查看'],
  'Set date': ['날짜 설정', '设置日期', '設定日期'],
});
const phrases = {
  today: () => t('今日', 'Today'),
  board: () => t('ボード', 'Board'),
  none: () => t('該当なし', 'Nothing yet'),
  savedToday: () => t('今日の保存分', 'Saved today'),
  savedWeek: () => t('直近7日間の保存分', 'Saved in 7 days'),
  journal: () => t('今日のメモ', 'Daily note'),
  later: () => t('あとで見る', 'For later'),
  resume: () => t('続きから', 'Continue'),
  tasks: () => t('未完了', 'Open tasks'),
  reminders: () => t('再表示', 'Reminders'),
  discover: () => t('再発見', 'Rediscover'),
  calendar: () => t('カレンダー', 'Calendar'),
  cards: () => t('カード', 'Cards'),
  tags: () => t('タグ', 'Tags'),
  week: () => t('今週のまとめ', 'Weekly recap'),
  recap: () => t('振り返り', 'Recap'),
  nearby: () => t('この頃の保存を見る', 'Saved around this time'),
  another: () => t('別の3枚を見る', 'Show another 3 cards'),
  change: () => t('前の期間との差', 'Change from previous period'),
  add: () => t('書き留める', 'Save entry'),
  entry: () => t('ひと言でも、やることでも。', 'A thought or something to do'),
  addTask: () => t('チェック項目を挿入', 'Insert a task'),
  noteHelp: () =>
    t(
      '同じ日のメモに追記します。一覧や検索で見るには「今日のメモを含める」を選びます。同期とAI共有は通常のメモと同じ設定です。',
      'Entries go into one note per day. Choose “Include daily notes” to see them in your library and search. Your usual sync and AI sharing settings apply.',
    ),
  previous: () => t('これまでのメモ', 'Past daily notes'),
  done: () => t('完了', 'Done'),
  dismiss: () => t('解除', 'Remove'),
  more: () => t('さらに表示', 'Show more'),
  empty: () => t('ここに表示する項目はありません。', 'No items to show.'),
  laterHelp: () =>
    t(
      'カードの詳細から追加できます。「完了」にしても元のカードは残ります。',
      'Add cards from their details. Done removes them from this list and keeps the cards.',
    ),
  resumeHelp: () =>
    t(
      '「続きから」の指定は同期されます。メモや保存した記事の読書位置は、この端末でのみ記憶します。',
      'Your Continue selection syncs. Your place in notes and saved articles stays on this device.',
    ),
  history: () => t('この端末で最近開いたカード', 'Recently opened on this device'),
  taskHelp: () =>
    t(
      'チェックを入れると、元のメモでも完了になります。',
      'Checking an item completes it in the original note.',
    ),
  remindHelp: () =>
    t(
      '指定した日からボードの「再表示」に表示します。',
      'Cards appear in Reminders on the board from the selected date.',
    ),
  date: () => t('再表示する日', 'Show again on'),
  tomorrow: () => t('明日', 'Tomorrow'),
  nextWeek: () => t('1週間後', 'In a week'),
  upcoming: () => t('これから', 'Upcoming'),
  due: () => t('今日まで', 'Due now'),
  discoverHelp: () =>
    t(
      '1週間以上前に保存したカードを日替わりで振り返れます。',
      'Revisit a daily selection of cards saved at least a week ago.',
    ),
  back: () => t('前の月', 'Previous month'),
  forward: () => t('次の月', 'Next month'),
  count: () => t('保存したカード', 'Cards saved'),
  copy: () => t('相談文をコピー', 'Copy prompt'),
  copied: () => t('コピーしました', 'Copied'),
  prompt: () =>
    t(
      '最近保存したカードの件数とタグから、関心の変化と次に調べるテーマを提案してください。',
      'Based on these saved card counts and tags, suggest how my interests may be changing and what to explore next.',
    ),
  ask: () => t('AIに相談するための下書き', 'Draft a question for AI'),
  manual: () =>
    t(
      'タグ名を含みます。内容を確認してから、自分で貼り付けてください。自動送信はしません。',
      'Includes tag names. Review before pasting it yourself. Nothing is sent automatically.',
    ),
  error: () => t('更新できません。もう一度開いてください。', 'Unable to update. Please reopen this view.'),
  saved: () => t('保存しました', 'Saved'),
  discard: () => t('書き留めていない内容を破棄しますか？', 'Discard the unsaved entry?'),
  actions: () => t('あとで見る・続きから・再表示', 'For later, continue and reminders'),
  savePageForLater: () => t('このページをあとで見る', 'Save this page for later'),
  set: () => t('日付を設定', 'Set date'),
};
export function dailyText(key: keyof typeof phrases) {
  return phrases[key]();
}
export function periodLabel(days: number, previous = false) {
  return previous ? t('その前の{0}日間', 'Previous {0} days', days) : t('直近{0}日間', 'Last {0} days', days);
}
