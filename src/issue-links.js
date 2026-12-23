const { db, nowIso } = require('./db');

const MAX_SUGGESTIONS = 500;
const LABEL_LENGTH = 80;
const NUMBER_LIST = /^#?\d{1,15}(?:[\s,;&]+#?\d{1,15})*$/;
// What choosing a suggestion puts in the box: "#11 · Left mic cuts out".
const SUGGESTION = /^#(\d{1,15}) ·/;

// Issues from before titles existed are described by the start of their text instead.
function issueLabel(issue) {
  const text = String(issue.title || issue.search_text || '').replace(/\s+/g, ' ').trim();
  return text.length > LABEL_LENGTH ? `${text.slice(0, LABEL_LENGTH - 1).trimEnd()}…` : text;
}

function orderedPair(firstId, secondId) {
  return [Math.min(firstId, secondId), Math.max(firstId, secondId)];
}

// Maps each issue to the issues it is linked to, oldest first. "earlier" marks the ones logged before it.
function getLinksForIssues(issueIds) {
  const grouped = new Map(issueIds.map((id) => [id, []]));
  if (issueIds.length === 0) {
    return grouped;
  }

  const placeholders = issueIds.map(() => '?').join(',');
  const rows = db
    .prepare(`
      SELECT l.later_issue_id AS owner_id, 1 AS earlier, i.id, i.title, i.search_text, i.status
      FROM issue_links l
      JOIN issues i ON i.id = l.earlier_issue_id
      WHERE l.later_issue_id IN (${placeholders})
      UNION ALL
      SELECT l.earlier_issue_id AS owner_id, 0 AS earlier, i.id, i.title, i.search_text, i.status
      FROM issue_links l
      JOIN issues i ON i.id = l.later_issue_id
      WHERE l.earlier_issue_id IN (${placeholders})
      ORDER BY id
    `)
    .all(...issueIds, ...issueIds);

  for (const row of rows) {
    grouped.get(row.owner_id).push({
      id: row.id,
      label: issueLabel(row),
      status: row.status,
      earlier: row.earlier === 1
    });
  }
  return grouped;
}

function getIssueLinks(issueId) {
  return getLinksForIssues([issueId]).get(issueId);
}

function getLinkSuggestions(exceptId = 0) {
  return db
    .prepare(`
      SELECT id, title, substr(search_text, 1, 200) AS search_text
      FROM issues
      WHERE id != ?
      ORDER BY id DESC
      LIMIT ?
    `)
    .all(exceptId, MAX_SUGGESTIONS)
    .map((issue) => `#${issue.id} · ${issueLabel(issue)}`);
}

// Accepts a chosen suggestion or typed numbers such as "11", "#11" or "#11, #15".
function parseLinkInput(value, issueId = 0) {
  const text = String(value || '').trim();
  if (!text) {
    return { ids: [], error: '' };
  }

  const suggestion = text.match(SUGGESTION);
  if (!suggestion && !NUMBER_LIST.test(text)) {
    return { ids: [], error: 'To link an issue, choose it from the list or type its number, such as #11.' };
  }

  const ids = [...new Set((suggestion ? [suggestion[1]] : text.match(/\d+/g)).map(Number))];
  if (ids.includes(issueId)) {
    return { ids: [], error: 'An issue cannot be linked to itself.' };
  }
  const exists = db.prepare('SELECT 1 FROM issues WHERE id = ?');
  const missing = ids.find((id) => !exists.get(id));
  if (missing !== undefined) {
    return { ids: [], error: `There is no issue #${missing} to link to.` };
  }
  return { ids, error: '' };
}

function saveIssueLinks(issueId, addIds, removeIds = []) {
  const remove = db.prepare('DELETE FROM issue_links WHERE earlier_issue_id = ? AND later_issue_id = ?');
  for (const id of removeIds) {
    remove.run(...orderedPair(issueId, id));
  }
  const insert = db.prepare('INSERT OR IGNORE INTO issue_links (earlier_issue_id, later_issue_id, created_at) VALUES (?, ?, ?)');
  for (const id of addIds) {
    insert.run(...orderedPair(issueId, id), nowIso());
  }
}

// Backups from before links existed have no table to read.
function exportIssueLinks(database = db) {
  const exists = database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'issue_links'").get();
  return exists
    ? database.prepare(`
        SELECT earlier_issue_id, later_issue_id, created_at
        FROM issue_links
        ORDER BY earlier_issue_id, later_issue_id
      `).all()
    : [];
}

// Runs after the issues are restored; links to issues that are not in the backup are skipped.
function restoreIssueLinks(records) {
  const issueIds = new Set(db.prepare('SELECT id FROM issues').all().map((issue) => issue.id));
  const insert = db.prepare('INSERT OR IGNORE INTO issue_links (earlier_issue_id, later_issue_id, created_at) VALUES (?, ?, ?)');
  for (const link of Array.isArray(records) ? records : []) {
    const [earlierId, laterId] = orderedPair(Number(link && link.earlier_issue_id), Number(link && link.later_issue_id));
    if (earlierId !== laterId && issueIds.has(earlierId) && issueIds.has(laterId)) {
      insert.run(earlierId, laterId, String(link.created_at || nowIso()));
    }
  }
}

module.exports = {
  getLinksForIssues,
  getIssueLinks,
  getLinkSuggestions,
  parseLinkInput,
  saveIssueLinks,
  exportIssueLinks,
  restoreIssueLinks
};
