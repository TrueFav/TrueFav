import type { WriteOp } from './mcp-request';

// チェックはクラウドだけの許可。PCの受信ファイルや書き込みの形式には追加しない。
export type RemotePermission = WriteOp | 'check';
export const remotePermissions: readonly RemotePermission[] = [
  'note',
  'append',
  'check',
  'replace',
  'bookmark',
  'tags',
];

export function allowsRemoteOperation(allowed: readonly RemotePermission[], op: RemotePermission) {
  return allowed.includes(op) || (op === 'check' && allowed.includes('replace'));
}

// チェックの変更も転送時は replace。受信してから、保存直前の本文と全差分を照合する。
// これは候補の抽出に限り、本文を置き換える許可としては使わない。
export function acceptsRemoteDelivery(allowed: readonly RemotePermission[], op: WriteOp) {
  return allowed.includes(op) || (op === 'replace' && allowed.includes('check'));
}
