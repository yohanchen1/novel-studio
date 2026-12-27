//! 记忆写入：人物、事件、状态变化、关系、认知（信念）。
//!
//! 采用事件溯源：不覆盖“当前状态”，而是追加变化记录；
//! 查询时由 `query` 模块回放重建某一章节的状态。
//! 每一次写入都会在 `revisions` 表留下不可变记录，便于审计与回滚。

use crate::db::{now_iso, sha256_hex};
use crate::model::Entity;
use crate::query::resolve_chunk;
use anyhow::{anyhow, Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

fn entity_id(project_id: &str, kind: &str, name: &str) -> String {
    let key = format!("{project_id}|{kind}|{name}");
    format!("ent_{}", &sha256_hex(key.as_bytes())[..12])
}

fn log_revision(conn: &Connection, project_id: &str, table: &str, row_id: i64, op: &str, payload: &Value) -> Result<()> {
    conn.execute(
        "INSERT INTO revisions(project_id, table_name, row_id, op, payload, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![project_id, table, row_id, op, payload.to_string(), now_iso()],
    )?;
    Ok(())
}

pub fn add_entity(
    conn: &Connection,
    project_id: &str,
    kind: &str,
    name: &str,
    aliases: &[String],
    summary: Option<&str>,
) -> Result<Entity> {
    let name = name.trim();
    if name.is_empty() {
        return Err(anyhow!("人物/实体名不能为空"));
    }
    let id = entity_id(project_id, kind, name);
    let aliases_json = serde_json::to_string(aliases)?;
    conn.execute(
        "INSERT INTO entities(id, project_id, kind, name, aliases, summary, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(project_id, kind, name) DO UPDATE SET
           aliases = excluded.aliases,
           summary = COALESCE(excluded.summary, entities.summary)",
        params![id, project_id, kind, name, aliases_json, summary, now_iso()],
    )?;
    log_revision(conn, project_id, "entities", 0, "upsert", &json!({"id": id, "kind": kind, "name": name, "aliases": aliases}))?;
    get_entity(conn, project_id, &id)
}

pub fn get_entity(conn: &Connection, project_id: &str, id: &str) -> Result<Entity> {
    conn.query_row(
        "SELECT id, kind, name, aliases, summary FROM entities WHERE project_id = ?1 AND id = ?2",
        params![project_id, id],
        |r| {
            let aliases: String = r.get(3)?;
            Ok(Entity {
                id: r.get(0)?,
                kind: r.get(1)?,
                name: r.get(2)?,
                aliases: serde_json::from_str(&aliases).unwrap_or_default(),
                summary: r.get(4)?,
            })
        },
    )
    .with_context(|| format!("未找到实体: {id}"))
}

pub fn list_entities(conn: &Connection, project_id: &str) -> Result<Vec<Entity>> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, name, aliases, summary FROM entities WHERE project_id = ?1 ORDER BY kind, name",
    )?;
    let rows = stmt.query_map([project_id], |r| {
        let aliases: String = r.get(3)?;
        Ok(Entity {
            id: r.get(0)?,
            kind: r.get(1)?,
            name: r.get(2)?,
            aliases: serde_json::from_str(&aliases).unwrap_or_default(),
            summary: r.get(4)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// 按名称或别名解析实体 ID。
pub fn resolve_entity(conn: &Connection, project_id: &str, name: &str) -> Result<Option<String>> {
    let name = name.trim();
    if let Some(id) = conn
        .query_row(
            "SELECT id FROM entities WHERE project_id = ?1 AND name = ?2",
            params![project_id, name],
            |r| r.get::<_, String>(0),
        )
        .optional()?
    {
        return Ok(Some(id));
    }
    let mut stmt = conn.prepare(
        "SELECT id FROM entities
         WHERE project_id = ?1
           AND EXISTS (SELECT 1 FROM json_each(entities.aliases) WHERE json_each.value = ?2)
         ORDER BY id LIMIT 2",
    )?;
    let ids = stmt
        .query_map(params![project_id, name], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    match ids.len() {
        0 => Ok(None),
        1 => Ok(Some(ids[0].clone())),
        _ => Err(anyhow!("别名 {name} 在项目中对应多个实体，请改用正式名称")),
    }
}

fn require_entity(conn: &Connection, project_id: &str, name: &str) -> Result<String> {
    resolve_entity(conn, project_id, name)?.ok_or_else(|| anyhow!("未找到实体: {name}（先执行 entity add）"))
}

fn prev_value(conn: &Connection, project_id: &str, entity_id: &str, field: &str, chapter_no: i64) -> Result<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT new_value FROM state_changes
             WHERE project_id = ?1 AND entity_id = ?2 AND field = ?3 AND status = 'active' AND chapter_no <= ?4
             ORDER BY chapter_no DESC, COALESCE(story_order, chapter_no) DESC, id DESC LIMIT 1",
            params![project_id, entity_id, field, chapter_no],
            |r| r.get::<_, String>(0),
        )
        .optional()?)
}

pub struct EventInput {
    pub chapter_no: Option<i64>,
    pub scene_index: Option<i64>,
    pub story_time: Option<String>,
    pub story_order: Option<f64>,
    pub summary: String,
    pub participants: Vec<String>,
    pub rel_path: Option<String>,
    pub quote: Option<String>,
}

pub fn add_event(conn: &Connection, project_id: &str, input: &EventInput) -> Result<i64> {
    if input.summary.trim().is_empty() {
        return Err(anyhow!("事件摘要不能为空"));
    }
    let evidence = resolve_chunk(
        conn,
        project_id,
        input.rel_path.as_deref(),
        input.chapter_no,
        input.quote.as_deref(),
    )?;
    conn.execute(
        "INSERT INTO events(project_id, chapter_no, scene_index, story_time, story_order, summary,
         evidence_chunk_id, evidence_quote, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
        params![
            project_id,
            input.chapter_no,
            input.scene_index,
            input.story_time,
            input.story_order,
            input.summary.trim(),
            evidence.as_ref().map(|(id, _)| *id),
            input.quote,
            now_iso()
        ],
    )?;
    let event_id = conn.last_insert_rowid();
    for name in &input.participants {
        let entity = require_entity(conn, project_id, name)?;
        conn.execute(
            "INSERT OR IGNORE INTO event_participants(event_id, entity_id) VALUES (?1, ?2)",
            params![event_id, entity],
        )?;
    }
    log_revision(conn, project_id, "events", event_id, "insert", &json!({
        "chapter_no": input.chapter_no,
        "summary": input.summary,
        "participants": input.participants,
        "evidence": evidence.as_ref().map(|(_, rel)| rel.clone()),
    }))?;
    Ok(event_id)
}

pub struct StateInput {
    pub entity: String,
    pub field: String,
    pub new_value: String,
    /// 省略时自动取该章之前最后一次生效的值。
    pub old_value: Option<String>,
    pub event_id: Option<i64>,
    pub chapter_no: i64,
    pub story_order: Option<f64>,
    pub rel_path: Option<String>,
    pub quote: Option<String>,
    pub author_confirmed: bool,
}

pub fn add_state_change(conn: &Connection, project_id: &str, input: &StateInput) -> Result<i64> {
    let entity = require_entity(conn, project_id, &input.entity)?;
    let field = input.field.trim();
    if field.is_empty() {
        return Err(anyhow!("字段名不能为空"));
    }
    let evidence = resolve_chunk(
        conn,
        project_id,
        input.rel_path.as_deref(),
        Some(input.chapter_no),
        input.quote.as_deref(),
    )?;
    let old_value = match &input.old_value {
        Some(v) => Some(v.clone()),
        None => prev_value(conn, project_id, &entity, field, input.chapter_no)?,
    };
    conn.execute(
        "INSERT INTO state_changes(project_id, entity_id, field, old_value, new_value, event_id,
         chapter_no, story_order, evidence_chunk_id, evidence_quote, author_confirmed, status, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'active',?12)",
        params![
            project_id,
            entity,
            field,
            old_value,
            input.new_value,
            input.event_id,
            input.chapter_no,
            input.story_order,
            evidence.as_ref().map(|(id, _)| *id),
            input.quote,
            input.author_confirmed as i64,
            now_iso()
        ],
    )?;
    let id = conn.last_insert_rowid();
    log_revision(conn, project_id, "state_changes", id, "insert", &json!({
        "entity": input.entity,
        "field": field,
        "old": old_value,
        "new": input.new_value,
        "chapter_no": input.chapter_no,
    }))?;
    Ok(id)
}

pub struct RelationInput {
    pub from: String,
    pub to: String,
    pub rel_type: String,
    pub chapter_no: i64,
    pub story_order: Option<f64>,
    pub event_id: Option<i64>,
    pub rel_path: Option<String>,
    pub quote: Option<String>,
    pub author_confirmed: bool,
}

pub fn add_relation(conn: &Connection, project_id: &str, input: &RelationInput) -> Result<i64> {
    let from = require_entity(conn, project_id, &input.from)?;
    let to = require_entity(conn, project_id, &input.to)?;
    if from == to {
        return Err(anyhow!("关系两端不能是同一实体"));
    }
    let evidence = resolve_chunk(
        conn,
        project_id,
        input.rel_path.as_deref(),
        Some(input.chapter_no),
        input.quote.as_deref(),
    )?;
    conn.execute(
        "INSERT INTO relations(project_id, from_entity, to_entity, rel_type, chapter_no, story_order,
         event_id, evidence_chunk_id, evidence_quote, author_confirmed, status, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'active',?11)",
        params![
            project_id,
            from,
            to,
            input.rel_type.trim(),
            input.chapter_no,
            input.story_order,
            input.event_id,
            evidence.as_ref().map(|(id, _)| *id),
            input.quote,
            input.author_confirmed as i64,
            now_iso()
        ],
    )?;
    let id = conn.last_insert_rowid();
    log_revision(conn, project_id, "relations", id, "insert", &json!({
        "from": input.from,
        "to": input.to,
        "rel_type": input.rel_type,
        "chapter_no": input.chapter_no,
    }))?;
    Ok(id)
}

pub struct BeliefInput {
    pub holder: String,
    pub subject: String,
    pub belief: String,
    pub is_true: Option<bool>,
    pub learned_chapter: i64,
    pub story_order: Option<f64>,
    pub rel_path: Option<String>,
    pub quote: Option<String>,
    pub author_confirmed: bool,
}

pub fn add_belief(conn: &Connection, project_id: &str, input: &BeliefInput) -> Result<i64> {
    let holder = require_entity(conn, project_id, &input.holder)?;
    let evidence = resolve_chunk(
        conn,
        project_id,
        input.rel_path.as_deref(),
        Some(input.learned_chapter),
        input.quote.as_deref(),
    )?;
    conn.execute(
        "INSERT INTO beliefs(project_id, holder_entity, subject, belief, is_true, learned_chapter,
         story_order, evidence_chunk_id, evidence_quote, author_confirmed, status, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'active',?11)",
        params![
            project_id,
            holder,
            input.subject.trim(),
            input.belief.trim(),
            input.is_true.map(|b| b as i64),
            input.learned_chapter,
            input.story_order,
            evidence.as_ref().map(|(id, _)| *id),
            input.quote,
            input.author_confirmed as i64,
            now_iso()
        ],
    )?;
    let id = conn.last_insert_rowid();
    log_revision(conn, project_id, "beliefs", id, "insert", &json!({
        "holder": input.holder,
        "subject": input.subject,
        "belief": input.belief,
        "is_true": input.is_true,
        "learned_chapter": input.learned_chapter,
    }))?;
    Ok(id)
}

/// 把一条记忆标记为作废（不物理删除，保留审计轨迹）。
pub fn retire(conn: &Connection, project_id: &str, table: &str, row_id: i64) -> Result<()> {
    let table = match table {
        "state_changes" | "relations" | "beliefs" => table,
        other => return Err(anyhow!("不支持作废的表: {other}")),
    };
    let sql = format!("UPDATE {table} SET status = 'retired' WHERE project_id = ?1 AND id = ?2 AND status = 'active'");
    let n = conn.execute(&sql, params![project_id, row_id])?;
    if n == 0 {
        return Err(anyhow!("{table} 中没有 id={row_id} 的有效记录"));
    }
    log_revision(conn, project_id, table, row_id, "retire", &json!({}))?;
    Ok(())
}

/// 记忆写入对事务的要求：外层可以用 BEGIN/COMMIT 包住多次写入。
pub fn begin(conn: &Connection) -> Result<()> {
    conn.execute_batch("BEGIN IMMEDIATE")?;
    Ok(())
}

pub fn commit(conn: &Connection) -> Result<()> {
    conn.execute_batch("COMMIT")?;
    Ok(())
}

pub fn rollback(conn: &Connection) {
    let _ = conn.execute_batch("ROLLBACK");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db::open_memory, ingest::index_project};
    use std::fs;

    fn seed_project() -> (Connection, String, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("nme_test_{}", crate::db::now_unix_nanos()));
        fs::create_dir_all(dir.join("正文")).unwrap();
        fs::write(
            dir.join("正文").join("第0001章-初见.md"),
            "---\nchapter: 1\ntitle: 初见\n---\n\n# 第一章\n\n甲在雨里第一次见到乙。\n\n---\n\n乙向甲隐瞒了自己的来意。\n",
        )
        .unwrap();
        fs::write(
            dir.join("正文").join("第0002章-裂痕.md"),
            "# 第二章\n\n甲开始怀疑乙。\n",
        )
        .unwrap();
        let mut conn = open_memory().unwrap();
        let project = crate::ingest::add_project(&conn, &dir).unwrap();
        index_project(&mut conn, &project).unwrap();
        let id = project.id.clone();
        (conn, id, dir)
    }

    #[test]
    fn entity_alias_resolution_and_duplicate_guard() {
        let (conn, pid, _dir) = seed_project();
        add_entity(&conn, &pid, "character", "周澄", &["小澄".into(), "甲方".into()], None).unwrap();
        add_entity(&conn, &pid, "character", "苏沐", &["苏博士".into()], None).unwrap();
        assert_eq!(resolve_entity(&conn, &pid, "小澄").unwrap().unwrap(), resolve_entity(&conn, &pid, "周澄").unwrap().unwrap());
        assert!(resolve_entity(&conn, &pid, "路人").unwrap().is_none());
        // 同名同类型幂等
        let a = add_entity(&conn, &pid, "character", "周澄", &[], Some("主角")).unwrap();
        assert_eq!(a.summary.as_deref(), Some("主角"));
        assert_eq!(list_entities(&conn, &pid).unwrap().len(), 2);
    }

    #[test]
    fn state_is_event_sourced_and_time_travelable() {
        let (conn, pid, _dir) = seed_project();
        add_entity(&conn, &pid, "character", "甲", &[], None).unwrap();
        let s1 = StateInput {
            entity: "甲".into(),
            field: "对乙的态度".into(),
            new_value: "信任".into(),
            old_value: None,
            event_id: None,
            chapter_no: 1,
            story_order: None,
            rel_path: Some("正文/第0001章-初见.md".into()),
            quote: Some("甲在雨里第一次见到乙".into()),
            author_confirmed: true,
        };
        add_state_change(&conn, &pid, &s1).unwrap();
        let s2 = StateInput {
            entity: "甲".into(),
            field: "对乙的态度".into(),
            new_value: "怀疑".into(),
            old_value: None,
            event_id: None,
            chapter_no: 2,
            story_order: None,
            rel_path: Some("正文/第0002章-裂痕.md".into()),
            quote: Some("甲开始怀疑乙".into()),
            author_confirmed: false,
        };
        let id2 = add_state_change(&conn, &pid, &s2).unwrap();

        // 自动推导出的 old_value 应等于上一章的值
        let old: String = conn
            .query_row("SELECT old_value FROM state_changes WHERE id = ?1", [id2], |r| r.get(0))
            .unwrap();
        assert_eq!(old, "信任");

        let now = crate::query::entity_state(&conn, &pid, "甲", None).unwrap();
        assert_eq!(now.len(), 1);
        assert_eq!(now[0].value, "怀疑");
        assert_eq!(now[0].since_chapter, 2);

        let at1 = crate::query::entity_state(&conn, &pid, "甲", Some(1)).unwrap();
        assert_eq!(at1[0].value, "信任", "第 1 章时不该看到第 2 章的状态");
        assert!(at1[0].author_confirmed);
    }

    #[test]
    fn fabricated_evidence_is_rejected() {
        let (conn, pid, _dir) = seed_project();
        add_entity(&conn, &pid, "character", "甲", &[], None).unwrap();
        let bad = StateInput {
            entity: "甲".into(),
            field: "位置".into(),
            new_value: "月球".into(),
            old_value: None,
            event_id: None,
            chapter_no: 1,
            story_order: None,
            rel_path: None,
            quote: Some("甲登上了月球".into()),
            author_confirmed: false,
        };
        let err = add_state_change(&conn, &pid, &bad).unwrap_err().to_string();
        assert!(err.contains("证据引文在原文中不存在"), "err={err}");
    }

    #[test]
    fn relations_and_beliefs_are_time_scoped() {
        let (conn, pid, _dir) = seed_project();
        add_entity(&conn, &pid, "character", "甲", &[], None).unwrap();
        add_entity(&conn, &pid, "character", "乙", &[], None).unwrap();
        add_relation(&conn, &pid, &RelationInput {
            from: "甲".into(),
            to: "乙".into(),
            rel_type: "朋友".into(),
            chapter_no: 1,
            story_order: None,
            event_id: None,
            rel_path: None,
            quote: None,
            author_confirmed: true,
        })
        .unwrap();
        add_relation(&conn, &pid, &RelationInput {
            from: "甲".into(),
            to: "乙".into(),
            rel_type: "朋友".into(),
            chapter_no: 2,
            story_order: None,
            event_id: None,
            rel_path: None,
            quote: None,
            author_confirmed: true,
        })
        .unwrap();
        add_relation(&conn, &pid, &RelationInput {
            from: "甲".into(),
            to: "乙".into(),
            rel_type: "敌对".into(),
            chapter_no: 2,
            story_order: None,
            event_id: None,
            rel_path: None,
            quote: None,
            author_confirmed: true,
        })
        .unwrap();

        let r1 = crate::query::relations_at(&conn, &pid, "甲", Some(1)).unwrap();
        assert_eq!(r1.len(), 1);
        assert_eq!(r1[0].rel_type, "朋友");
        let r2 = crate::query::relations_at(&conn, &pid, "甲", None).unwrap();
        let types: Vec<&str> = r2.iter().map(|r| r.rel_type.as_str()).collect();
        assert_eq!(types, vec!["敌对", "朋友"]);

        add_belief(&conn, &pid, &BeliefInput {
            holder: "甲".into(),
            subject: "乙的来意".into(),
            belief: "乙只是路过".into(),
            is_true: Some(false),
            learned_chapter: 1,
            story_order: None,
            rel_path: None,
            quote: None,
            author_confirmed: true,
        })
        .unwrap();
        let b = crate::query::beliefs_at(&conn, &pid, "甲", None).unwrap();
        assert_eq!(b.len(), 1);
        assert_eq!(b[0].is_true, Some(false));
        assert!(crate::query::beliefs_at(&conn, &pid, "甲", Some(0)).unwrap().is_empty());
    }

    #[test]
    fn retire_hides_record_but_keeps_audit() {
        let (conn, pid, _dir) = seed_project();
        add_entity(&conn, &pid, "character", "甲", &[], None).unwrap();
        let id = add_state_change(&conn, &pid, &StateInput {
            entity: "甲".into(),
            field: "身份".into(),
            new_value: "调查员".into(),
            old_value: None,
            event_id: None,
            chapter_no: 1,
            story_order: None,
            rel_path: None,
            quote: None,
            author_confirmed: false,
        })
        .unwrap();
        retire(&conn, &pid, "state_changes", id).unwrap();
        assert!(crate::query::entity_state(&conn, &pid, "甲", None).unwrap().is_empty());
        let ops: Vec<String> = conn
            .query_row(
                "SELECT group_concat(op) FROM revisions WHERE project_id = ?1",
                [&pid],
                |r| r.get::<_, Option<String>>(0),
            )
            .unwrap()
            .unwrap_or_default()
            .split(',')
            .map(|s| s.to_string())
            .collect();
        assert!(ops.contains(&"insert".to_string()) && ops.contains(&"retire".to_string()));
        assert!(retire(&conn, &pid, "state_changes", id).is_err());
    }
}
