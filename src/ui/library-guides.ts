import { uiText } from '../lib/i18n';
import { deviceCheckPanel, type CareOptions } from './local-care';
import { button, el, icon, type IconName } from './elements';

export { transferTitle } from '../lib/local-care-labels';
export const connectionsTitle = () => uiText('通信先と送信内容', 'Where data goes');

type Open = () => void;
type Destinations = { sync?: Open; backup: Open; images: Open; ai?: Open; search?: Open };

function section(symbol: IconName, title: string, text: string, go?: Open) {
  const group = el('section', 'care-step');
  const heading = el('h3');
  heading.append(icon(symbol), el('span', '', title));
  group.append(heading, el('p', '', text));
  if (go) {
    const open = button(title, 'button secondary small', go, 'arrow');
    group.append(open);
  }
  return group;
}

// 設定画面を開くまでプロバイダーに接続しない。利用できる行き先だけを各環境から受け取る。
export function transferGuide(
  cards: number,
  { sync, backup }: Pick<Destinations, 'sync' | 'backup'>,
  care: CareOptions,
) {
  const body = el('div', 'library-guide transfer-guide');
  body.append(
    el(
      'p',
      'guide-count',
      uiText('この端末の一覧　{0}件（ゴミ箱を除く）', 'On this device: {0} cards, excluding Trash', cards),
    ),
  );
  if (sync)
    body.append(
      el(
        'p',
        '',
        uiText(
          '端末ごとに保存場所が分かれています。使い続けたい方法を選んでください。',
          'Each device has its own library. Choose how to bring your cards across.',
        ),
      ),
    );
  function route(symbol: IconName, title: string, from: string, to: string, label: string, open: Open) {
    const group = el('section', 'care-step');
    const heading = el('h3');
    heading.append(icon(symbol), el('span', '', title));
    const list = el('ol');
    list.append(el('li', '', from), el('li', '', to));
    group.append(heading, list, button(label, 'button secondary small', open, 'arrow'));
    body.append(group);
  }
  if (sync)
    route(
      'cloud',
      uiText('両方の端末で使い続ける', 'Keep both devices in sync'),
      uiText(
        '元の端末で同期を完了し、Google Drive または Dropbox の接続先を確認します。',
        'Finish syncing on the original device. Check which Google Drive or Dropbox account you used.',
      ),
      uiText(
        '新しい端末で同じアカウントとプロファイルを選びます。以降は編集や削除も同期されます。',
        'On the new device, choose the same account and profile. Edits and deletions will sync too.',
      ),
      uiText('保存先と同期', 'Storage & sync'),
      sync,
    );
  route(
    'download',
    uiText('バックアップで一度だけ移す', 'Transfer once using a backup'),
    uiText(
      '元の端末で最新のバックアップを書き出し、安全な方法で新しい端末に渡します。',
      'Export a fresh backup on the original device and transfer it securely to the new device.',
    ),
    uiText(
      '新しい端末でファイルを選び、内容を確認して取り込みます。暗号化した場合はパスワードが必要です。',
      'Select the file on the new device and review it before importing. Encrypted backups need the password.',
    ),
    uiText('バックアップとデータ管理', 'Backups & data'),
    backup,
  );
  body.append(
    deviceCheckPanel(care),
    section(
      'check',
      uiText('元の端末を消去する前に', 'Before erasing the original device'),
      uiText(
        '新しい端末で件数と最近のメモ・画像を確認してください。同期中にカードを削除すると、他の端末からも消えます。',
        'Check the card count, recent notes and images on the new device. Deleting synced cards also removes them from other devices.',
      ),
    ),
    el(
      'p',
      'guide-local',
      uiText(
        '一覧の検索は端末内で行います。下書きとオフライン用の控えは同期されません。移動前に下書きを保存してください。',
        'Library searches run locally. Drafts and offline copies do not sync. Save drafts before switching devices.',
      ),
    ),
  );
  return body;
}

export function connectionsGuide({ sync, images, ai, search }: Omit<Destinations, 'backup'>) {
  const body = el('div', 'library-guide connections-guide');
  body.append(
    section(
      'lock',
      uiText('この端末だけに残るもの', 'What stays on this device'),
      uiText(
        '一覧の検索は端末内で行います。下書きとオフライン用の控えは同期されません。移動前に下書きを保存してください。',
        'Library searches run locally. Drafts and offline copies do not sync. Save drafts before switching devices.',
      ),
    ),
  );
  body.append(
    section(
      'image',
      uiText('画像・サイト情報の取得', 'Loading images and site information'),
      uiText(
        '画像やページ情報を取得すると、配信元にリクエスト先のURLやIPアドレスが伝わります。表示だけで接続する場合もあります。',
        'When loading an image or page details, its host receives the requested URL and your IP address. Displaying a card can trigger this.',
      ),
      images,
    ),
  );
  if (sync)
    body.append(
      section(
        'cloud',
        uiText('保存先と同期', 'Storage & sync'),
        uiText(
          '同期を設定すると、カードやメモを選んだクラウドに直接送ります。AIとの共有には別の設定が必要です。',
          'Sync sends cards and notes directly to the cloud account you connect. AI sharing requires a separate setup.',
        ),
        sync,
      ),
    );
  if (ai)
    body.append(
      section(
        'sparkle',
        uiText('AI連携', 'AI integration'),
        uiText(
          '選んだ情報を自分のクラウドに保存し、公式MCPが一時的に処理します。接続情報はサーバーに、AIが取得した内容は会話履歴などに残ることがあります。',
          'Selected information is stored in your cloud and processed briefly by the official MCP server. The server retains connection details. Your AI service may keep results in chat history.',
        ),
        ai,
      ),
    );
  if (search)
    body.append(
      section(
        'search',
        uiText('ブラウザのWeb検索', 'Browser web searches'),
        uiText(
          'クイック検索などでWeb検索を実行したときは、検索語をブラウザの既定の検索エンジンに渡します。',
          'Running a web search from quick search sends the query to your browser’s default search engine.',
        ),
        search,
      ),
    );
  return body;
}
