// ブックマークの保存・同期形式に合わせるための内部キー。外部リンクとしては扱わない。
export const noteHost = 'notes.truefav.invalid';
const prefix = 'https://' + noteHost + '/';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function noteUrl(key: unknown) {
  return typeof key === 'string' && uuid.test(key) ? prefix + key : '';
}

export function noteKey(url: unknown) {
  if (typeof url !== 'string' || !url.startsWith(prefix)) return;
  const key = url.slice(prefix.length);
  return uuid.test(key) ? key : undefined;
}

export function isNoteUrl(url: string) {
  return !!noteKey(url);
}
