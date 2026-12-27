//! 检索与时序重建：硬性条件先过滤，排序其次。
//!
//! - `search` / `grep`：按项目隔离的分词检索（BM25）与精确子串检索；
//! - `entity_state` / `relations_at` / `beliefs_at`：回放事件溯源，重建“截至第 N 章”的状态；
//! - `passage`：按文件 + 行号回读原文，作为证据；
//! - `resolve_chunk`：把引文绑定到真实原文 chunk，引文不存在则报错。

use crate::memory::resolve_entity;
use crate::model::{Belief, Event, Hit, Relation, StateItem};
use crate::segment::{fts_query, MatchMode};
use anyhow::{anyhow, bail, Result};
use rusqlite::{params, Connection, OptionalExtension, ToSql};
use serde_json::{json, Value};

#[derive(Debug, Clone, Default)]
pub struct SearchFilter {
    pub chapter_min: Option<i64>,
    pub chapter_max: Option<i64>,
    pub doc_types: Vec<String>,
    pub limit: usize,
}

impl SearchFilter {
    pub fn new(limit: usize) -> Self {
        Self {
            limit: limit.clamp(1, 500),
            ..Default::default()
        }
    }
    fn limit(&self) -> i64 {
        if self.limit == 0 {
            20
        } else {
            self.limit.clamp(1, 500) as i64
        }
    }
}

/// 追加硬性过滤条件。约定：`?1` 是主条件（查询串或项目 ID），`?2` 是项目 ID 或 needle，
/// 过滤器从 `?3` 起按顺序编号，limit 永远是最后一个参数。
fn filter_sql(f: &SearchFilter, from: usize) -> (String, usize) {
    let mut sql = String::new();
    let mut idx = from;
    if f.chapter_min.is_some() {
        sql.push_str(&format!(" AND c.chapter_no IS NOT NULL AND c.chapter_no >= ?{idx}"));
        idx += 1;
    }
    if f.chapter_max.is_some() {
        sql.push_str(&format!(" AND c.chapter_no IS NOT NULL AND c.chapter_no <= ?{idx}"));
        idx += 1;
    }
    if !f.doc_types.is_empty() {
        let placeholders = (idx..idx + f.doc_types.len())
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(",");
        sql.push_str(&format!(" AND d.doc_type IN ({placeholders})"));
        idx += f.doc_types.len();
    }
    (sql, idx)
}

fn bind_filters(stmt: &mut rusqlite::Statement<'_>, f: &SearchFilter, mut idx: usize) -> Result<()> {
    if let Some(v) = f.chapter_min {
        stmt.raw_bind_parameter(idx, v)?;
        idx += 1;
    }
    if let Some(v) = f.chapter_max {
        stmt.raw_bind_parameter(idx, v)?;
        idx += 1;
    }
    for t in &f.doc_types {
        stmt.raw_bind_parameter(idx, t.as_str())?;
        idx += 1;
    }
    stmt.raw_bind_parameter(idx, f.limit())?;
    Ok(())
}

const HIT_COLS: &str = "c.id, d.rel_path, d.doc_type, c.chapter_no, c.scene_index, c.line_start, c.line_end, c.char_start, c.text";

fn row_to_hit(r: &rusqlite::Row<'_>, score: f64) -> rusqlite::Result<Hit> {
    Ok(Hit {
        chunk_id: r.get(0)?,
        rel_path: r.get(1)?,
        doc_type: r.get(2)?,
        chapter_no: r.get(3)?,
        scene_index: r.get(4)?,
        line_start: r.get(5)?,
        line_end: r.get(6)?,
        char_start: r.get(7)?,
        score,
        text: r.get(8)?,
    })
}

/// 分词检索（BM25 排序）。项目、章节范围、文档类型等硬性条件先在 SQL 层过滤。
pub fn search(
    conn: &Connection,
    project_id: &str,
    text: &str,
    mode: MatchMode,
    f: &SearchFilter,
) -> Result<Vec<Hit>> {
    let Some(q) = fts_query(text, mode) else {
        return Ok(Vec::new());
    };
    let (filters, next) = filter_sql(f, 3);
    let sql = format!(
        "SELECT {HIT_COLS}, bm25(chunks_fts) AS rank
         FROM chunks_fts
         JOIN chunks c ON c.id = chunks_fts.chunk_id
         JOIN documents d ON d.id = c.document_id
         WHERE chunks_fts MATCH ?1 AND chunks_fts.project_id = ?2{filters}
         ORDER BY rank LIMIT ?{next}"
    );
    let mut stmt = conn.prepare(&sql)?;
    stmt.raw_bind_parameter(1, q.as_str())?;
    stmt.raw_bind_parameter(2, project_id)?;
    bind_filters(&mut stmt, f, 3)?;
    let rows = stmt.raw_query().mapped(|r| {
        let rank: f64 = r.get(9)?;
        row_to_hit(r, -rank)
    });
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// 精确子串检索（区分大小写、逐字匹配），用于核对台词、术语与原文证据。
pub fn grep(conn: &Connection, project_id: &str, needle: &str, f: &SearchFilter) -> Result<Vec<Hit>> {
    if needle.trim().is_empty() {
        return Ok(Vec::new());
    }
    let (filters, next) = filter_sql(f, 3);
    let sql = format!(
        "SELECT {HIT_COLS}
         FROM chunks c
         JOIN documents d ON d.id = c.document_id
         WHERE c.project_id = ?1 AND instr(c.text, ?2) > 0{filters}
         ORDER BY d.doc_type, c.chapter_no, c.char_start LIMIT ?{next}"
    );
    let mut stmt = conn.prepare(&sql)?;
    stmt.raw_bind_parameter(1, project_id)?;
    stmt.raw_bind_parameter(2, needle)?;
    bind_filters(&mut stmt, f, 3)?;
    let rows = stmt.raw_query().mapped(|r| row_to_hit(r, 1.0));
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// 重建某人物“截至第 at 章”的状态：每个字段取该章之前最后一次生效的状态变化。
pub fn entity_state(conn: &Connection, project_id: &str, name: &str, at: Option<i64>) -> Result<Vec<StateItem>> {
    let entity = resolve_entity(conn, project_id, name)?.ok_or_else(|| anyhow!("未找到人物: {name}"))?;
    let at = at.unwrap_or(i64::MAX);
    let mut stmt = conn.prepare(
        "WITH ranked AS (
           SELECT sc.field, sc.new_value, sc.chapter_no, sc.author_confirmed, d.rel_path, sc.evidence_quote,
                  ROW_NUMBER() OVER (PARTITION BY sc.field
                     ORDER BY sc.chapter_no DESC, COALESCE(sc.story_order, sc.chapter_no) DESC, sc.id DESC) AS rn
           FROM state_changes sc
           LEFT JOIN chunks c ON c.id = sc.evidence_chunk_id
           LEFT JOIN documents d ON d.id = c.document_id
           WHERE sc.project_id = ?1 AND sc.entity_id = ?2 AND sc.status = 'active' AND sc.chapter_no <= ?3
         )
         SELECT field, new_value, chapter_no, author_confirmed, rel_path, evidence_quote
         FROM ranked WHERE rn = 1 ORDER BY field",
    )?;
    let rows = stmt.query_map(params![project_id, entity, at], |r| {
        Ok(StateItem {
            field: r.get(0)?,
            value: r.get(1)?,
            since_chapter: r.get(2)?,
            author_confirmed: r.get::<_, i64>(3)? != 0,
            rel_path: r.get(4)?,
            evidence_quote: r.get(5)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// 某人物“截至第 at 章”仍然成立的关系（同一对人物同一类型取最后一次事件）。
pub fn relations_at(conn: &Connection, project_id: &str, name: &str, at: Option<i64>) -> Result<Vec<Relation>> {
    let entity = resolve_entity(conn, project_id, name)?.ok_or_else(|| anyhow!("未找到人物: {name}"))?;
    let at = at.unwrap_or(i64::MAX);
    let mut stmt = conn.prepare(
        "WITH ranked AS (
           SELECT r.from_entity, r.to_entity, r.rel_type, r.chapter_no, r.author_confirmed,
                  d.rel_path, r.evidence_quote,
                  ROW_NUMBER() OVER (PARTITION BY r.from_entity, r.to_entity, r.rel_type
                     ORDER BY r.chapter_no DESC, COALESCE(r.story_order, r.chapter_no) DESC, r.id DESC) AS rn
           FROM relations r
           LEFT JOIN chunks c ON c.id = r.evidence_chunk_id
           LEFT JOIN documents d ON d.id = c.document_id
           WHERE r.project_id = ?1 AND (r.from_entity = ?2 OR r.to_entity = ?2)
             AND r.status = 'active' AND r.chapter_no <= ?3
         )
         SELECT ef.name, et.name, rel_type, chapter_no, author_confirmed, rel_path, evidence_quote
         FROM ranked
         JOIN entities ef ON ef.id = ranked.from_entity
         JOIN entities et ON et.id = ranked.to_entity
         WHERE rn = 1 ORDER BY chapter_no, rel_type",
    )?;
    let rows = stmt.query_map(params![project_id, entity, at], |r| {
        Ok(Relation {
            from_name: r.get(0)?,
            to_name: r.get(1)?,
            rel_type: r.get(2)?,
            chapter_no: r.get(3)?,
            author_confirmed: r.get::<_, i64>(4)? != 0,
            rel_path: r.get(5)?,
            evidence_quote: r.get(6)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// 某角色“截至第 at 章”持有的信念（同一对象取最后获知的一条）。
pub fn beliefs_at(conn: &Connection, project_id: &str, name: &str, at: Option<i64>) -> Result<Vec<Belief>> {
    let entity = resolve_entity(conn, project_id, name)?.ok_or_else(|| anyhow!("未找到角色: {name}"))?;
    let at = at.unwrap_or(i64::MAX);
    let mut stmt = conn.prepare(
        "WITH ranked AS (
           SELECT b.subject, b.belief, b.is_true, b.learned_chapter, b.author_confirmed,
                  d.rel_path, b.evidence_quote,
                  ROW_NUMBER() OVER (PARTITION BY b.subject
                     ORDER BY b.learned_chapter DESC, COALESCE(b.story_order, b.learned_chapter) DESC, b.id DESC) AS rn
           FROM beliefs b
           LEFT JOIN chunks c ON c.id = b.evidence_chunk_id
           LEFT JOIN documents d ON d.id = c.document_id
           WHERE b.project_id = ?1 AND b.holder_entity = ?2 AND b.status = 'active' AND b.learned_chapter <= ?3
         )
         SELECT ?4, subject, belief, is_true, learned_chapter, author_confirmed, rel_path, evidence_quote
         FROM ranked WHERE rn = 1 ORDER BY subject",
    )?;
    let rows = stmt.query_map(params![project_id, entity, at, name], |r| {
        Ok(Belief {
            holder: r.get(0)?,
            subject: r.get(1)?,
            belief: r.get(2)?,
            is_true: r.get::<_, Option<i64>>(3)?.map(|v| v != 0),
            learned_chapter: r.get(4)?,
            author_confirmed: r.get::<_, i64>(5)? != 0,
            rel_path: r.get(6)?,
            evidence_quote: r.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// 事件时间线（按章节、剧情顺序排序）。
pub fn events(conn: &Connection, project_id: &str, limit: usize) -> Result<Vec<Event>> {
    events_between(conn, project_id, None, None, limit)
}

pub fn events_between(
    conn: &Connection,
    project_id: &str,
    start: Option<i64>,
    at: Option<i64>,
    limit: usize,
) -> Result<Vec<Event>> {
    let mut stmt = conn.prepare(
        "SELECT e.id, e.chapter_no, e.scene_index, e.story_time, e.story_order, e.summary,
                d.rel_path, e.evidence_quote
         FROM events e
         LEFT JOIN chunks c ON c.id = e.evidence_chunk_id
         LEFT JOIN documents d ON d.id = c.document_id
         WHERE e.project_id = ?1
           AND (?3 IS NULL OR e.chapter_no >= ?3)
           AND (?4 IS NULL OR e.chapter_no <= ?4)
         ORDER BY COALESCE(e.chapter_no, 1 << 30), COALESCE(e.story_order, e.chapter_no), e.id
         LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![project_id, limit.clamp(1, 1000) as i64, start, at], |r| {
        Ok(Event {
            id: r.get(0)?,
            chapter_no: r.get(1)?,
            scene_index: r.get(2)?,
            story_time: r.get(3)?,
            story_order: r.get(4)?,
            summary: r.get(5)?,
            participants: Vec::new(),
            rel_path: r.get(6)?,
            evidence_quote: r.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        let mut ev = row?;
        let mut ps = conn.prepare(
            "SELECT e.name FROM event_participants ep JOIN entities e ON e.id = ep.entity_id
             WHERE ep.event_id = ?1 ORDER BY e.name",
        )?;
        ev.participants = ps
            .query_map([ev.id], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        out.push(ev);
    }
    Ok(out)
}

/// 按文件与行号回读原文（1 起始，含首尾）。行号是文件行号（含 frontmatter），
/// 与 chunk 的 line_start / line_end 口径一致，可直接用于编辑器跳转。
pub fn passage(conn: &Connection, project_id: &str, rel_path: &str, line_start: i64, line_end: i64) -> Result<String> {
    if line_start < 1 || line_end < line_start {
        bail!("行号范围非法: {line_start}..{line_end}");
    }
    let (body, offset): (String, i64) = conn
        .query_row(
            "SELECT body, line_offset FROM documents WHERE project_id = ?1 AND rel_path = ?2",
            params![project_id, rel_path],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or_else(|| anyhow!("未找到文档: {rel_path}"))?;
    let mut out = Vec::new();
    for (i, line) in body.split('\n').enumerate() {
        let n = i as i64 + 1 + offset;
        if n >= line_start && n <= line_end {
            out.push(line.to_string());
        }
        if n > line_end {
            break;
        }
    }
    Ok(out.join("\n"))
}

/// 把引文绑定到真实原文 chunk；引文必须真实存在，否则报错。
/// 返回 (chunk_id, 命中的 rel_path)。
pub fn resolve_chunk(
    conn: &Connection,
    project_id: &str,
    rel_path: Option<&str>,
    chapter_no: Option<i64>,
    quote: Option<&str>,
) -> Result<Option<(i64, String)>> {
    if quote.is_none() && rel_path.is_none() {
        return Ok(None);
    }
    let mut stmt = conn.prepare(
        "SELECT c.id, d.rel_path, c.text FROM chunks c
         JOIN documents d ON d.id = c.document_id
         WHERE c.project_id = ?1 AND (?2 IS NULL OR d.rel_path = ?2)
           AND (?3 IS NULL OR c.chapter_no = ?3)
         ORDER BY d.rel_path, c.ordinal",
    )?;
    let rows = stmt.query_map(params![project_id, rel_path, chapter_no], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
    })?;
    let mut first: Option<(i64, String)> = None;
    for row in rows {
        let (id, rel, text) = row?;
        match quote {
            Some(q) => {
                if text.contains(q) {
                    return Ok(Some((id, rel)));
                }
            }
            None => {
                if first.is_none() {
                    first = Some((id, rel));
                }
            }
        }
    }
    if let Some(q) = quote {
        bail!(
            "证据引文在原文中不存在（project={project_id}, rel_path={rel_path:?}, chapter={chapter_no:?}）: {q}"
        );
    }
    Ok(first)
}

/// One consistent read for the whole studio. Untimed biographies may contain spoilers.
pub fn snapshot(conn: &Connection, project: &str, at: Option<i64>) -> Result<Value> {
    let mut entities = Vec::new();
    let mut per = serde_json::Map::new();
    let events = events_between(conn, project, None, at, 1000)?;
    for mut entity in crate::memory::list_entities(conn, project)? {
        let states = entity_state(conn, project, &entity.name, at)?;
        let relations = relations_at(conn, project, &entity.name, at)?;
        let beliefs = beliefs_at(conn, project, &entity.name, at)?;
        if at.is_some() {
            if states.is_empty() && relations.is_empty() && beliefs.is_empty()
                && !events.iter().any(|event| event.participants.contains(&entity.name)) {
                continue;
            }
            entity.summary = None;
            entity.aliases.clear();
        }
        per.insert(entity.id.clone(), json!({
            "states": states, "relations": relations, "beliefs": beliefs,
        }));
        entities.push(entity);
    }
    Ok(json!({"entities": entities, "events": events, "per": per, "at": at}))
}

pub fn project_stats(conn: &Connection, project_id: &str) -> Result<Value> {
    let count = |sql: &str, args: &[&dyn ToSql]| -> Result<i64> {
        Ok(conn.query_row(sql, args, |r| r.get(0))?)
    };
    let p: &dyn ToSql = &project_id;
    Ok(json!({
        "documents": count("SELECT count(*) FROM documents WHERE project_id = ?1", &[p])?,
        "chapters": count("SELECT count(*) FROM documents WHERE project_id = ?1 AND doc_type = 'chapter'", &[p])?,
        "chapter_chars": count("SELECT COALESCE(sum(char_len), 0) FROM documents WHERE project_id = ?1 AND doc_type = 'chapter'", &[p])?,
        "chunks": count("SELECT count(*) FROM chunks WHERE project_id = ?1", &[p])?,
        "entities": count("SELECT count(*) FROM entities WHERE project_id = ?1", &[p])?,
        "events": count("SELECT count(*) FROM events WHERE project_id = ?1", &[p])?,
        "state_changes": count("SELECT count(*) FROM state_changes WHERE project_id = ?1", &[p])?,
        "relations": count("SELECT count(*) FROM relations WHERE project_id = ?1", &[p])?,
        "beliefs": count("SELECT count(*) FROM beliefs WHERE project_id = ?1", &[p])?,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_placeholders_are_numbered_in_order() {
        let f = SearchFilter {
            chapter_min: Some(3),
            chapter_max: Some(9),
            doc_types: vec!["chapter".into(), "setting".into()],
            limit: 5,
        };
        let (sql, next) = filter_sql(&f, 3);
        assert!(sql.contains("c.chapter_no >= ?3"));
        assert!(sql.contains("c.chapter_no <= ?4"));
        assert!(sql.contains("d.doc_type IN (?5,?6)"));
        assert_eq!(next, 7);
    }

    #[test]
    fn empty_filter_only_binds_limit() {
        let (sql, next) = filter_sql(&SearchFilter::new(10), 3);
        assert!(sql.is_empty());
        assert_eq!(next, 3);
    }
}
