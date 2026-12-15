import type { CloudProvider } from '../../lib/cloud-auth';
import { unknownProvider, type CloudAdapter } from './adapter';
import { remoteStorage } from './remotestorage';
import { googleDrive } from './googledrive';
import { dropbox } from './dropbox';

// 同梱する接続先と設定画面での表示順。保存済みの ID が未登録なら接続を止める。
// 先頭のサービスに自動で切り替えると、意図しないアカウントへデータが送られてしまう。
const adapters: { [Id in CloudProvider]?: CloudAdapter<Id> } = {
  remotestorage: remoteStorage,
  googledrive: googleDrive,
  dropbox,
};

export const providerOptions = Object.keys(adapters) as CloudProvider[];

export function isRegisteredProvider(value: unknown): value is CloudProvider {
  return typeof value === 'string' && Object.hasOwn(adapters, value);
}

export function cloudAdapter(provider: CloudProvider): CloudAdapter {
  if (!isRegisteredProvider(provider)) throw unknownProvider();
  const adapter = adapters[provider];
  if (!adapter) throw unknownProvider();
  return adapter;
}
