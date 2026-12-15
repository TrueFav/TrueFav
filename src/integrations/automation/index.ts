import { automaticBackups } from './backups';
import type { Automations } from './contract';
import { mcpUpdates } from './mcp';

// 外す機能はここで import と登録行を削除する。履歴の復元や共有停止は本体に残る。
export const automations: Automations = {
  backups: automaticBackups,
  mcp: mcpUpdates,
};
