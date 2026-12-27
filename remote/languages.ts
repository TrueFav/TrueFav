// 対応言語だけを選ぶ。リクエストの値をそのままHTMLやヘッダーに入れない。
export const names = {
  ja: '日本語',
  en: 'English',
  ko: '한국어',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
} as const;
export type Language = keyof typeof names;
export const languages = Object.keys(names) as Language[];

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(names, value);
}

function locale(value: string) {
  const tag = value.toLowerCase().replaceAll('_', '-');
  if (!/^[a-z]{2}(-[a-z0-9]{1,8})*$/.test(tag)) return;
  const [language, ...parts] = tag.split('-');
  if (language === 'zh') {
    if (parts.includes('hans')) return 'zh-CN';
    return parts.some((part) => ['hant', 'tw', 'hk', 'mo'].includes(part)) ? 'zh-TW' : 'zh-CN';
  }
  if (isLanguage(language)) return language;
}

export function requestLanguage(request: Request): Language {
  const params = new URL(request.url).searchParams;
  // TrueFavの表示言語、AIアプリのUI言語、ブラウザの希望順に調べる。
  for (const tag of [params.get('lang') ?? '', ...(params.get('ui_locales') ?? '').split(/\s+/)]) {
    const match = locale(tag);
    if (match) return match;
  }
  const header = request.headers.get('Accept-Language')?.trim();
  if (!header || header === '*') return 'ja';
  let best: Language = 'en',
    weight = 0;
  for (const item of header.split(',')) {
    const entry = /^([\w-]+)(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(item.trim());
    if (!entry) continue;
    const match = locale(entry[1]),
      q = Number(entry[2] ?? 1);
    if (match && q > weight) {
      best = match;
      weight = q;
    }
  }
  return best;
}

// 許可画面の見出し・入力欄・ボタンはアプリ内の接続案内と揃える。
const ja = {
  language: '言語',
  title: 'AIとの共有',
  home: 'TrueFavの「AI連携」（旧版では「データ管理」）でクラウド共有を設定し、AIの接続先にこのサイトの /mcp を指定してください。',
  finish: 'TrueFavに戻って接続を完了',
  pair: '{service}に接続しました。次のコードをコピーし、元のTrueFavのタブに戻って「クラウド接続用のワンタイムコード」欄に貼り付けてください。',
  pairAndroid:
    '{service}に接続しました。コードをコピーしてTrueFavアプリに戻り、「クラウド接続用のワンタイムコード」欄に貼り付けてください。',
  copy: 'コードをコピー',
  copied: 'コードをコピーしました。TrueFavに戻って貼り付けてください。',
  manual: 'コードを長押しするか、全体を選択してコピーしてください。',
  return: 'TrueFavに戻る',
  recents: '戻れない場合は、最近使ったアプリの一覧からTrueFavを開いてください。',
  warning: '有効期限は10分です。AIや第三者には渡さないでください。',
  start:
    '共有範囲を確認して「共有を開始」を押すと、選んだ項目をクラウドの専用フォルダーに保存します。AIアプリの接続には別の「AI接続コード」を使います。',
  cloudError: 'クラウドに接続できませんでした',
  cancelled: 'クラウドへの接続をキャンセルしました',
  restart: 'この操作では新しい接続を作成していません。必要なときにTrueFavからやり直せます。',
  slowDown: '接続の試行回数が上限に達しました。少し待ってからやり直してください。',
  cloudRetry: 'サーバーの設定と認証の有効期限を確認し、TrueFavから接続し直してください。',
  consent: 'AIに共有を許可しますか？',
  client: '接続先のアプリ名（アプリ側の申告）',
  redirect: '認証の戻り先',
  loopback: 'このPC上のアプリに接続します。自分で認証を始めた場合だけ進んでください。',
  scope:
    '共有したカードをAIが検索・閲覧できます。TrueFavで許可したメモやファイル情報も対象です。長いメモや記事本文の共有を選んだ場合は、AIが個別のカードからその内容も取得できます。',
  invite: 'TrueFavで発行したAI接続コード',
  instructions:
    'TrueFavの「AI連携」（旧版では「データ管理」）で「AI接続コードを発行」を押し、10分以内にここに貼り付けてください。チャットには貼らないでください。',
  write: '書き込みの依頼も許可する',
  review:
    'TrueFavで許可した操作だけが対象です。メモ・URL・タグの追加、追記、Markdownのチェック変更は、確認なしで保存されます。本文の置き換えも、AIが読んだ版と一致すると確認できた場合に自動で反映します。送信したAIは、サーバーに記録された処理結果や保留理由を確認できます（共有ごとに最新100件、最長7日間）。接続はいつでも解除できます。',
  approve: '接続を許可',
  deny: 'キャンセル',
  authError: '接続できませんでした',
  authRetry: '接続先と有効期限を確認し、TrueFavで新しいコードを発行してから、もう一度お試しください。',
};

export const messages: Record<Language, typeof ja> = {
  ja,
  en: {
    language: 'Language',
    title: 'Share with AI',
    home: 'Set up cloud sharing in TrueFav under AI integration (Data management in earlier versions). In your AI app, enter this site’s address followed by /mcp.',
    finish: 'Return to TrueFav to finish connecting',
    pair: 'Connected to {service}. Copy this code, return to the original TrueFav tab and paste it into “One-time cloud pairing code”.',
    pairAndroid:
      'Connected to {service}. Copy this code, return to the TrueFav app and paste it into “One-time cloud pairing code”.',
    copy: 'Copy code',
    copied: 'Code copied. Return to TrueFav and paste it.',
    manual: 'Press and hold the code or select the entire code to copy it.',
    return: 'Return to TrueFav',
    recents: 'If the button doesn’t work, open TrueFav from your recent apps.',
    warning: 'This code expires in 10 minutes. Never share it with AI or anyone else.',
    start:
      'Review what you want to share. When you select “Start sharing”, TrueFav saves those items in a dedicated cloud folder. Use a separate AI connection code to connect your AI app.',
    cloudError: 'Could not connect to cloud storage',
    cancelled: 'Cloud connection cancelled',
    restart: 'No new connection was created. You can start again from TrueFav at any time.',
    slowDown: 'Too many connection attempts. Wait a moment and try again.',
    cloudRetry:
      'Check the server settings and whether your authorization has expired. Then reconnect from TrueFav.',
    consent: 'Allow AI access to your shared cards?',
    client: 'App name supplied by the requesting app',
    redirect: 'Return address after authorization',
    loopback:
      'You are connecting to an app on this computer. Continue only if you started this connection yourself.',
    scope:
      'AI can search and read your shared cards, including notes and file information you allow in TrueFav. If you share long notes or article text, AI can also retrieve that content from individual cards.',
    invite: 'AI connection code from TrueFav',
    instructions:
      'In TrueFav, open AI integration (Data management in earlier versions), select “Get an AI connection code” and paste it here within 10 minutes. Never paste it into chat.',
    write: 'Also allow requests to make changes',
    review:
      'Only actions you allow in TrueFav can be applied. Adding notes, URLs and tags, appending text and toggling Markdown checkboxes can take effect without further review. Text replacements are automatic only when the note still matches the version the AI read. The AI that sent a change can check its status and any reason for review. The server makes the latest 100 results per share available for up to 7 days. You can disconnect at any time.',
    approve: 'Allow connection',
    deny: 'Cancel',
    authError: 'Could not connect',
    authRetry: 'Check the destination and code expiry. Get a new code in TrueFav and try again.',
  },
  ko: {
    language: '언어',
    title: 'AI와 공유',
    home: 'TrueFav의 ‘AI 연동’(이전 버전에서는 ‘데이터 관리’)에서 클라우드 공유를 설정하세요. AI 앱의 연결 주소에는 이 사이트 주소 뒤에 /mcp를 붙여 입력하세요.',
    finish: 'TrueFav로 돌아가 연결을 완료하세요',
    pair: '{service}에 연결했습니다. 아래 코드를 복사한 뒤 원래 TrueFav 탭으로 돌아가 ‘클라우드 연결용 일회용 코드’ 입력란에 붙여 넣으세요.',
    pairAndroid:
      '{service}에 연결했습니다. 코드를 복사한 뒤 TrueFav 앱으로 돌아가 ‘클라우드 연결용 일회용 코드’ 입력란에 붙여 넣으세요.',
    copy: '코드 복사',
    copied: '코드를 복사했습니다. TrueFav로 돌아가 붙여 넣으세요.',
    manual: '코드를 길게 누르거나 전체 코드를 선택해 복사하세요.',
    return: 'TrueFav로 돌아가기',
    recents: '버튼이 작동하지 않으면 최근 앱 목록에서 TrueFav를 여세요.',
    warning: '코드는 10분 동안 유효합니다. AI나 다른 사람에게 전달하지 마세요.',
    start:
      '공유 범위를 확인하고 ‘공유 시작’을 누르면 선택한 항목이 클라우드 전용 폴더에 저장됩니다. AI 앱을 연결할 때는 별도의 ‘AI 연결 코드’를 사용하세요.',
    cloudError: '클라우드에 연결할 수 없습니다',
    cancelled: '클라우드 연결을 취소했습니다',
    restart: '새 연결이 생성되지 않았습니다. 언제든지 TrueFav에서 다시 시작할 수 있습니다.',
    slowDown: '연결 시도 횟수가 한도를 초과했습니다. 잠시 후 다시 시도하세요.',
    cloudRetry: '서버 설정과 인증 만료 여부를 확인한 뒤 TrueFav에서 다시 연결하세요.',
    consent: 'AI에 카드 공유를 허용할까요?',
    client: '연결을 요청한 앱이 제공한 이름',
    redirect: '인증 후 돌아갈 주소',
    loopback: '이 컴퓨터의 앱에 연결합니다. 본인이 직접 연결을 시작한 경우에만 계속하세요.',
    scope:
      'AI가 공유한 카드를 검색하고 읽을 수 있습니다. TrueFav에서 허용한 메모와 파일 정보도 포함됩니다. 긴 메모나 글 본문을 공유하도록 선택한 경우 AI가 개별 카드에서 해당 내용도 가져올 수 있습니다.',
    invite: 'TrueFav에서 발급한 AI 연결 코드',
    instructions:
      'TrueFav의 ‘AI 연동’(이전 버전에서는 ‘데이터 관리’)에서 ‘AI 연결 코드 발급’을 누르고 10분 이내에 여기에 붙여 넣으세요. 채팅창에는 절대 붙여 넣지 마세요.',
    write: '변경 요청도 허용',
    review:
      'TrueFav에서 허용한 작업에만 적용됩니다. 메모·URL·태그 추가, 내용 덧붙이기와 Markdown 체크박스 변경은 추가 확인 없이 저장됩니다. 본문은 AI가 읽은 버전과 일치하는지 확인할 수 있을 때만 자동으로 교체됩니다. 변경을 요청한 AI는 서버에 기록된 처리 결과와 보류 사유를 확인할 수 있습니다(공유별 최근 100건, 최대 7일). 언제든지 연결을 해제할 수 있습니다.',
    approve: '연결 허용',
    deny: '취소',
    authError: '연결할 수 없습니다',
    authRetry: '연결 대상과 코드의 유효 기간을 확인하세요. TrueFav에서 새 코드를 발급받아 다시 시도하세요.',
  },
  'zh-CN': {
    language: '语言',
    title: '与 AI 共享',
    home: '请在 TrueFav 的“AI 连接”（旧版为“数据管理”）中设置云端共享。在 AI 应用中填写连接地址时，请在本站网址末尾加上 /mcp。',
    finish: '返回 TrueFav 完成连接',
    pair: '已连接到 {service}。请复制以下代码，返回原来的 TrueFav 标签页，粘贴到“云端一次性配对码”输入框中。',
    pairAndroid: '已连接到 {service}。请复制以下代码，返回 TrueFav 应用，粘贴到“云端一次性配对码”输入框中。',
    copy: '复制代码',
    copied: '已复制代码。请返回 TrueFav 并粘贴。',
    manual: '请长按代码或选中完整代码后复制。',
    return: '返回 TrueFav',
    recents: '如果按钮不起作用，请从最近使用的应用列表中打开 TrueFav。',
    warning: '此码在 10 分钟内有效。请勿将其提供给 AI 或其他人。',
    start:
      '确认共享范围并点击“开始共享”后，选中的内容将保存到云端专用文件夹中。连接 AI 应用时，请使用单独的“AI 连接码”。',
    cloudError: '无法连接到云端存储',
    cancelled: '已取消云端连接',
    restart: '未创建新连接。你可以随时从 TrueFav 重新开始。',
    slowDown: '尝试连接的次数过多，请稍后再试。',
    cloudRetry: '请检查服务器设置，确认授权是否已过期，然后从 TrueFav 重新连接。',
    consent: '允许 AI 访问共享卡片吗？',
    client: '申请连接的应用自行提供的名称',
    redirect: '授权后的返回地址',
    loopback: '即将连接此电脑上的应用。仅当你本人发起连接时才继续。',
    scope:
      'AI 可以搜索和查看你共享的卡片，包括你在 TrueFav 中允许共享的笔记和文件信息。如果选择共享长笔记或文章正文，AI 还可以从单张卡片中获取这些内容。',
    invite: 'TrueFav 生成的 AI 连接码',
    instructions:
      '请在 TrueFav 的“AI 连接”（旧版为“数据管理”）中点击“获取 AI 连接码”，并在 10 分钟内将其粘贴到这里。切勿粘贴到聊天窗口。',
    write: '同时允许请求更改',
    review:
      'AI 只能执行你在 TrueFav 中允许的操作。新建笔记、添加网址和标签、追加内容及切换 Markdown 复选框均可直接保存，无需再次确认。仅在能确认笔记仍与 AI 读取的版本一致时，才会自动替换正文。发起更改的 AI 可查询服务器记录的处理结果及待确认的原因（每个共享连接最近 100 条，最长 7 天）。你可以随时断开连接。',
    approve: '允许连接',
    deny: '取消',
    authError: '无法连接',
    authRetry: '请检查连接目标和代码有效期，在 TrueFav 中获取新码后重试。',
  },
  'zh-TW': {
    language: '語言',
    title: '與 AI 共享',
    home: '請在 TrueFav 的「AI 連線」（舊版為「資料管理」）中設定雲端共享。在 AI 應用程式中輸入連線網址時，請在本站網址末尾加上 /mcp。',
    finish: '返回 TrueFav 完成連線',
    pair: '已連線至 {service}。請複製下方的代碼，回到原來的 TrueFav 分頁，貼到「雲端一次性配對碼」欄位。',
    pairAndroid:
      '已連線至 {service}。請複製下方的代碼，回到 TrueFav 應用程式，貼到「雲端一次性配對碼」欄位。',
    copy: '複製代碼',
    copied: '已複製代碼。請返回 TrueFav 並貼上。',
    manual: '請長按代碼或選取完整代碼後複製。',
    return: '返回 TrueFav',
    recents: '若按鈕沒有反應，請從最近使用的應用程式清單開啟 TrueFav。',
    warning: '此碼有效時間為 10 分鐘。請勿提供給 AI 或其他人。',
    start:
      '確認共享範圍並點選「開始共享」後，所選內容會儲存到雲端專用資料夾。連接 AI 應用程式時，請使用另一組「AI 連線碼」。',
    cloudError: '無法連線至雲端儲存空間',
    cancelled: '已取消雲端連線',
    restart: '未建立新的連線。你可以隨時從 TrueFav 重新開始。',
    slowDown: '嘗試連線的次數過多，請稍後再試。',
    cloudRetry: '請檢查伺服器設定，確認授權是否已過期，再從 TrueFav 重新連線。',
    consent: '允許 AI 存取共享卡片嗎？',
    client: '要求連線的應用程式自行提供的名稱',
    redirect: '授權後返回的網址',
    loopback: '即將連線至這台電腦上的應用程式。僅在你本人發起連線時繼續。',
    scope:
      'AI 可以搜尋及檢視你共享的卡片，包括你在 TrueFav 中允許共享的筆記與檔案資訊。如果選擇共享長筆記或文章內文，AI 也能從個別卡片取得這些內容。',
    invite: 'TrueFav 產生的 AI 連線碼',
    instructions:
      '請在 TrueFav 的「AI 連線」（舊版為「資料管理」）中點選「取得 AI 連線碼」，並在 10 分鐘內貼到這裡。請勿貼到聊天視窗。',
    write: '同時允許提出變更要求',
    review:
      'AI 只能執行你在 TrueFav 中允許的操作。新增筆記、網址及標籤、附加內容和切換 Markdown 核取方塊均可直接儲存，無須再次確認。只有確認筆記仍與 AI 讀取的版本相符時，才會自動取代內文。提出變更要求的 AI 可查詢伺服器記錄的處理結果與待確認的原因（每個共享連線最近 100 筆，最長 7 天）。你可以隨時中斷連線。',
    approve: '允許連線',
    deny: '取消',
    authError: '無法連線',
    authRetry: '請檢查連線對象及代碼有效期限，回到 TrueFav 取得新代碼後再試一次。',
  },
};
