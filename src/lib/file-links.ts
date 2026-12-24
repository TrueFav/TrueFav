export interface FileLink {
  provider: 'drive' | 'dropbox' | 'onedrive' | 'local';
  name?: string;
  extension?: string;
  type: 'pdf' | 'image' | 'document' | 'sheet' | 'slides' | 'text' | 'audio' | 'video' | 'archive' | 'other';
}

// 拡張子は表示用の目安。複数のドットがある場合は最後の拡張子だけを見る。
const extensions: [FileLink['type'], string][] = [
  ['pdf', 'pdf'],
  ['image', 'jpg jpeg png gif webp avif heic heif bmp svg tif tiff ico jxl dng psd'],
  ['document', 'doc docx docm odt rtf pages gdoc epub'],
  ['sheet', 'xls xlsx xlsm xlsb ods csv tsv numbers gsheet'],
  ['slides', 'ppt pptx pptm pps ppsx odp key gslides'],
  ['text', 'txt md markdown log json jsonl xml html htm yaml yml'],
  ['audio', 'mp3 m4a wav ogg oga opus flac aac aiff wma'],
  ['video', 'mp4 mov webm mkv avi m4v mpg mpeg wmv ogv'],
  ['archive', 'zip 7z rar tar gz tgz bz2 xz zst'],
];
const types = new Map(
  extensions.flatMap(([type, names]) => names.split(' ').map((ext) => [ext, type] as const)),
);

export function fileExtension(name: string) {
  const dot = name.lastIndexOf('.');
  const ext = name.slice(dot + 1);
  if (dot > 0 && /^[a-z0-9]{1,16}$/i.test(ext)) return ext.toLowerCase();
}

export function fileType(name: string): FileLink['type'] {
  return types.get(fileExtension(name) ?? '') ?? 'other';
}

// 読み込み途中のタブ名や共有リンクの末尾には、URLや共有キーがそのまま入ることがある。
// ファイル名が分からないときは、識別子を使わずにサービス名と形式で表示する。
export function safeFileLabel(url: URL, title: string) {
  if (!title || title.length > 2048 || title.toLowerCase().includes(url.hostname)) return false;
  if (
    /[\p{Cc}\p{Bidi_Control}]|:\/\/|%2f|%5c|[?&][\w.-]+=|\b(?:resourcekey|rlkey|authkey|token)=/iu.test(title)
  )
    return false;
  if (/^(?:www\.|[\\/]|\w+:\\)/i.test(title)) return false;

  const contains = (key: string) => title === key || (key.length >= 6 && title.includes(key));
  const id =
    /^\/(?:scl\/fi|scl\/fo|s|sh)\/([\w-]+)/.exec(url.pathname)?.[1] ??
    /\/(?:d|folders)\/(?:e\/)?([\w-]+)/.exec(url.pathname)?.[1];
  if (id && contains(id)) return false;
  if (url.hostname === '1drv.ms' || /^\/:\w:\/[gs]\//.test(url.pathname)) {
    const token = url.pathname.replace(/\/$/, '').split('/').at(-1)!;
    if (contains(token) || contains(token.replace(/^s!/, ''))) return false;
  }
  for (const [key, value] of url.searchParams) {
    if (
      /^(?:id|resid|resourcekey|rlkey|authkey|e|d|sourcedoc|token|access_token)$/i.test(key) &&
      contains(value)
    )
      return false;
  }
  return true;
}

// ファイル名が明示された位置だけを読む。共有キーや認証用のクエリは表示名に含めない。
function namedFile(provider: FileLink['provider'], segment: string): FileLink | undefined {
  const decoded = decodeURIComponent(segment);
  if (decoded.length > 255 || /[\\/?#\p{Cc}\p{Bidi_Control}]/u.test(decoded)) return;
  const name = decoded.trim();
  if (!name || name === '.' || name === '..') return;
  const extension = fileExtension(name);
  return { provider, name, ...(extension && { extension }), type: fileType(name) };
}

const localReference =
  /^https:\/\/files\.truefav\.invalid\/[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;

function local(url: URL): FileLink | undefined {
  // 端末内の参照には UUID v4 だけを使い、元のパスやファイル名は埋め込まない。
  if (localReference.test(url.href)) return { provider: 'local', type: 'other' };
}

const googleEditors = new Map<string, FileLink['type']>([
  ['document', 'document'],
  ['spreadsheets', 'sheet'],
  ['presentation', 'slides'],
]);

function drive(url: URL): FileLink | undefined {
  if (url.hostname === 'drive.usercontent.google.com') {
    if (url.pathname === '/download' && /^[\w-]+$/.test(url.searchParams.get('id') ?? ''))
      return { provider: 'drive', type: 'other' };
    return;
  }
  if (url.hostname === 'drive.google.com') {
    // open?id= はフォルダーでも使えるため対象外。
    const file = /^\/file\/(?:u\/\d+\/)?d\/[\w-]+(?:\/(?:view|preview|edit))?\/?$/.test(url.pathname);
    const download = url.pathname === '/uc' && /^[\w-]+$/.test(url.searchParams.get('id') ?? '');
    if (file || download) return { provider: 'drive', type: 'other' };
    return;
  }

  if (url.hostname !== 'docs.google.com') return;
  // アカウント選択の /u/0/ や、ウェブ公開用の /d/e/ を含む場合もある。
  const match = /^\/(\w+)\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+(?:\/(\w+))?\/?$/.exec(url.pathname);
  if (!match || (match[2] && !/^(edit|view|preview|present|copy|pub|pubhtml|embed|export)$/.test(match[2])))
    return;
  const type = googleEditors.get(match[1]);
  if (!type) return;
  return { provider: 'drive', type };
}

// Dropbox の ID に閲覧権限はない。共有 URL や一時 URL を生成せず、
// 同じ Dropbox のアプリフォルダーに接続した時だけ原本を取得する。
const dropboxPrefix = 'https://files.truefav.invalid/dropbox/';

export function dropboxReference(id: string) {
  if (!/^id:[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new TypeError('Invalid Dropbox file ID');
  return dropboxPrefix + id.slice(3);
}

export function dropboxReferenceId(url: string): string | undefined {
  if (!url.startsWith(dropboxPrefix)) return;
  const key = url.slice(dropboxPrefix.length);
  if (/^[a-zA-Z0-9_-]{1,100}$/.test(key)) return 'id:' + key;
}

function dropbox(url: URL): FileLink | undefined {
  if (dropboxReferenceId(url.href)) return { provider: 'dropbox', type: 'other' };
  if (!['dropbox.com', 'www.dropbox.com', 'dl.dropboxusercontent.com'].includes(url.hostname)) return;
  // /scl/fi/ と旧形式 /s/ は個別ファイル。/scl/fo/ と /sh/ はフォルダー。
  const match = /^\/(?:scl\/fi|s)\/[\w-]+\/([^/]+)$/.exec(url.pathname);
  if (match) return namedFile('dropbox', match[1]);
}

// OneDrive の共有 URL では先頭の記号が種類を示す。フォルダーの f は含めない。
const shareTypes = new Map<string, FileLink['type']>([
  ['w', 'document'],
  ['x', 'sheet'],
  ['p', 'slides'],
  ['b', 'pdf'],
  ['i', 'image'],
  ['v', 'video'],
  ['a', 'audio'],
  ['t', 'text'],
  ['u', 'other'],
]);

function oneDrive(url: URL): FileLink | undefined {
  const { hostname, pathname, searchParams } = url;
  if (hostname === '1drv.ms') {
    const short = /^\/([a-z])\/(?:s![\w-]+|[cs]\/[\w-]+\/[\w-]+)\/?$/.exec(pathname);
    const type = short && shareTypes.get(short[1]);
    if (type) return { provider: 'onedrive', type };
    return;
  }

  const personal = hostname === 'onedrive.live.com';
  if (!personal && !/^[a-z0-9][a-z0-9-]*\.sharepoint\.com$/.test(hostname)) return;
  const shared = /^\/:([a-z]):\/([gsr])\/(?:[^/]+\/)*([^/]+)$/.exec(pathname);
  const type = shared && shareTypes.get(shared[1]);
  if (type && shared) {
    // /r/ の実ファイルパスに限り末尾を表示する。/g/ や /s/ の末尾は共有キー。
    if (shared[2] === 'r' && /\/(?:personal|sites|teams)\/[^/]+\/.+\//.test(pathname)) {
      const file = namedFile('onedrive', shared[3]);
      if (!file) return;
      if (file.extension && file.extension !== 'aspx') return file;
    }
    return { provider: 'onedrive', type };
  }

  // 一覧にも id があるので、個別表示またはダウンロードの画面に限る。
  if (!personal) return;
  const viewer = /^\/(?:(?:view|edit)\.aspx|download|embed)\/?$/i.test(pathname);
  const single = pathname === '/' && searchParams.get('o') === 'OneUp';
  const id = searchParams.get('resid') ?? searchParams.get('id');
  if ((viewer || single) && id && /^[\w-]+![\w-]+$/.test(id)) return { provider: 'onedrive', type: 'other' };
}

// 判定は保存した URL だけで完結する。短縮 URL の展開やファイルへのアクセスは行わない。
const providers = [local, drive, dropbox, oneDrive];

// フォルダーや種類の分からない短縮リンクにも共有キーが入る。AI共有と定期通信は広めに除外する。
export function isFileService(url: string) {
  try {
    const host = new URL(url).hostname.replace(/\.$/, '');
    return (
      /^(?:drive(?:\.usercontent)?\.google\.com|docs\.google\.com|onedrive\.live\.com|1drv\.ms|files\.truefav\.invalid)$/.test(
        host,
      ) || /(?:^|\.)(?:dropbox\.com|dropboxusercontent\.com|sharepoint\.com)$/.test(host)
    );
  } catch {
    return false;
  }
}

export function fileLink(url: string): FileLink | undefined {
  // URL が正規化される前に、資格情報やポートを含むホスト、親階層への移動を除く。
  if (
    url.length > 8192 ||
    !/^https:\/\/[a-z\d.-]+\//i.test(url) ||
    /[\s\\\p{Cc}]|%(?![\da-f]{2})/iu.test(url)
  )
    return;
  if (/\/(?:\.|%2e){1,2}(?:\/|[?#]|$)/i.test(url)) return;

  try {
    const parsed = new URL(url);
    for (const identify of providers) {
      const link = identify(parsed);
      if (link?.name && !safeFileLabel(parsed, link.name))
        return { provider: link.provider, type: link.type };
      if (link) return link;
    }
  } catch {
    // 不正な URL やファイル名の壊れたパーセント表記からは推測しない。
    return;
  }
}
