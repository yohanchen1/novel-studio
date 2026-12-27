//! 存储层：SQLite（WAL）建表、schema 版本与通用小工具。
//!
//! 权威数据是 Markdown 原稿；本库只保存可重建的派生索引与作者/AI 显式写入的记忆事实。

use anyhow::{bail, Context, Result};
use rusqlite::{Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub const SCHEMA_VERSION: i64 = 1;

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    root_path  TEXT NOT NULL UNIQUE,
    status     TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
    id           INTEGER PRIMARY KEY,
    project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    rel_path     TEXT NOT NULL,
    doc_type     TEXT NOT NULL,
    chapter_no   INTEGER,
    title        TEXT,
    content_hash TEXT NOT NULL,
    body         TEXT NOT NULL,
    char_len     INTEGER NOT NULL,
    line_offset  INTEGER NOT NULL DEFAULT 0,
    mtime_unix   INTEGER NOT NULL,
    indexed_at   TEXT NOT NULL,
    UNIQUE(project_id, rel_path)
);
CREATE INDEX IF NOT EXISTS idx_documents_project ON documents(project_id, doc_type, chapter_no);

CREATE TABLE IF NOT EXISTS chunks (
    id          INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    ordinal     INTEGER NOT NULL,
    kind        TEXT NOT NULL,
    scene_index INTEGER NOT NULL,
    chapter_no  INTEGER,
    line_start  INTEGER NOT NULL,
    line_end    INTEGER NOT NULL,
    char_start  INTEGER NOT NULL,
    char_end    INTEGER NOT NULL,
    text        TEXT NOT NULL,
    UNIQUE(document_id, ordinal)
);
CREATE INDEX IF NOT EXISTS idx_chunks_project ON chunks(project_id, chapter_no);
CREATE INDEX IF NOT EXISTS idx_chunks_span ON chunks(document_id, char_start);

-- Remember the original document while an edit temporarily removes a quotation.
CREATE TABLE IF NOT EXISTS pending_evidence (
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    source_table TEXT NOT NULL,
    source_id INTEGER NOT NULL,
    PRIMARY KEY(document_id, source_table, source_id)
);

CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
    seg,
    chunk_id UNINDEXED,
    project_id UNINDEXED,
    chapter_no UNINDEXED
);

CREATE TABLE IF NOT EXISTS entities (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL,
    name        TEXT NOT NULL,
    aliases     TEXT NOT NULL DEFAULT '[]',
    summary     TEXT,
    created_at  TEXT NOT NULL,
    UNIQUE(project_id, kind, name)
);

CREATE TABLE IF NOT EXISTS events (
    id                INTEGER PRIMARY KEY,
    project_id        TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    chapter_no        INTEGER,
    scene_index       INTEGER,
    story_time        TEXT,
    story_order       REAL,
    summary           TEXT NOT NULL,
    evidence_chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
    evidence_quote    TEXT,
    created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_project ON events(project_id, chapter_no);

CREATE TABLE IF NOT EXISTS event_participants (
    event_id  INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    PRIMARY KEY (event_id, entity_id)
);

CREATE TABLE IF NOT EXISTS state_changes (
    id                INTEGER PRIMARY KEY,
    project_id        TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    entity_id         TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    field             TEXT NOT NULL,
    old_value         TEXT,
    new_value         TEXT NOT NULL,
    event_id          INTEGER REFERENCES events(id) ON DELETE SET NULL,
    chapter_no        INTEGER NOT NULL,
    story_order       REAL,
    evidence_chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
    evidence_quote    TEXT,
    author_confirmed  INTEGER NOT NULL DEFAULT 0,
    status            TEXT NOT NULL DEFAULT 'active',
    created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_state_entity ON state_changes(project_id, entity_id, chapter_no);

CREATE TABLE IF NOT EXISTS relations (
    id                INTEGER PRIMARY KEY,
    project_id        TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    from_entity       TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    to_entity         TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    rel_type          TEXT NOT NULL,
    chapter_no        INTEGER NOT NULL,
    story_order       REAL,
    event_id          INTEGER REFERENCES events(id) ON DELETE SET NULL,
    evidence_chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
    evidence_quote    TEXT,
    author_confirmed  INTEGER NOT NULL DEFAULT 0,
    status            TEXT NOT NULL DEFAULT 'active',
    created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_relations_from ON relations(project_id, from_entity, chapter_no);

CREATE TABLE IF NOT EXISTS beliefs (
    id                INTEGER PRIMARY KEY,
    project_id        TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    holder_entity     TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    subject           TEXT NOT NULL,
    belief            TEXT NOT NULL,
    is_true           INTEGER,
    learned_chapter   INTEGER NOT NULL,
    story_order       REAL,
    evidence_chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
    evidence_quote    TEXT,
    author_confirmed  INTEGER NOT NULL DEFAULT 0,
    status            TEXT NOT NULL DEFAULT 'active',
    created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_beliefs_holder ON beliefs(project_id, holder_entity, learned_chapter);

CREATE TABLE IF NOT EXISTS revisions (
    id         INTEGER PRIMARY KEY,
    project_id TEXT NOT NULL,
    table_name TEXT NOT NULL,
    row_id     INTEGER NOT NULL,
    op         TEXT NOT NULL,
    payload    TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"#;

/// 打开（必要时创建）数据库并完成初始化。
pub fn open_db(path: &Path) -> Result<Connection> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .with_context(|| format!("创建目录失败: {}", parent.display()))?;
        }
    }
    let conn = Connection::open(path)
        .with_context(|| format!("打开数据库失败: {}", path.display()))?;
    init(conn)
}

/// 内存库，供测试与基准使用。
pub fn open_memory() -> Result<Connection> {
    init(Connection::open_in_memory()?)
}

fn init(conn: Connection) -> Result<Connection> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;",
    )?;
    conn.execute_batch(SCHEMA).context("建表失败")?;
    let version: Option<String> = conn
        .query_row("SELECT value FROM meta WHERE key = 'schema_version'", [], |r| r.get(0))
        .optional()?;
    match version {
        None => {
            conn.execute(
                "INSERT INTO meta(key, value) VALUES ('schema_version', ?1)",
                [SCHEMA_VERSION.to_string()],
            )?;
        }
        Some(v) if v == SCHEMA_VERSION.to_string() => {}
        Some(v) => bail!("数据库 schema 版本 {v} 与引擎支持的 {SCHEMA_VERSION} 不一致"),
    }
    Ok(conn)
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    hex(&h.finalize())
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn now_unix_nanos() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

/// UTC 时间，ISO 8601（秒级）。不引入日期库。
pub fn now_iso() -> String {
    let secs = now_unix();
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_time_matches_known_instants() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(19_723), (2024, 1, 1));
        assert_eq!(civil_from_days(20_454), (2026, 1, 1));
    }

    #[test]
    fn schema_is_created_and_versioned() {
        let conn = open_memory().unwrap();
        let v: String = conn
            .query_row("SELECT value FROM meta WHERE key='schema_version'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(v, SCHEMA_VERSION.to_string());
        let n: i64 = conn
            .query_row("SELECT count(*) FROM sqlite_master WHERE name='chunks_fts'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1);
    }
}
