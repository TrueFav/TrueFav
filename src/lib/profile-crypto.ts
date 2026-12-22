import type { Descriptor } from './profiles';

export type ProfileKey = CryptoKey;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function base64(bytes: Uint8Array) {
  // 中間ブロックがパディングされない長さで区切り、長い本文でも引数の上限を超えない。
  const chunk = 3 * 8192;
  const result: string[] = [];
  for (let i = 0; i < bytes.length; i += chunk)
    result.push(btoa(String.fromCharCode(...bytes.subarray(i, i + chunk))));
  return result.join('');
}

export function binary(value: string) {
  if (value.length % 4 || /[^A-Za-z0-9+/=]/.test(value)) throw new Error('Invalid encoding');
  const raw = atob(value);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  if (value && base64(bytes.subarray(Math.floor((bytes.length - 1) / 3) * 3)) !== value.slice(-4))
    throw new Error('Invalid encoding');
  return bytes;
}

export function profileSalt() {
  return base64(crypto.getRandomValues(new Uint8Array(16)));
}

async function deriveKey(id: string, password: string, salt: string, forWrapping: boolean) {
  if (!id || !password || salt.length !== 24 || binary(salt).length !== 16)
    throw new Error('Invalid profile key parameters');
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: encoder.encode(JSON.stringify(['truefav-profile', 1, id, salt])),
      iterations: 600_000,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    forWrapping,
    ['encrypt', 'decrypt'],
  );
}

export function deriveProfileKey(id: string, password: string, salt: string): Promise<ProfileKey> {
  return deriveKey(id, password, salt, false);
}

export async function verifyProfileKey({ id, lock, name }: Descriptor, key: ProfileKey) {
  if (!lock || (await openProfile(key, 'truefav:profile:' + id, lock.proof)) !== JSON.stringify([id, name]))
    throw new Error('Invalid profile key');
}

// 登録時だけWeb Crypto内でラップ可能な鍵を作り、呼び出し元には暗号化する関数だけを渡す。
export async function prepareDeviceWrap(profile: Descriptor, password: string) {
  if (!profile.lock) throw new Error('Profile is not encrypted');
  const key = await deriveKey(profile.id, password, profile.lock.salt, true);
  await verifyProfileKey(profile, key);
  return (wrappingKey: CryptoKey, context: string) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle
      .wrapKey('raw', key, wrappingKey, parameters(iv, context))
      .then((data) => ({ iv, data }));
  };
}

export async function unwrapDeviceKey(
  profile: Descriptor,
  wrappingKey: CryptoKey,
  context: string,
  sealed: Sealed,
) {
  const key = await crypto.subtle.unwrapKey(
    'raw',
    sealed.data,
    wrappingKey,
    parameters(sealed.iv, context),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  await verifyProfileKey(profile, key);
  return key;
}

export interface Sealed {
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

function parameters(iv: Sealed['iv'], context: string) {
  if (!context || iv.length !== 12) throw new Error('Invalid encryption parameters');
  return { name: 'AES-GCM', iv, additionalData: encoder.encode(context), tagLength: 128 };
}

export async function seal(key: ProfileKey, context: string, plaintext: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(parameters(iv, context), key, encoder.encode(plaintext));
  return { iv, data };
}

export async function unseal(key: ProfileKey, context: string, sealed: Sealed) {
  const bytes = await crypto.subtle.decrypt(parameters(sealed.iv, context), key, sealed.data);
  return decoder.decode(bytes);
}

// 用途とバージョンを認証に含め、クラウド用の値と端末の保管データを混用しない。
export async function sealProfile(key: ProfileKey, context: string, plaintext: string) {
  const { iv, data } = await seal(key, 'truefav:sealed:1:' + context, plaintext);
  return '1.' + base64(iv) + '.' + base64(new Uint8Array(data));
}

export async function openProfile(key: ProfileKey, context: string, ciphertext: string) {
  const fields = ciphertext.split('.');
  if (fields.length !== 3 || fields[0] !== '1' || fields[1].length !== 16 || fields[2].length < 24)
    throw new Error('Invalid encrypted profile');
  return unseal(key, 'truefav:sealed:1:' + context, {
    iv: binary(fields[1]),
    data: binary(fields[2]).buffer,
  });
}
