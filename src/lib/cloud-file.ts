import { fileLink, isFileService, safeFileLabel, type FileLink } from './file-links';

// タブ名の末尾に付くサービス名。別のサービスの名前やファイル名の一部は残す。
const serviceNames = {
  drive:
    /^Google (?:Drive|Docs|Sheets|Slides|ドライブ|ドキュメント|スプレッドシート|スライド|드라이브|문서|스프레드시트|프레젠테이션|云端硬盘|雲端硬碟|文档|文件|表格|試算表|幻灯片|簡報)$/i,
  dropbox: /^Dropbox$/i,
  onedrive: /^(?:Microsoft )?(?:OneDrive|SharePoint)$/i,
};

function withoutServiceName(title: string, provider: FileLink['provider']) {
  if (provider === 'local') return '';
  const service = serviceNames[provider];
  if (service.test(title)) return '';
  const suffix = /\s+[-–—|｜]\s+([^-–—|｜]+)$/.exec(title);
  if (suffix && service.test(suffix[1])) return title.slice(0, suffix.index).trim();
  return title;
}

// URL 上のファイル名はタブ名より優先する。既存のカードの編集済みタイトルは別に扱う。
export function cloudFileTitle(url: string, tabTitle = ''): string {
  if (!isFileService(url)) return '';
  const link = fileLink(url);
  if (link?.provider === 'local') return '';
  if (link?.name) return link.name;
  return cloudDisplayTitle(url, tabTitle, link);
}

export function cloudDisplayTitle(url: string, title: string, link?: FileLink) {
  if (title.length > 2048) return '';
  const candidate = link ? withoutServiceName(title.trim(), link.provider) : title.trim();
  return safeFileLabel(new URL(url), candidate) ? candidate : '';
}

// 閲覧用に変更するのは同じ配信元の既知の画面だけ。元の共有 URL と共有キーはカードに残す。
// 呼び出し元は別のリンクとして表示し、利用者が選ぶまで通信しない。
export function cloudPreviewUrl(url: string): string | undefined {
  const link = fileLink(url);
  if (!link) return;

  const preview = new URL(url);
  const { hostname, pathname, searchParams } = preview;
  if (link.provider === 'drive') {
    if (hostname === 'drive.google.com' && pathname === '/uc') {
      // ダウンロード時の一時的な許可や確認用の値を閲覧画面へ持ち込まない。
      const ids = searchParams.getAll('id');
      if (ids.length !== 1 || !/^[\w-]+$/.test(ids[0])) return;
      const viewer = new URL('/file/d/' + ids[0] + '/preview', preview.origin);
      const key = searchParams.get('resourcekey');
      if (key) viewer.searchParams.set('resourcekey', key);
      return viewer.href;
    }

    // 公開ページ、書き出し、コピー作成は通常の文書編集画面と区別する。
    if (hostname !== 'drive.google.com' && hostname !== 'docs.google.com') return;
    const file = /^(.+\/d\/[\w-]+)(?:\/(?:view|edit|present))?\/?$/.exec(pathname);
    if (!file || pathname.includes('/d/e/')) return;
    preview.pathname = file[1] + '/preview';
    return preview.href;
  }

  if (link.provider === 'dropbox' && (hostname === 'www.dropbox.com' || hostname === 'dropbox.com')) {
    // 通常の共有リンクはすでに閲覧画面なので、ダウンロード指定のある場合だけ切り替える。
    if (searchParams.get('dl') !== '1' && searchParams.get('raw') !== '1') return;
    searchParams.delete('raw');
    searchParams.set('dl', '0');
    return preview.href;
  }
}
