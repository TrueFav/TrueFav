-- 認証状態と更新の照合情報だけを保持。カードと受信箱の内容は利用者のクラウドに置く。
CREATE TABLE connections (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'dropbox')),
  encrypted TEXT NOT NULL,
  pair TEXT UNIQUE,
  challenge TEXT,
  pair_until INTEGER,
  publisher TEXT UNIQUE,
  invite TEXT UNIQUE,
  invite_until INTEGER,
  upload TEXT,
  digest TEXT,
  published INTEGER NOT NULL DEFAULT 0,
  active_until INTEGER NOT NULL
);
CREATE INDEX expiry ON connections(active_until);
