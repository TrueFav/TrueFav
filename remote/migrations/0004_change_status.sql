-- 認可ごとの受付結果だけを保持する。本文、カードID、認証トークンは記録しない。
CREATE TABLE change_status (
  connection TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  audience TEXT NOT NULL,
  op TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  retry_key TEXT,
  status TEXT NOT NULL CHECK (status IN ('saving', 'queued', 'review', 'applied', 'dismissed', 'unknown')),
  reason TEXT,
  created INTEGER NOT NULL,
  PRIMARY KEY (connection, request_id)
);
CREATE INDEX change_recent ON change_status(connection, created);
CREATE INDEX change_expiry ON change_status(created);
