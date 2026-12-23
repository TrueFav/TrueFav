import { uiText } from '../lib/i18n';

// 画面に載せる接続手順の一覧。OAuthの許可先は変更しない。
// 言語の切り替えに合わせて、設定を開くたびに文言を組み立てる。
export interface McpClientGuide {
  name: string;
  url: string;
  linkText: string;
  first: string;
  reconnect: string;
}

export function mcpClientGuides(): McpClientGuide[] {
  return [
    {
      name: 'ChatGPT',
      url: 'https://chatgpt.com/plugins',
      linkText: uiText('ChatGPTのプラグインを開く', 'Open ChatGPT plugins'),
      first: uiText(
        '「追加」→「カスタム MCP サーバーを追加」。上のURLをOAuthで登録し、「TrueFav MCP に進む」を選びます。',
        'Choose Add → Add a custom MCP server. Register the URL above with OAuth and continue to TrueFav MCP.',
      ),
      reconnect: uiText(
        '「TrueFav MCP」の設定を開き、接続するアカウントの「…」→「再接続」を選びます。',
        'Open TrueFav MCP settings. Open the menu (…) for your account and choose Reconnect.',
      ),
    },
    {
      name: 'Claude',
      url: 'https://claude.ai/customize/connectors',
      linkText: uiText('Claudeのコネクタを開く', 'Open Claude connectors'),
      first: uiText(
        '「追加」→「カスタムコネクタを追加」で上のURLを入力します。OAuthの「自動登録（DCR）」を選び、TrueFav MCPを追加して「接続」を押します。',
        'Choose Add → Add custom connector and enter the URL above. Select OAuth → Automatic registration (DCR), add TrueFav MCP and choose Connect.',
      ),
      reconnect: uiText(
        'コネクタ一覧で「TrueFav MCP」を開き、もう一度接続します。許可画面が開いたら、新しいAI接続コードを発行してください。',
        'Open TrueFav MCP in Connectors and connect again. Get a fresh AI connection code when the consent page opens.',
      ),
    },
  ];
}
