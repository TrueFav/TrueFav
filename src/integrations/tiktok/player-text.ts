import { currentLanguage } from '../../lib/i18n';
import type { TiktokPlayerIssue } from './player';

export type TiktokStatusKey = TiktokPlayerIssue | 'timeout' | 'paused' | 'retry' | 'waiting' | 'unconfirmed';

const columns = { ja: 0, en: 1, ko: 2, 'zh-CN': 3, 'zh-TW': 4 } as const;
const labels: Record<TiktokStatusKey, [string, string, string, string, string]> = {
  invalid: [
    'TikTokの投稿が見つかりません。元のリンクを確認してください。',
    'TikTok could not find this post. Check the original link.',
    'TikTok 게시물을 찾을 수 없습니다. 원본 링크를 확인해 주세요.',
    '找不到这条 TikTok 帖子。请检查原链接。',
    '找不到這則 TikTok 貼文。請檢查原始連結。',
  ],
  network: [
    'TikTokから投稿を読み込めませんでした。しばらくしてから再試行してください。',
    'Could not load the post from TikTok. Try again later.',
    'TikTok에서 게시물을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    '无法从 TikTok 加载帖子。请稍后重试。',
    '無法從 TikTok 載入貼文。請稍後重試。',
  ],
  playback: [
    'TikTokの動画または音声を再生できませんでした。',
    'Could not play the TikTok video or audio.',
    'TikTok 동영상 또는 오디오를 재생하지 못했습니다.',
    '无法播放 TikTok 视频或音频。',
    '無法播放 TikTok 影片或音訊。',
  ],
  unknown: [
    'TikTokのプレーヤーで投稿を表示できませんでした。',
    'The TikTok player could not display this post.',
    'TikTok 플레이어에서 게시물을 표시하지 못했습니다.',
    'TikTok 播放器无法显示这条帖子。',
    'TikTok 播放器無法顯示這則貼文。',
  ],
  timeout: [
    'TikTokの読み込みに時間がかかっています。',
    'TikTok is taking too long to load.',
    'TikTok 로딩이 지연되고 있습니다.',
    'TikTok 加载时间过长。',
    'TikTok 載入時間過長。',
  ],
  unconfirmed: [
    '表示されない場合は、再試行するかTikTokで元の投稿を開いてください。',
    'If nothing appears, retry or open the original post on TikTok.',
    '표시되지 않으면 다시 시도하거나 TikTok에서 원본 게시물을 여세요.',
    '如未显示，请重试或在 TikTok 上打开原帖。',
    '若未顯示，請重試或在 TikTok 上開啟原始貼文。',
  ],
  paused: [
    'TikTokの自動読み込みを1分間休止しました。',
    'Automatic loading of TikTok posts was paused for one minute.',
    'TikTok 게시물 자동 로딩을 1분간 일시 중지했습니다.',
    '已暂停自动加载 TikTok 帖子一分钟。',
    '已暫停自動載入 TikTok 貼文一分鐘。',
  ],
  retry: ['再試行', 'Retry', '다시 시도', '重试', '重試'],
  waiting: [
    'TikTokの読み込み待ち',
    'Waiting to load TikTok',
    'TikTok 로딩 대기 중',
    '正在等待加载 TikTok',
    '正在等候載入 TikTok',
  ],
};

export function tiktokStatusText(key: TiktokStatusKey) {
  return labels[key][columns[currentLanguage()]];
}
