export function validName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    !!name.trim() &&
    name.length <= 255 &&
    name !== '.' &&
    name !== '..' &&
    !/[\\/\p{Cc}\p{Bidi_Control}]/u.test(name)
  );
}

// 実際の転送量も確認する。取得中に差し替わったファイルや長さ不明の応答でも上限を守る。
export async function readBytes(response: Response, size: number) {
  if (!response.body) throw new Error();
  const reader = response.body.getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    const length = response.headers.get('Content-Length');
    if (length !== null && Number(length) > size) throw new Error();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > size) throw new Error();
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== size) throw new Error();
    return bytes;
  } finally {
    await reader.cancel();
  }
}
