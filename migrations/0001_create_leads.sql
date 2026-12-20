CREATE TABLE leads (
  id            TEXT PRIMARY KEY,
  client        TEXT    NOT NULL,
  status        TEXT    NOT NULL,           -- received | processing | classified | replied | awaiting_approval | sending | not_replied | spam | failed
  attempts      INTEGER NOT NULL DEFAULT 0,
  attempt_at    INTEGER,                    -- when processing last started

  -- pipeline timestamps (ms since epoch), drive the dashboard timeline
  received_at   INTEGER NOT NULL,
  classified_at INTEGER,
  replied_at    INTEGER,
  alerted_at    INTEGER,

  -- what the customer sent
  name TEXT, email TEXT, phone TEXT, address TEXT, message TEXT, source TEXT,

  -- what Claude returned
  category TEXT, urgency INTEGER, problem TEXT, summary TEXT, language TEXT,
  reply_subject TEXT, reply_text TEXT,

  -- outcome
  reply_status TEXT,
  alert_status TEXT,
  error        TEXT
);

CREATE INDEX leads_by_client ON leads (client, received_at DESC);
CREATE INDEX leads_by_status ON leads (status, received_at);
