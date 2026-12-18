-- 既存の接続は、共有済みの検索データも含め従来の7日を維持する。
ALTER TABLE connections ADD COLUMN share_days INTEGER NOT NULL DEFAULT 7 CHECK (share_days IN (7, 30, 90));
