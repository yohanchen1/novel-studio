//! Keep evidence tied to the same document across incremental indexing and undo.
use anyhow::Result;
use rusqlite::{params, Connection};

// SQL identifiers only come from this constant.
const SOURCES: [(&str, &str); 4] = [
    ("events", "chapter_no"),
    ("relations", "chapter_no"),
    ("state_changes", "chapter_no"),
    ("beliefs", "learned_chapter"),
];

pub fn capture(conn: &Connection, doc: i64) -> Result<()> {
    for (table, _) in SOURCES {
        conn.execute(
            &format!(
                "INSERT OR IGNORE INTO pending_evidence(document_id, source_table, source_id)
                 SELECT ?1, ?2, s.id FROM {table} s
                 JOIN chunks c ON c.id = s.evidence_chunk_id
                 WHERE c.document_id = ?1 AND c.project_id = s.project_id"
            ),
            params![doc, table],
        )?;
    }
    Ok(())
}

pub fn restore(conn: &Connection, doc: i64) -> Result<()> {
    for (table, chapter) in SOURCES {
        conn.execute(
            &format!(
                "UPDATE {table} AS s SET evidence_chunk_id = (
                    SELECT c.id FROM chunks c
                    WHERE c.document_id = ?1 AND c.project_id = s.project_id
                      AND (s.{chapter} IS NULL OR c.chapter_no = s.{chapter})
                      AND (s.evidence_quote IS NULL OR instr(c.text, s.evidence_quote) > 0)
                    ORDER BY c.ordinal LIMIT 1)
                 WHERE s.evidence_chunk_id IS NULL AND s.id IN (
                    SELECT source_id FROM pending_evidence WHERE document_id = ?1 AND source_table = ?2)"
            ),
            params![doc, table],
        )?;
        conn.execute(
            &format!(
                "DELETE FROM pending_evidence WHERE document_id = ?1 AND source_table = ?2
                 AND EXISTS (SELECT 1 FROM {table} s WHERE s.id = source_id AND s.evidence_chunk_id IS NOT NULL)"
            ),
            params![doc, table],
        )?;
    }
    Ok(())
}
