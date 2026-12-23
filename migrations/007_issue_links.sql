-- Each pair is stored once, with the earlier issue first.
CREATE TABLE IF NOT EXISTS issue_links (
  earlier_issue_id INTEGER NOT NULL,
  later_issue_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (earlier_issue_id, later_issue_id),
  CHECK (earlier_issue_id < later_issue_id),
  FOREIGN KEY (earlier_issue_id) REFERENCES issues(id) ON DELETE CASCADE,
  FOREIGN KEY (later_issue_id) REFERENCES issues(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_issue_links_later_issue_id ON issue_links(later_issue_id);
