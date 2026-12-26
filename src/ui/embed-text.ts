import { currentLanguage } from '../lib/i18n';
import type { EmbedTarget } from '../integrations/embeds/contract';
import { networkNames } from '../integrations/embeds';

const labels = {
  post: [
    '{site}の投稿を表示',
    'Show post on {site}',
    '{site} 게시물 표시',
    '显示 {site} 帖子',
    '顯示 {site} 貼文',
  ],
  video: [
    '{site}の動画を再生',
    'Play video from {site}',
    '{site} 동영상 재생',
    '播放 {site} 视频',
    '播放 {site} 影片',
  ],
  info: [
    '{site}への接続について',
    'About connecting to {site}',
    '{site} 연결 정보',
    '关于连接到 {site}',
    '關於連線至 {site}',
  ],
  notice: [
    '表示すると、Xが閲覧情報を収集し、広告や個別化に使うことに同意します。Cookieが使われる場合があります。',
    'By showing posts, you agree to X collecting and using browsing data for ads and personalization. X may use cookies.',
    '표시하면 X가 광고 및 맞춤 설정을 위해 열람 정보를 수집하고 이용하는 데 동의합니다. 쿠키를 사용할 수 있습니다.',
    '显示即表示您同意 X 收集浏览信息并用于广告和个性化。X 可能使用 Cookie。',
    '顯示即表示您同意 X 蒐集瀏覽資訊並用於廣告和個人化。X 可能使用 Cookie。',
  ],
  automatic: [
    '一覧と詳細で{site}を自動表示',
    'Auto-load {site} in lists and details',
    '목록과 상세 화면에서 {site} 자동 표시',
    '在列表和详情中自动显示 {site}',
    '在清單與詳細資料中自動顯示 {site}',
  ],
  hide: ['投稿を閉じる', 'Hide post', '게시물 닫기', '收起帖子', '收合貼文'],
  details: [
    '表示すると、{site}に投稿の識別情報、IPアドレス、閲覧時刻などが伝わり、Cookieが使われる場合があります。メモやタグは送りません。',
    'Loading sends the post identifier, IP address and time of access to {site}. Cookies may be used. Your notes and tags stay private.',
    '표시하면 {site}에 게시물 식별 정보, IP 주소, 열람 시간 등이 전달되며 쿠키가 사용될 수 있습니다. 메모와 태그는 보내지 않습니다.',
    '显示时会向 {site} 发送帖子标识、IP 地址和访问时间等，可能会使用 Cookie。不会发送笔记或标签。',
    '顯示時會向 {site} 傳送貼文識別資訊、IP 位址和瀏覽時間等，可能會使用 Cookie。不會傳送筆記或標籤。',
  ],
  ads: [
    'Xは閲覧情報を収集し、興味に基づく広告や表示の個別化に利用する場合があります。Cookieなどを端末に保存・参照する場合もあります。Xの設定で広告や個別化を制限できます。',
    'X can collect browsing activity for interest-based ads and personalization, and store or read cookies and other data on your device. You can limit ads and personalization in X settings.',
    'X는 열람 정보를 수집해 관심 기반 광고와 개인화에 사용할 수 있으며 기기에 쿠키 등을 저장하거나 읽을 수 있습니다. X 설정에서 광고와 개인화를 제한할 수 있습니다.',
    'X 可能收集浏览信息用于兴趣广告和个性化显示，并在设备上存取 Cookie 等数据。可在 X 设置中限制广告和个性化。',
    'X 可能收集瀏覽資訊用於興趣廣告和個人化顯示，並在裝置上存取 Cookie 等資料。可在 X 設定中限制廣告和個人化。',
  ],
  privacy: ['Xでの情報の取り扱い', 'How X uses data', 'X의 정보 이용', 'X 如何使用信息', 'X 如何使用資訊'],
  optOut: [
    '広告の個別化をオフにする方法',
    'How to opt out of personalized ads',
    '광고 개인화 해제 방법',
    '如何关闭个性化广告',
    '如何關閉個人化廣告',
  ],
  youtubePermission: [
    'ChromeでYouTubeへのアクセスを許可すると、公式プレーヤーに再生元として拡張の名前とIDを送ります。許可せずに元のページを開くこともできます。',
    'If you allow YouTube access in Chrome, the extension sends its name and ID as the referrer only for the embedded player. You can open the original page without granting access.',
    'Chrome에서 YouTube 접근을 허용하면 공식 플레이어에만 확장 프로그램 이름과 ID를 재생 출처로 보냅니다. 허용하지 않고 원본을 열 수도 있습니다.',
    '在 Chrome 中允许访问 YouTube 后，仅向嵌入的播放器发送扩展名称和 ID 作为来源。无需授权即可打开原页面。',
    '在 Chrome 中允許存取 YouTube 後，僅向嵌入的播放器傳送擴充功能名稱和 ID 作為來源。不授權也能開啟原始頁面。',
  ],
  integrity: [
    'YouTubeでアプリを確認するため、パッケージ名、バージョン、署名証明書の情報、端末の検証用トークンがGoogleに送られる場合があります。',
    'To verify this app, YouTube may receive its package name, version, signing certificate details and a device integrity token from your device.',
    '앱 확인을 위해 패키지 이름, 버전, 서명 인증서 정보와 기기 확인 토큰이 Google에 전송될 수 있습니다.',
    '为验证应用，系统可能向 Google 发送应用包名、版本、签名证书信息和设备验证令牌。',
    '為了驗證應用程式，系統可能向 Google 傳送套件名稱、版本、簽署憑證資訊和裝置驗證權杖。',
  ],
  lookup: [
    '必要な場合はBlueskyにユーザー名を送って投稿先を確認します。',
    'When needed, the handle is sent to Bluesky to locate the post.',
    '필요한 경우 Bluesky에 사용자 이름을 보내 게시물을 찾습니다.',
    '需要时会向 Bluesky 发送用户名以定位帖子。',
    '需要時會向 Bluesky 傳送使用者名稱以尋找貼文。',
  ],
  retry: ['再試行', 'Retry', '다시 시도', '重试', '重試'],
  original: ['元のページを開く', 'Open original', '원본 열기', '打开原页面', '開啟原始頁面'],
  fallback: [
    '表示できないときは元のページを開いてください。',
    'If unavailable, open the original page.',
    '표시되지 않으면 원본을 여세요.',
    '若无法显示，请打开原页面。',
    '若無法顯示，請開啟原始頁面。',
  ],
  loading: ['読み込み中…', 'Loading…', '불러오는 중…', '正在加载…', '載入中…'],
  remember: [
    'この端末のメインで、次回から{site}のカード詳細を開いたときに自動で読み込む',
    'Automatically load {site} previews in card details on this device (main profile only)',
    '이 기기에서 {site} 카드 상세 정보를 열 때 자동으로 불러오기(기본 프로필만)',
    '在此设备上打开 {site} 卡片详情时自动加载（仅主资料）',
    '在此裝置開啟 {site} 卡片詳細資料時自動載入（僅主要設定檔）',
  ],
  revoke: [
    '{site}の自動表示をオフにする',
    'Disable automatic previews for {site}',
    '{site} 자동 표시 끄기',
    '关闭 {site} 自动显示',
    '關閉 {site} 自動顯示',
  ],
  shortRevoke: [
    '{site}の短縮リンクの自動確認をオフにする',
    'Turn off automatic checks for {site} short links',
    '{site} 단축 링크 자동 확인 끄기',
    '关闭 {site} 短链接自动检查',
    '關閉 {site} 短連結自動檢查',
  ],
  failed: [
    '表示できませんでした。',
    'Unable to load preview.',
    '표시할 수 없습니다.',
    '无法显示。',
    '無法顯示。',
  ],
} as const;
const columns = { ja: 0, en: 1, ko: 2, 'zh-CN': 3, 'zh-TW': 4 } as const;
export function embedText(key: keyof typeof labels, target: Pick<EmbedTarget, 'network'>) {
  const lang = currentLanguage();
  const name = target.network === 'niconico' && lang !== 'ja' ? 'Niconico' : networkNames[target.network];
  return labels[key][columns[lang]].replace('{site}', name);
}
export function embedLabel(target: EmbedTarget) {
  return embedText(target.video ? 'video' : 'post', target);
}
