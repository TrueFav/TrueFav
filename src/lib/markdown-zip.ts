import { uiText } from './i18n';
import { UserError } from './user-error';

// WebPはすでに圧縮済み。ZIPの格納方式は全ファイル共通で「無圧縮」にする。
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) byte = (byte >>> 1) ^ (byte & 1 ? 0xedb88320 : 0);
  return byte;
});

function crc32(bytes: Uint8Array) {
  let value = 0xffffffff;
  for (const byte of bytes) value = (value >>> 8) ^ crcTable[(value ^ byte) & 255];
  return ~value >>> 0;
}

const encoder = new TextEncoder();

// 本文と添付画像を1ファイルずつBlobに移し、最後にファイル一覧を付ける。
export function markdownZip() {
  const files: Blob[] = [];
  const directory: Blob[] = [];
  let offset = 0;
  let directorySize = 0;
  function add(path: string, data: string | Uint8Array<ArrayBuffer>, updated: string) {
    const name = encoder.encode(path);
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    const local = new DataView(new ArrayBuffer(30));
    const entry = new DataView(new ArrayBuffer(46));
    directorySize += entry.byteLength + name.length;
    // ZIP64が必要なサイズや件数は、切り詰めたファイルを渡さずに中断する。
    if (
      files.length >= 65534 ||
      name.length > 65535 ||
      offset + local.byteLength + name.length + bytes.length + directorySize + 22 >= 0xffffffff
    )
      throw new UserError(
        uiText(
          'ZIPの上限を超えました。バックアップにはJSONLをお使いください。',
          'The ZIP file is too large. Use JSONL for a backup.',
        ),
      );

    const date = new Date(updated);
    const year = Math.max(1980, Math.min(2107, date.getFullYear()));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x800, true); // UTF-8
    local.setUint16(10, (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1), true);
    local.setUint16(12, ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(), true);
    local.setUint32(14, crc32(bytes), true);
    local.setUint32(18, bytes.length, true);
    local.setUint32(22, bytes.length, true);
    local.setUint16(26, name.length, true);

    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer).set(new Uint8Array(local.buffer, 4), 6);
    entry.setUint32(42, offset, true);
    directory.push(new Blob([entry.buffer, name]));
    const file = new Blob([local.buffer, name, bytes]);
    files.push(file);
    offset += file.size;
  }

  function finish() {
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, directorySize, true);
    end.setUint32(16, offset, true);
    return new Blob([...files, ...directory, end.buffer], { type: 'application/zip' });
  }
  return { add, finish };
}
