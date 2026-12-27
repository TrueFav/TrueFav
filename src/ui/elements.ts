import { currentLanguage, uiText } from '../lib/i18n';

export type IconName =
  | 'expand'
  | 'shrink'
  | 'profile'
  | 'lock'
  | 'file'
  | 'bookmark'
  | 'pin'
  | 'edit'
  | 'memo'
  | 'heart'
  | 'grid'
  | 'mosaic'
  | 'tag'
  | 'search'
  | 'settings'
  | 'chevron'
  | 'plus'
  | 'cloud'
  | 'check'
  | 'close'
  | 'arrow'
  | 'image'
  | 'link'
  | 'copy'
  | 'text'
  | 'download'
  | 'upload'
  | 'trash'
  | 'sparkle'
  | 'menu'
  | 'sidebar'
  | 'history'
  | 'refresh'
  | 'external'
  | 'play';

const paths: Record<IconName, string[]> = {
  expand: ['M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6'],
  shrink: ['M4 10h6V4M14 4v6h6M20 14h-6v6M10 20v-6H4'],
  file: ['M14 2.5H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-11z', 'M14 2.5v6h6M8 13h8M8 17h5'],
  play: ['M7 4.5 19 12 7 19.5Z'],
  memo: [
    'M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
    'M15 21v-4a2 2 0 0 1 2-2h4M7 8h10M7 12h5',
  ],
  profile: ['M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 6 0 0 1 16 0'],
  lock: ['M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3'],
  bookmark: ['M6 3h12v18l-6-4-6 4z'],
  pin: ['M8 3h8l-1 8 3 3v1H6v-1l3-3zM12 15v6'],
  edit: ['M14 5l5 5M4 16 16 4a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1z'],
  heart: [
    'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
  ],
  grid: ['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
  mosaic: ['M3 3h7v11H3zM14 3h7v3h-7zM3 18h7v3H3zM14 10h7v11h-7z'],
  tag: ['M20 13l-7 7a2 2 0 0 1-3 0L3 13V3h10l7 7a2 2 0 0 1 0 3Z', 'M7.5 7.5h.01'],
  search: ['M21 21l-5-5', 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0'],
  settings: [
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
    'M9 3h6l.6 2.1 1.8 1L19.5 6l3 5.2-1.5 1.6v2l1 1.7-3 5.2-2.1-.5-1.8 1H9l-.6-2.1-1.8-1-2.1.5-3-5.2L3 12.8v-2L1.5 9.2l3-5.2 2.1.5 1.8-1L9 3Z',
  ],
  chevron: ['M9 5l7 7-7 7'],
  plus: ['M12 5v14M5 12h14'],
  cloud: ['M7 18H6a4 4 0 1 1 .6-7.9 6 6 0 0 1 11.5-1.5A4.7 4.7 0 0 1 18 18h-1', 'M12 20V12m-3 3 3-3 3 3'],
  check: ['M5 12l4 4L19 6'],
  close: ['M6 6l12 12M18 6 6 18'],
  arrow: ['M5 12h14m-5-5 5 5-5 5'],
  image: ['M3 3h18v18H3z', 'M3 16l5-5 4 4 4-6 5 7', 'M7 7h.01'],
  link: ['M10 13a5 5 0 0 0 7 .4l3-3a5 5 0 0 0-7-7l-2 2', 'M14 11a5 5 0 0 0-7-.4l-3 3a5 5 0 0 0 7 7l2-2'],
  copy: ['M8 8h12v13H8z', 'M16 5V3H4v13h1'],
  text: ['M4 5h16M12 5v15M8 20h8'],
  download: ['M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5'],
  upload: ['M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5'],
  trash: ['M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7'],
  sparkle: ['m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z'],
  menu: ['M4 6h16M4 12h16M4 18h16'],
  sidebar: [
    'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 4v16',
    'M16 9l-3 3 3 3',
  ],
  history: ['M3 4v5h5M3 9a9 9 0 1 1 0 6M12 7v5l3 2'],
  refresh: ['M20 11a8 8 0 0 0-14-5L3 9m0-6v6h6M4 13a8 8 0 0 0 14 5l3-3m0 6v-6h-6'],
  external: ['M14 3h7v7M21 3 10 14M10 3H3v18h18v-7'],
};

export function icon(name: IconName, className = ''): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.65');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  if (className) svg.classList.add(className);

  paths[name].forEach((d) => {
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  });
  return svg;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(
  label: string,
  className = '',
  onClick?: () => void,
  name?: IconName,
): HTMLButtonElement {
  const btn = el('button', className);
  // フォーム内でも意図せず送信しないよう、送信ボタンだけ呼び出し側で指定する。
  btn.type = 'button';
  if (name) btn.append(icon(name));
  btn.append(el('span', '', label));
  if (onClick) btn.addEventListener('click', onClick);
  return btn;
}

export function iconButton(label: string, name: IconName, onClick: () => void): HTMLButtonElement {
  const btn = button('', 'icon-button', onClick, name);
  btn.setAttribute('aria-label', label);
  btn.title = label;
  return btn;
}

export function download(text: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el('a');
  a.href = url;
  a.download = name;
  a.click();

  // ダウンロードの開始前にURLが無効にならないよう、少し待ってから解放する。
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sampleLink() {
  const link = el('a', 'demo-link', uiText('サンプルで使い心地を見てみる', 'Explore the demo'));
  link.href = './index.html?demo=1';
  link.append(icon('arrow'));
  return link;
}

// 独自の設置先でも、アプリと同じ階層にある静的ページを使う。
export function helpPath(page: 'guide' | 'about') {
  const lang = currentLanguage();
  return './' + page + '/' + (lang === 'ja' ? '' : lang + '/');
}

export function guideLink(label: string) {
  const link = el('a', 'guide-link', label);
  link.href = helpPath('guide');
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.hreflang = currentLanguage();
  link.append(icon('external'));
  return link;
}
