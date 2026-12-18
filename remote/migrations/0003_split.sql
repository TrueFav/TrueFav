-- 分割番号、転送中の索引・専用ファイルのIDと検証条件の照合値のみを保存する。
ALTER TABLE connections ADD COLUMN pending_digest TEXT;
ALTER TABLE connections ADD COLUMN part_mask INTEGER NOT NULL DEFAULT 0;
ALTER TABLE connections ADD COLUMN part_owners TEXT NOT NULL DEFAULT '{}';
ALTER TABLE connections ADD COLUMN part_checks TEXT NOT NULL DEFAULT '{}';
ALTER TABLE connections ADD COLUMN reuse_mask INTEGER NOT NULL DEFAULT 0;
-- 旧接続の索引は次の更新でIDを確定する。新規接続では初回から既存の同名ファイルを拒否。
ALTER TABLE connections ADD COLUMN snapshot_owner TEXT;
