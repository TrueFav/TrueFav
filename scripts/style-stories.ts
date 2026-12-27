import type { Language } from '../src/lib/i18n';
import type { StyleId } from '../src/lib/usage-styles';

// ひと続きの場面をスマホ、PC、再びスマホの順に読む。画像や動画を開かなくても体験が伝わるようにする。
interface Story {
  title: string;
  phone: string;
  desktop: string;
  later: string;
}

interface Edition {
  title: string;
  headline: [string, string];
  intro: string;
  sync: string;
  syncLink: string;
  guide: string;
  open: string;
  select: string;
  places: [string, string, string];
  play: string;
  note: string;
  demo: string;
  learn: string;
  next: string;
  stories: Record<StyleId, Story>;
}

export const editions: Record<Language, Edition> = {
  ja: {
    title: 'TrueFavのある暮らし',
    headline: ['どこで見つけても、', 'どこからでも。'],
    intro:
      '電車で見つけた記事を、自宅のPCで。机で立てた旅の計画を、旅先のスマホで。あなたの毎日に合う使い方を、7つの例から探してみませんか。',
    sync: 'スマホとPCで同じ一覧を使うには、両方でGoogle DriveかDropboxの同じ保存先に同期します。1台なら同期は不要です。',
    syncLink: '同期の手順',
    guide: '使い方',
    open: 'Web版を開く',
    select: '7つの活用スタイル',
    places: ['外出先で · スマホ', '机に向かって · PC', 'また出先で · スマホ'],
    play: '20秒の動画を再生',
    note: '動画は日本語字幕・音声なし。デモでは架空のデータを使い、同期もAIへの送信も行いません。',
    demo: 'この使い方を試す',
    learn: '操作手順を見る',
    next: '次のスタイル',
    stories: {
      journal: {
        title: '思いついたら、今日の一行に。',
        phone:
          '朝の電車で「帰りにパンを買う」をチェック項目に。続けて「週末は自分でパンを焼いてみたい」と今日のメモに書き足します。',
        desktop:
          '昼休みにボードの「未完了」を開くと、昨日の買い忘れも一緒に見つかります。先月のメモを開けば、あの頃考えていたことも読み返せます。',
        later:
          '帰り道に買ったものをチェック。Androidならホーム画面のウィジェットに、今日のメモや未完了の項目を表示できます。',
      },
      collection: {
        title: '好きな色を、もう一度見つける。',
        phone: '夕焼けのイラストも海辺の動画も、見つけたらリンクを保存。「配色」というマイタグを付けます。',
        desktop:
          'SNSの垣根を越えて「配色」で一覧に。気に入った作品に「空の桃色と湖の青を表紙に使いたい」と書き添えます。',
        later:
          'しばらくたったらボードの「再発見」へ。1週間以上前に保存したカードが日替わりで並び、忘れていた作品にも出会えます。',
      },
      bookmarks: {
        title: '店名を忘れても、「窓際」で開ける。',
        phone: '気になる喫茶店のページを保存。「窓際なら静かに本が読めそう」とメモしておきます。',
        desktop:
          'Chromeのブックマークを取り込んで、次からは右クリックで保存。拡張版で Alt＋Shift＋F を押し、「窓際」と打って候補からお店を開きます。',
        later: '最寄り駅に着いたら同じメモで検索。お店のページで、営業時間と道順を確認できます。',
      },
      knowledge: {
        title: '前に調べたことを、次の仕事に。',
        phone:
          '移動中、画面幅に合わせて写真を並べるCSSの記事を発見。「列数はどう変わる？」と疑問を残して保存します。',
        desktop:
          '実際に試したコードと結果をMarkdownで記録。参考記事のカードを関連付け、前に書いたレイアウトのメモにも内部リンクを張ります。',
        later:
          '打ち合わせで同じ話が出たら「auto-fit」で検索。自分の実験結果から、根拠になった記事までたどれます。',
      },
      reading: {
        title: '忙しい朝に、週末の楽しみを。',
        phone:
          '電車を降りる直前に長いインタビューを見つけました。リンクを保存し、カードの詳細から「あとで見る」に加えます。',
        desktop:
          '週末にボードの「あとで見る」を開いてゆっくり読書。心に残った一節と自分の感想を同じカードに残します。',
        later:
          '待ち合わせの間に感想を読み返します。記事本文を取得済みのカードなら、電波が届かない場所でもその本文を読めます。',
      },
      travel: {
        title: '「いつか行きたい」を、週末の予定に。',
        phone: '友人に教わった京都の喫茶店と、散歩道の紹介を「京都」タグで保存。買いたいものも書き留めます。',
        desktop:
          '旅程メモにお店と散歩道のカードを関連付けます。営業時間を見比べて歩く順番を決め、持ち物はチェックリストに。',
        later:
          '京都に着いたら旅程からお店を開きます。買い物リストを確認して、お土産を買ったらその場でチェック。',
      },
      ai: {
        title: '自分の「好き」を、言葉にしてみる。',
        phone:
          '本棚の写真や小さな図書室の記事を見つけるたびに保存。次の読書会に使えそうなカードにだけ目印を付けます。',
        desktop:
          'AI連携で共有する範囲を自分で選び、内容を確認して接続。「選んだ場所に共通する魅力は？ 読書会の話題を3つ考えて」と相談します。',
        later:
          '気に入った案をメモにして会場へ。終わったら次のアイデアを追記します。通常の同期だけでAIに共有されることはありません。',
      },
    },
  },
  en: {
    title: 'Everyday TrueFav',
    headline: ['Save it here.', 'Find it anywhere.'],
    intro:
      'Read a story at home that caught your eye on the train. Take plans you made at your desk along on your trip. Explore seven ways to make TrueFav your own.',
    sync: 'To see the same library on your phone and computer, connect both to the same Google Drive or Dropbox account and let them sync. On one device, you can stay local.',
    syncLink: 'Set up sync',
    guide: 'Guide',
    open: 'Open web app',
    select: 'Seven ways to use TrueFav',
    places: ['On the go · Phone', 'At your desk · Computer', 'Out again · Phone'],
    play: 'Play 20-second video',
    note: 'Silent clips with Japanese captions. Demos use fictional data, with no sync or AI requests.',
    demo: 'Try this example',
    learn: 'Read the guide',
    next: 'Up next',
    stories: {
      journal: {
        title: 'Give each thought a place in your day.',
        phone:
          'On the train, add “Buy bread” to today’s checklist. Below it, jot down “I’d love to bake my own this weekend.”',
        desktop:
          'At lunch, open unfinished tasks on the board to catch yesterday’s forgotten errands, too. Look back a month to see what you were thinking about then.',
        later:
          'Check things off on the way home. On Android, put today’s note or open tasks on your home screen with a widget.',
      },
      collection: {
        title: 'Find those sunset colors again.',
        phone: 'Save links to a sunset illustration and a seaside video. Give them both the tag “Palette.”',
        desktop:
          'Browse that tag across social sites. Leave yourself a note about the piece you love most. “Use this pink sky and blue lake on the cover.”',
        later:
          'Open Rediscover on the board. The daily selection draws on cards you saved at least a week ago, including pieces you may have forgotten.',
      },
      bookmarks: {
        title: 'Forgot the café? Try “window seat.”',
        phone: 'Save the café’s page and add “The window seat looks quiet enough to read.”',
        desktop:
          'Import your Chrome bookmarks and save new pages with a right-click. In the extension, press Alt+Shift+F and type “window seat” to open the café from the suggestions.',
        later: 'Search for the same words at the station and open the page to check directions and hours.',
      },
      knowledge: {
        title: 'Use what you learned last time.',
        phone:
          'On the bus, save a CSS article about responsive photo grids. Add a question about how the number of columns changes.',
        desktop:
          'Record your code and results in Markdown. Attach the article as a related card and link to your earlier layout notes.',
        later:
          'When the question comes up in a meeting, search for “auto-fit” and follow the links from your experiment to the source.',
      },
      reading: {
        title: 'Turn a busy morning into weekend reading.',
        phone:
          'A long interview catches your eye just before your stop. Save the link, open the card details and add it to Read later.',
        desktop:
          'On Saturday, open your reading list on the board. Keep a favorite passage and your reaction on the same card.',
        later:
          'Reread your thoughts while waiting for a friend. If the article text was saved, you can read that copy offline too.',
      },
      travel: {
        title: 'Make “someday” a plan for Saturday.',
        phone: 'Tag a café and a walking route with “Kyoto.” Jot down things you want to buy along the way.',
        desktop:
          'Link both cards to your itinerary, check opening times, decide where to go first and make a packing checklist.',
        later: 'In Kyoto, open the café from your itinerary. Check off souvenirs as you shop.',
      },
      ai: {
        title: 'Put your taste into words.',
        phone:
          'Save articles about little libraries and interesting bookshelves. Tag just the ones you want for your book club.',
        desktop:
          'Choose and review what to share before connecting AI. Ask “What draws me to these places? Suggest three topics for our book club.”',
        later:
          'Take your favorite ideas to the meeting as a note, then add your own. Regular sync alone never enables AI sharing.',
      },
    },
  },
  ko: {
    title: 'TrueFav와 함께하는 하루',
    headline: ['어디서 발견해도', '어디서든 다시.'],
    intro:
      '출근길에 발견한 글은 집에서 PC로 읽고, 책상에서 짠 일정은 여행지에서 스마트폰으로 확인하세요. 일상에 어울리는 일곱 가지 활용법을 만나 보세요.',
    sync: '스마트폰과 PC에서 같은 목록을 보려면 양쪽에서 같은 Google Drive 또는 Dropbox 계정에 연결하고 동기화를 마쳐 주세요. 한 기기에서만 쓴다면 동기화할 필요가 없어요.',
    syncLink: '동기화 방법',
    guide: '사용법',
    open: '웹 앱 열기',
    select: '일곱 가지 활용법',
    places: ['외출 중 · 스마트폰', '책상에서 · PC', '다시 밖에서 · 스마트폰'],
    play: '20초 영상 보기',
    note: '영상은 일본어 자막이 있는 무음 영상입니다. 데모에서는 가상 데이터를 쓰며 동기화하거나 AI에 전송하지 않습니다.',
    demo: '직접 체험하기',
    learn: '사용법 보기',
    next: '다음 활용법',
    stories: {
      journal: {
        title: '떠오른 생각을 오늘의 한 줄로.',
        phone:
          '아침 지하철에서 오늘의 메모에 “퇴근길에 빵 사기”를 체크 항목으로 적고, “주말엔 직접 구워 보고 싶다”도 덧붙입니다.',
        desktop:
          '점심시간에 보드의 미완료 목록을 열면 어제 깜빡한 일도 보입니다. 지난달 메모를 펼쳐 그때 무슨 생각을 했는지도 돌아보세요.',
        later:
          '집에 가며 산 물건에 체크합니다. Android 홈 화면에는 위젯으로 오늘의 메모나 미완료 항목을 띄울 수 있어요.',
      },
      collection: {
        title: '마음에 들었던 노을빛을 다시 만나세요.',
        phone: '노을 그림과 바닷가 영상의 링크를 저장하고 둘 다 “색 조합” 태그를 붙입니다.',
        desktop:
          '여러 SNS에서 모은 작품을 태그로 한눈에 봅니다. 좋아하는 작품에 “표지에 분홍 하늘과 파란 호수의 색을 써 보기”라고 적어 둡니다.',
        later:
          '보드의 재발견을 열어 보세요. 일주일 이상 전에 저장한 카드가 날마다 바뀌어 한동안 잊고 지낸 작품을 다시 만납니다.',
      },
      bookmarks: {
        title: '카페 이름 대신 “창가”로 찾아보세요.',
        phone: '카페 페이지에 “창가에서 조용히 책 읽기 좋겠다”라고 메모하고 저장합니다.',
        desktop:
          'Chrome 북마크를 가져오고 다음부터는 마우스 오른쪽 버튼으로 저장합니다. 확장 프로그램에서 Alt+Shift+F를 누르고 “창가”를 입력해 추천 목록에서 카페를 엽니다.',
        later: '역에 도착하면 같은 단어를 검색해 영업시간과 가는 길을 확인합니다.',
      },
      knowledge: {
        title: '전에 배운 것을 다음 일에 활용하세요.',
        phone:
          '이동 중 화면 크기에 맞춰 사진을 배치하는 CSS 글을 저장합니다. 열 개수가 어떻게 바뀌는지 질문도 남깁니다.',
        desktop:
          '직접 실행한 코드와 결과를 Markdown으로 기록합니다. 참고한 글을 관련 카드로 연결하고 예전 레이아웃 메모에 내부 링크를 겁니다.',
        later:
          '회의에서 같은 이야기가 나오면 “auto-fit”으로 검색합니다. 실험 결과에서 출처가 된 글까지 따라갈 수 있습니다.',
      },
      reading: {
        title: '바쁜 아침에 주말 읽을거리를 모아요.',
        phone:
          '내리기 직전에 긴 인터뷰를 발견했습니다. 링크를 저장하고 카드 상세 화면에서 나중에 볼 목록에 추가합니다.',
        desktop:
          '주말에 보드에서 목록을 열어 천천히 읽습니다. 기억하고 싶은 구절과 내 감상을 같은 카드에 적어 둡니다.',
        later: '약속을 기다리며 감상을 다시 읽습니다. 이미 본문을 저장한 글은 오프라인에서도 읽을 수 있어요.',
      },
      travel: {
        title: '언젠가 가고 싶은 곳을 주말 일정으로.',
        phone: '추천받은 카페와 산책길에 “교토” 태그를 붙입니다. 사고 싶은 물건도 적어 둡니다.',
        desktop:
          '여행 일정 메모에 두 카드를 연결합니다. 영업시간을 비교해 경로를 정하고 준비물 체크리스트를 만듭니다.',
        later: '교토에 도착하면 일정에서 카페 페이지를 엽니다. 기념품을 사면 쇼핑 목록에 바로 체크합니다.',
      },
      ai: {
        title: '내 취향을 말로 풀어 보세요.',
        phone: '책장 사진과 작은 도서관에 관한 글을 모읍니다. 독서 모임에 쓸 카드에만 태그를 붙입니다.',
        desktop:
          'AI에 공유할 범위와 내용을 확인하고 연결합니다. “이 장소의 공통된 매력은 뭘까? 독서 모임에서 나눌 주제 세 가지를 추천해 줘.”',
        later:
          '마음에 든 제안을 메모해 모임에 가져가고 새 아이디어도 적습니다. 일반 동기화만으로는 AI에 공유되지 않습니다.',
      },
    },
  },
  'zh-CN': {
    title: 'TrueFav 与你的日常',
    headline: ['随手收藏，', '随处重温。'],
    intro:
      '地铁上看到的长文，回家用电脑慢慢读。书桌前做好的攻略，到了目的地用手机看。从七种用法中，找到适合你的那一种。',
    sync: '要在手机和电脑上使用同一个收藏库，请在两端连接同一 Google Drive 或 Dropbox 账号并完成同步。只在一台设备上使用时可以不同步。',
    syncLink: '如何同步',
    guide: '使用指南',
    open: '打开网页版',
    select: '七种用法',
    places: ['出门在外 · 手机', '坐在桌前 · 电脑', '再次出门 · 手机'],
    play: '播放 20 秒短片',
    note: '短片无声，配有日文字幕。演示使用虚构数据，不会同步或向 AI 发送内容。',
    demo: '亲手试试',
    learn: '查看操作步骤',
    next: '下一种用法',
    stories: {
      journal: {
        title: '把一闪而过的想法记在今天。',
        phone: '早上在地铁里，把“回家路上买面包”写进今天的待办清单。再加一句“周末想试着自己烤面包”。',
        desktop:
          '午休时打开看板的未完成事项，昨天忘买的东西也在里面。翻到上个月的笔记，还能想起那时在琢磨什么。',
        later: '买完一样就勾掉一样。在 Android 上，可以用主屏幕小组件查看今天的笔记或未完成事项。',
      },
      collection: {
        title: '找回曾经心动的那一抹晚霞。',
        phone: '看到晚霞插画和海边视频，随手保存链接，给它们都打上“配色”标签。',
        desktop: '用标签把不同平台的作品放在一起看。在喜欢的作品旁写下“封面想用天空的粉和湖水的蓝”。',
        later: '打开看板的重新发现。这里每天会从至少一周前保存的卡片中挑出几张，带你重温久违的作品。',
      },
      bookmarks: {
        title: '忘了店名，还记得“靠窗”。',
        phone: '保存咖啡馆的网页，写下“靠窗的位置很安静，适合读书”。',
        desktop:
          '导入 Chrome 书签，以后右键就能保存。使用扩展时按 Alt+Shift+F，输入“靠窗”，从候选项里打开咖啡馆网页。',
        later: '到了车站，用同样的词搜索，打开网页查看营业时间和路线。',
      },
      knowledge: {
        title: '把上次学到的知识用在下个项目里。',
        phone: '路上看到一篇用 CSS 自动排列照片的文章，保存时顺手记下疑问“列数是怎么变化的？”',
        desktop: '用 Markdown 写下试过的代码和结果，关联参考文章的卡片，再用内部链接连到以前的布局笔记。',
        later: '开会时聊到这个问题，搜索“auto-fit”，从自己的实验记录就能找到原文。',
      },
      reading: {
        title: '忙碌的早晨，留一点给周末。',
        phone: '快下车时看到一篇长访谈。保存链接，在卡片详情中加入稍后查看列表。',
        desktop: '周末打开看板里的列表慢慢读，把喜欢的段落和感想留在同一张卡片里。',
        later: '等朋友时重温自己的感想。如果卡片已保存文章正文，离线时也能阅读这份正文。',
      },
      travel: {
        title: '把“有空去看看”变成周末计划。',
        phone: '给朋友推荐的咖啡馆和散步路线打上“京都”标签，也记下想买的东西。',
        desktop: '把两张卡片关联到行程笔记。对照营业时间安排顺序，再列一张行李清单。',
        later: '到了京都，从行程打开咖啡馆页面。买到伴手礼，就在购物清单上打勾。',
      },
      ai: {
        title: '用自己的话说出喜欢的理由。',
        phone: '收集书架照片和介绍小图书馆的文章。只给想在读书会上讨论的卡片打上专用标签。',
        desktop: '选择并确认共享范围，连接 AI 后问“这些地方有哪些共同的魅力？请为读书会想三个话题。”',
        later: '把喜欢的建议记下来带到读书会，结束后补上新点子。仅开启普通同步不会向 AI 共享内容。',
      },
    },
  },
  'zh-TW': {
    title: 'TrueFav 與你的日常',
    headline: ['隨手收藏，', '隨處回味。'],
    intro:
      '通勤時看到的長文，回家用電腦慢慢讀。書桌前排好的行程，到了目的地用手機看。從七種用法中，找到適合你的那一種。',
    sync: '想在手機和電腦使用同一份收藏，請在兩端連結同一個 Google Drive 或 Dropbox 帳戶並完成同步。只用一台裝置時可以不同步。',
    syncLink: '如何同步',
    guide: '使用指南',
    open: '開啟網頁版',
    select: '七種活用方式',
    places: ['出門在外 · 手機', '坐在桌前 · 電腦', '再次出門 · 手機'],
    play: '播放 20 秒短片',
    note: '短片無聲，附日文字幕。示範使用虛構資料，不會同步或傳送內容給 AI。',
    demo: '動手試試',
    learn: '查看操作步驟',
    next: '下一種用法',
    stories: {
      journal: {
        title: '把一閃而過的想法留在今天。',
        phone: '早上搭捷運時，把「回家路上買麵包」寫進今天的待辦清單。再補一句「週末想試著自己烤麵包」。',
        desktop:
          '午休時打開看板的未完成項目，昨天忘了買的東西也在裡頭。翻開上個月的筆記，還能想起當時在想什麼。',
        later: '買完一樣就勾掉一樣。Android 可以用主畫面小工具查看今天的筆記或未完成項目。',
      },
      collection: {
        title: '找回曾經讓你心動的那抹晚霞。',
        phone: '看到晚霞插畫和海邊影片，隨手儲存連結，都加上「配色」標籤。',
        desktop: '用標籤把不同平台的作品放在一起看。在喜歡的作品旁寫下「封面想用天空的粉紅與湖水的藍」。',
        later: '開啟看板的重新發現。這裡每天會從至少一週前儲存的卡片中挑出幾張，讓你重溫好久不見的作品。',
      },
      bookmarks: {
        title: '忘了店名，還記得「窗邊」。',
        phone: '儲存咖啡店的網頁，寫下「窗邊的座位很安靜，適合看書」。',
        desktop:
          '匯入 Chrome 書籤，之後按右鍵就能儲存。使用擴充功能時按 Alt+Shift+F，輸入「窗邊」，從建議清單開啟咖啡店網頁。',
        later: '到了車站，搜尋同樣的字詞，打開網頁查看營業時間和路線。',
      },
      knowledge: {
        title: '把上次學到的知識用在下個專案。',
        phone: '路上看到一篇用 CSS 自動排列照片的文章，儲存時順手寫下疑問「每排的照片數怎麼決定？」',
        desktop:
          '用 Markdown 寫下試過的程式碼和結果，關聯參考文章的卡片，再用內部連結串起之前的版面配置筆記。',
        later: '開會時聊到這個問題，搜尋「auto-fit」，從自己的實驗紀錄就能找到原文。',
      },
      reading: {
        title: '忙碌的早晨，留一點給週末。',
        phone: '快下車時看到一篇長訪談。儲存連結，在卡片詳細資料中加入稍後查看清單。',
        desktop: '週末從看板開啟清單慢慢讀，把喜歡的段落和心得留在同一張卡片。',
        later: '等朋友時重溫自己的心得。如果卡片已儲存文章內文，離線時也能閱讀這份內文。',
      },
      travel: {
        title: '把「改天去看看」變成週末計畫。',
        phone: '給朋友推薦的咖啡店和散步路線加上「京都」標籤，也記下想買的東西。',
        desktop: '將兩張卡片關聯到行程筆記。對照營業時間安排順序，再列一張行李清單。',
        later: '到了京都，從行程開啟咖啡店網頁。買到伴手禮，就在購物清單打勾。',
      },
      ai: {
        title: '試著說出自己喜歡的理由。',
        phone: '蒐集書架照片和介紹小圖書館的文章。只替想在讀書會討論的卡片加上專用標籤。',
        desktop: '選擇並確認分享範圍，連結 AI 後問「這些地方有什麼共同魅力？請為讀書會想三個話題。」',
        later: '把喜歡的建議記下來帶到讀書會，結束後補上新點子。只開啟一般同步不會將內容分享給 AI。',
      },
    },
  },
};
