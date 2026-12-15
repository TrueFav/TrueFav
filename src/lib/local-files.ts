import type { LocalFileInfo } from './types';

// 旧版で保存済みのコピーや参照を取り出すためだけの形式。新しいファイルはここには書かない。
export interface StoredLocalFile {
  info: LocalFileInfo;
  source: Blob | FileSystemFileHandle;
  localDigest?: string;
}

export function sameFileInfo(a: LocalFileInfo, b: LocalFileInfo) {
  return a.name === b.name && a.size === b.size && a.modified === b.modified && a.sha256 === b.sha256;
}

function validHandle(handle: FileSystemFileHandle, name: string) {
  return handle?.kind === 'file' && handle.name === name && typeof handle.getFile === 'function';
}

// 他端末でカードのファイル情報が変わっても、この端末の別のファイルは開かない。
export function localFileSource(stored: StoredLocalFile | undefined, info: LocalFileInfo) {
  if (!stored?.info || !sameFileInfo(stored.info, info)) return;
  const source = stored.source;
  if (source instanceof Blob) return source.size === info.size ? source : undefined;
  return validHandle(source, info.name) ? source : undefined;
}
