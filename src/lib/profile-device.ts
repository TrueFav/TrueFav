import { commitWrites, request } from './indexed-db';
import { mainDatabase } from './profile-context';
import { base64, binary, prepareDeviceWrap, unwrapDeviceKey, type Sealed } from './profile-crypto';
import type { Descriptor } from './profiles';

// 端末ごとの登録はプロファイル記述子・同期・バックアップの外に置く。
interface DeviceRecord extends Sealed {
  version: 1;
  credential: string;
  salt: Uint8Array<ArrayBuffer>;
}
const storageKey = (id: string) => 'truefav:device-unlock:1:' + id;
const random = () => crypto.getRandomValues(new Uint8Array(32));
const context = (profile: Descriptor, credential: string) =>
  JSON.stringify(['truefav:device-unlock', 1, profile.id, profile.lock?.salt, credential]);

export async function supportsDeviceUnlock() {
  try {
    if (
      !window.isSecureContext ||
      window.top !== window ||
      !navigator.credentials ||
      !window.PublicKeyCredential
    )
      return false;
    const capabilities = await PublicKeyCredential.getClientCapabilities?.();
    if (capabilities?.['extension:prf'] === false) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

async function registration(profile: Descriptor): Promise<DeviceRecord | undefined> {
  if (!profile.lock) return;
  const store = (await mainDatabase()).transaction('meta').objectStore('meta');
  return request(store.get(storageKey(profile.id)));
}

export async function deviceRegistered(profile: Descriptor) {
  return (await registration(profile)) !== undefined;
}

export async function removeDeviceUnlock(profile: Descriptor) {
  const tx = (await mainDatabase()).transaction('meta', 'readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('meta').delete(storageKey(profile.id));
  });
}

// ブラウザが現在のオリジン用に発行した応答だけを使う。端末での本人確認を毎回要求する。
function verified(response: Credential | null, challenge: Uint8Array, creating: boolean) {
  if (!(response instanceof PublicKeyCredential) || response.authenticatorAttachment === 'cross-platform')
    throw new Error('Device verification unavailable');
  const client = JSON.parse(new TextDecoder().decode(response.response.clientDataJSON));
  const expected = base64(challenge).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  if (
    client.type !== (creating ? 'webauthn.create' : 'webauthn.get') ||
    client.origin !== location.origin ||
    client.crossOrigin ||
    client.challenge !== expected
  )
    throw new Error('Unexpected device response');
  const data = creating
    ? (response.response as AuthenticatorAttestationResponse).getAuthenticatorData()
    : (response.response as AuthenticatorAssertionResponse).authenticatorData;
  // WebAuthnの認証データの先頭32バイトに続くフラグ。UP（利用者の操作）とUV（本人確認）が必須。
  if (data.byteLength < 37 || (new Uint8Array(data)[32] & 0x05) !== 0x05)
    throw new Error('Device verification required');
  return response;
}

export class MissingDevicePrf extends Error {}
async function wrappingKey(value?: BufferSource) {
  if (!value || value.byteLength !== 32) throw new MissingDevicePrf();
  const secret = ArrayBuffer.isView(value)
    ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    : new Uint8Array(value);
  try {
    return await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['wrapKey', 'unwrapKey']);
  } finally {
    secret.fill(0);
  }
}

async function authenticate(credential: string, salt: DeviceRecord['salt'], signal: AbortSignal) {
  const id = binary(credential);
  if (!id.length || id.length > 1023 || !(salt instanceof Uint8Array) || salt.length !== 32)
    throw new Error('Invalid device registration');
  const challenge = random();
  const result = verified(
    await navigator.credentials.get({
      signal,
      publicKey: {
        challenge,
        allowCredentials: [{ type: 'public-key', id, transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60000,
        extensions: { prf: { eval: { first: salt } } },
      },
    }),
    challenge,
    false,
  );
  if (base64(new Uint8Array(result.rawId)) !== credential) throw new Error('Wrong passkey');
  return wrappingKey(result.getClientExtensionResults().prf?.results?.first);
}

export async function enableDeviceUnlock(profile: Descriptor, password: string, signal: AbortSignal) {
  // パスワードで元の鍵を確認できるまでは、OSのパスキー作成を始めない。
  const wrap = await prepareDeviceWrap(profile, password);
  if (await deviceRegistered(profile)) throw new Error('Already registered');
  signal.throwIfAborted();
  const salt = random();
  const challenge = random();
  const label = 'TrueFav · ' + crypto.randomUUID().slice(0, 8);
  // RP IDはブラウザの既定値。拡張版とWeb版を分け、プロファイル名を認証器に渡さない。
  const result = verified(
    await navigator.credentials.create({
      signal,
      publicKey: {
        challenge,
        rp: { name: 'TrueFav' },
        user: { id: random(), name: label, displayName: label },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        attestation: 'none',
        timeout: 60000,
        extensions: { prf: { eval: { first: salt } } },
      },
    }),
    challenge,
    true,
  );
  const credential = base64(new Uint8Array(result.rawId));
  const prf = result.getClientExtensionResults().prf;
  if (!credential || result.rawId.byteLength > 1023 || !prf?.enabled) throw new MissingDevicePrf();
  // 作成時にPRFを評価できない機種では、いま作成した資格情報で追加の本人確認を行う。
  const device = prf.results?.first
    ? await wrappingKey(prf.results.first)
    : await authenticate(credential, salt, signal);
  const binding = context(profile, credential);
  const record: DeviceRecord = { version: 1, credential, salt, ...(await wrap(device, binding)) };
  await unwrapDeviceKey(profile, device, binding, record);
  const db = await mainDatabase();
  signal.throwIfAborted();
  const tx = db.transaction('meta', 'readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('meta').add(record, storageKey(profile.id));
  });
}

export async function unlockWithDevice(profile: Descriptor, signal: AbortSignal) {
  const row = await registration(profile);
  if (
    row?.version !== 1 ||
    typeof row.credential !== 'string' ||
    row.credential.length > 1364 ||
    !(row.data instanceof ArrayBuffer) ||
    row.data.byteLength !== 48 ||
    !(row.iv instanceof Uint8Array)
  )
    throw new Error('Invalid device record');
  const device = await authenticate(row.credential, row.salt, signal);
  const key = await unwrapDeviceKey(profile, device, context(profile, row.credential), row);
  // 認証中に別のタブからこの端末の設定を解除した場合も開かない。
  if ((await registration(profile))?.credential !== row.credential)
    throw new Error('Device registration changed');
  signal.throwIfAborted();
  return key;
}
