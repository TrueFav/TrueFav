import type { TranslationTable } from './table';

export const aiPairingMessages: TranslationTable = {
  'Get an AI connection code': ['AI 연결 코드 발급', '获取 AI 连接码', '取得 AI 連線碼'],
  'MCP server URL for your AI app': [
    'AI 앱에 등록할 MCP 서버 URL',
    '在 AI 应用中注册的 MCP 服务器网址',
    '在 AI 應用程式中註冊的 MCP 伺服器網址',
  ],
  'Open ChatGPT plugins': ['ChatGPT 플러그인 열기', '打开 ChatGPT 插件', '開啟 ChatGPT 外掛程式'],
  'Open Claude connectors': ['Claude 커넥터 열기', '打开 Claude 连接器', '開啟 Claude 連接器'],
  'Choose Add → Add custom connector and enter the URL above. Select OAuth → Automatic registration (DCR), add TrueFav MCP and choose Connect.':
    [
      '추가 → 사용자 지정 커넥터 추가에서 위 URL을 입력하세요. OAuth → 자동 등록(DCR)을 선택하고 TrueFav MCP를 추가한 후 연결하세요.',
      '选择“添加”→“添加自定义连接器”，输入上方网址。选择 OAuth → 自动注册 (DCR)，添加 TrueFav MCP 后点击“连接”。',
      '選擇「新增」→「新增自訂連接器」，輸入上方網址。選擇 OAuth → 自動註冊 (DCR)，新增 TrueFav MCP 後按「連線」。',
    ],
  'Open TrueFav MCP in Connectors and connect again. Get a fresh AI connection code when the consent page opens.':
    [
      '커넥터에서 TrueFav MCP를 열고 다시 연결하세요. 동의 화면이 열리면 AI 연결 코드를 새로 발급받으세요.',
      '在连接器里打开 TrueFav MCP，重新连接。授权页面打开后，获取新的 AI 连接码。',
      '在連接器中開啟 TrueFav MCP 並重新連線。授權頁面開啟後，取得新的 AI 連線碼。',
    ],
  'First connection': ['처음 연결', '首次连接', '首次連線'],
  'Choose Add → Add a custom MCP server. Register the URL above with OAuth and continue to TrueFav MCP.': [
    '‘추가’ → ‘사용자 지정 MCP 서버 추가’를 선택하세요. OAuth로 위 URL을 등록한 뒤 TrueFav MCP로 이동하세요.',
    '选择“添加”→“添加自定义 MCP 服务器”。使用 OAuth 注册上方网址，然后前往 TrueFav MCP。',
    '選擇「新增」→「新增自訂 MCP 伺服器」。使用 OAuth 註冊上方網址，然後前往 TrueFav MCP。',
  ],
  'Open TrueFav MCP settings. Open the menu (…) for your account and choose Reconnect.': [
    'TrueFav MCP 설정에서 계정 옆의 메뉴(…)를 열고 ‘다시 연결’을 선택하세요.',
    '打开 TrueFav MCP 设置，点击账号旁的菜单（…），选择“重新连接”。',
    '開啟 TrueFav MCP 設定，點選帳號旁的選單（…），選擇「重新連線」。',
  ],
  'Allow AI access to your shared cards?': [
    'AI에 카드 공유를 허용할까요?',
    '允许 AI 访问共享卡片吗？',
    '允許 AI 存取共享卡片嗎？',
  ],
  'AI connection code from TrueFav': [
    'TrueFav에서 발급한 AI 연결 코드',
    'TrueFav 生成的 AI 连接码',
    'TrueFav 產生的 AI 連線碼',
  ],
  'Allow connection': ['연결 허용', '允许连接', '允許連線'],
  'Where to paste the AI connection code': [
    'AI 연결 코드를 붙여 넣을 곳',
    'AI 连接码粘贴位置',
    'AI 連線碼貼上位置',
  ],
  'On the MCP consent page “{0}”, paste the code into “{1}” and select “{2}”.': [
    'MCP 승인 화면 ‘{0}’에서 ‘{1}’ 입력란에 코드를 붙여 넣고 ‘{2}’ 버튼을 누르세요.',
    '在 MCP 授权页面“{0}”中，将连接码粘贴到“{1}”输入框，然后点击“{2}”。',
    '在 MCP 授權頁面「{0}」中，將連線碼貼到「{1}」欄位，然後點選「{2}」。',
  ],
  'Check the return address: chatgpt.com for ChatGPT or claude.ai for Claude. For a CLI, check the port in the guide. Get a new code for each connection. Never paste it into chat.':
    [
      '돌아갈 주소가 ChatGPT는 chatgpt.com, Claude는 claude.ai인지 확인하세요. CLI는 안내에 나온 포트를 확인하세요. 연결할 때마다 새 코드를 발급받고, 채팅창에는 절대 붙여 넣지 마세요.',
      '请确认返回地址，ChatGPT 为 chatgpt.com，Claude 为 claude.ai。命令行请核对指南中的端口。每次连接都要获取新码，切勿将其粘贴到聊天窗口。',
      '請確認返回網址，ChatGPT 為 chatgpt.com，Claude 為 claude.ai。命令列請核對指南中的連接埠。每次連線都要取得新碼，切勿將其貼到聊天視窗。',
    ],
  'Generate the code here once the consent page is open. It expires in 10 minutes.': [
    '승인 화면이 열리면 여기에서 코드를 발급하세요. 코드는 10분간 유효합니다.',
    '打开授权页面后，在此生成连接码。连接码在 10 分钟内有效。',
    '開啟授權頁面後，在此產生連線碼。連線碼在 10 分鐘內有效。',
  ],
  'AI connection code (valid for 10 minutes)': [
    'AI 연결 코드(10분간 유효)',
    'AI 连接码（10 分钟内有效）',
    'AI 連線碼（10 分鐘內有效）',
  ],
  'Copy code': ['코드 복사', '复制连接码', '複製連線碼'],
  'Code copied': ['코드를 복사했습니다', '已复制连接码', '已複製連線碼'],
  'Select the code and copy it manually.': [
    '코드를 선택한 뒤 직접 복사하세요.',
    '请选中连接码并手动复制。',
    '請選取連線碼並手動複製。',
  ],
};
