//! 操作注册表：CLI 与 MCP 共用的唯一入口。
//!
//! 每个操作 = 名称 + 说明 + 输入 schema + 处理函数。参数统一从 JSON 对象读取，
//! 数值/布尔允许以字符串形式传入（CLI 直接把命令行文本塞进来，MCP 传原生 JSON）。

use crate::ingest::{add_project, index_project, list_documents, list_projects, resolve_project};
use crate::memory::{
    self, BeliefInput, EventInput, RelationInput, StateInput,
};
use crate::query::{self, SearchFilter};
use crate::segment::MatchMode;
use anyhow::{anyhow, bail, Context, Result};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::path::Path;

// ---------- 参数读取 ----------

fn get<'a>(a: &'a Value, k: &str) -> Option<&'a Value> {
    a.get(k).filter(|v| !v.is_null())
}

fn req_s<'a>(a: &'a Value, k: &str) -> Result<&'a str> {
    get(a, k)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| anyhow!("缺少必填参数 {k}"))
}

fn opt_s<'a>(a: &'a Value, k: &str) -> Option<&'a str> {
    get(a, k)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

fn opt_i(a: &Value, k: &str) -> Result<Option<i64>> {
    match get(a, k) {
        None => Ok(None),
        Some(v) => {
            if let Some(n) = v.as_i64() {
                return Ok(Some(n));
            }
            let s = v.as_str().map(str::trim).filter(|s| !s.is_empty());
            match s {
                Some(s) => Ok(Some(
                    s.parse::<i64>()
                        .with_context(|| format!("参数 {k} 不是整数: {s}"))?,
                )),
                None => bail!("参数 {k} 类型错误（应为整数）"),
            }
        }
    }
}

fn req_i(a: &Value, k: &str) -> Result<i64> {
    opt_i(a, k)?.ok_or_else(|| anyhow!("缺少必填参数 {k}"))
}

fn opt_f(a: &Value, k: &str) -> Result<Option<f64>> {
    match get(a, k) {
        None => Ok(None),
        Some(v) => {
            if let Some(n) = v.as_f64() {
                return Ok(Some(n));
            }
            let s = v.as_str().map(str::trim).filter(|s| !s.is_empty());
            match s {
                Some(s) => Ok(Some(
                    s.parse::<f64>()
                        .with_context(|| format!("参数 {k} 不是数字: {s}"))?,
                )),
                None => bail!("参数 {k} 类型错误（应为数字）"),
            }
        }
    }
}

fn opt_b(a: &Value, k: &str) -> Result<Option<bool>> {
    match get(a, k) {
        None => Ok(None),
        Some(v) => {
            if let Some(b) = v.as_bool() {
                return Ok(Some(b));
            }
            match v.as_str().map(str::trim) {
                Some("true" | "1" | "yes") => Ok(Some(true)),
                Some("false" | "0" | "no") => Ok(Some(false)),
                Some(other) => bail!("参数 {k} 不是布尔值: {other}"),
                None => bail!("参数 {k} 类型错误（应为布尔值）"),
            }
        }
    }
}

/// 字符串数组；也接受逗号分隔的单个字符串。
fn arr<'a>(a: &'a Value, k: &str) -> Vec<&'a str> {
    match get(a, k) {
        Some(Value::Array(items)) => items.iter().filter_map(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).collect(),
        Some(Value::String(s)) => s.split(',').map(str::trim).filter(|s| !s.is_empty()).collect(),
        _ => Vec::new(),
    }
}

fn owned(v: Vec<&str>) -> Vec<String> {
    v.into_iter().map(|s| s.to_string()).collect()
}

fn search_filter(a: &Value) -> Result<SearchFilter> {
    let mut f = SearchFilter::new(opt_i(a, "limit")?.unwrap_or(20) as usize);
    f.chapter_min = opt_i(a, "chapter_min")?;
    f.chapter_max = opt_i(a, "chapter_max")?;
    f.doc_types = owned(arr(a, "doc_types"));
    Ok(f)
}

// ---------- 操作分发 ----------

fn project_catalog(conn: &Connection, p: &crate::model::Project) -> Result<Value> {
    Ok(json!({
        "project": p,
        "stats": query::project_stats(conn, &p.id)?,
        "documents": list_documents(conn, &p.id)?,
    }))
}

pub fn call(conn: &mut Connection, name: &str, a: &Value) -> Result<Value> {
    match name {
        "project_add" => {
            let p = add_project(conn, Path::new(req_s(a, "root")?))?;
            Ok(json!(p))
        }
        "project_relocate" => {
            let project = crate::ingest::relocate_project(
                conn, req_s(a, "project")?, req_s(a, "previous")?, Path::new(req_s(a, "root")?),
            )?;
            Ok(json!(project))
        }
        "project_list" => Ok(json!(list_projects(conn)?)),
        "project_show" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            project_catalog(conn, &p)
        }
        "index_project" => {
            let include_catalog = opt_b(a, "include_catalog")?.unwrap_or(false);
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let mut report = json!(index_project(conn, &p)?);
            if include_catalog {
                let p = resolve_project(conn, &p.id)?;
                report["catalog"] = project_catalog(conn, &p)?;
            }
            Ok(report)
        }
        "search" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let mode = match opt_s(a, "mode") {
                Some("all") => MatchMode::All,
                _ => MatchMode::Any,
            };
            let f = search_filter(a)?;
            Ok(json!(query::search(conn, &p.id, req_s(a, "query")?, mode, &f)?))
        }
        "grep" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let f = search_filter(a)?;
            Ok(json!(query::grep(conn, &p.id, req_s(a, "needle")?, &f)?))
        }
        "entity_add" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let e = memory::add_entity(
                conn,
                &p.id,
                opt_s(a, "kind").unwrap_or("character"),
                req_s(a, "name")?,
                &owned(arr(a, "aliases")),
                opt_s(a, "summary"),
            )?;
            Ok(json!(e))
        }
        "entity_list" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            Ok(json!(memory::list_entities(conn, &p.id)?))
        }
        "event_add" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let id = memory::add_event(
                conn,
                &p.id,
                &EventInput {
                    chapter_no: opt_i(a, "chapter")?,
                    scene_index: opt_i(a, "scene")?,
                    story_time: opt_s(a, "story_time").map(str::to_string),
                    story_order: opt_f(a, "story_order")?,
                    summary: req_s(a, "summary")?.to_string(),
                    participants: owned(arr(a, "participants")),
                    rel_path: opt_s(a, "rel_path").map(str::to_string),
                    quote: opt_s(a, "quote").map(str::to_string),
                },
            )?;
            Ok(json!({ "event_id": id }))
        }
        "events_list" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let limit = opt_i(a, "limit")?.unwrap_or(50).clamp(1, 1000) as usize;
            let start = opt_i(a, "chapter_min")?;
            let at = opt_i(a, "at")?;
            Ok(json!(query::events_between(conn, &p.id, start, at, limit)?))
        }
        "memory_snapshot" => {
            let tx = conn.transaction()?;
            let p = resolve_project(&tx, req_s(a, "project")?)?;
            let snapshot = query::snapshot(&tx, &p.id, opt_i(a, "at")?)?;
            tx.commit()?;
            Ok(snapshot)
        }
        "state_add" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let id = memory::add_state_change(
                conn,
                &p.id,
                &StateInput {
                    entity: req_s(a, "entity")?.to_string(),
                    field: req_s(a, "field")?.to_string(),
                    new_value: req_s(a, "value")?.to_string(),
                    old_value: opt_s(a, "old_value").map(str::to_string),
                    event_id: opt_i(a, "event_id")?,
                    chapter_no: req_i(a, "chapter")?,
                    story_order: opt_f(a, "story_order")?,
                    rel_path: opt_s(a, "rel_path").map(str::to_string),
                    quote: opt_s(a, "quote").map(str::to_string),
                    author_confirmed: opt_b(a, "author_confirmed")?.unwrap_or(false),
                },
            )?;
            Ok(json!({ "state_change_id": id }))
        }
        "state_query" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            Ok(json!(query::entity_state(
                conn,
                &p.id,
                req_s(a, "entity")?,
                opt_i(a, "at")?
            )?))
        }
        "relation_add" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let id = memory::add_relation(
                conn,
                &p.id,
                &RelationInput {
                    from: req_s(a, "from")?.to_string(),
                    to: req_s(a, "to")?.to_string(),
                    rel_type: req_s(a, "rel_type")?.to_string(),
                    chapter_no: req_i(a, "chapter")?,
                    story_order: opt_f(a, "story_order")?,
                    event_id: opt_i(a, "event_id")?,
                    rel_path: opt_s(a, "rel_path").map(str::to_string),
                    quote: opt_s(a, "quote").map(str::to_string),
                    author_confirmed: opt_b(a, "author_confirmed")?.unwrap_or(false),
                },
            )?;
            Ok(json!({ "relation_id": id }))
        }
        "relations_query" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            Ok(json!(query::relations_at(
                conn,
                &p.id,
                req_s(a, "entity")?,
                opt_i(a, "at")?
            )?))
        }
        "belief_add" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let id = memory::add_belief(
                conn,
                &p.id,
                &BeliefInput {
                    holder: req_s(a, "holder")?.to_string(),
                    subject: req_s(a, "subject")?.to_string(),
                    belief: req_s(a, "belief")?.to_string(),
                    is_true: opt_b(a, "is_true")?,
                    learned_chapter: req_i(a, "chapter")?,
                    story_order: opt_f(a, "story_order")?,
                    rel_path: opt_s(a, "rel_path").map(str::to_string),
                    quote: opt_s(a, "quote").map(str::to_string),
                    author_confirmed: opt_b(a, "author_confirmed")?.unwrap_or(false),
                },
            )?;
            Ok(json!({ "belief_id": id }))
        }
        "beliefs_query" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            Ok(json!(query::beliefs_at(
                conn,
                &p.id,
                req_s(a, "holder")?,
                opt_i(a, "at")?
            )?))
        }
        "passage" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            let text = query::passage(
                conn,
                &p.id,
                req_s(a, "rel_path")?,
                req_i(a, "line_start")?,
                req_i(a, "line_end")?,
            )?;
            Ok(json!({ "rel_path": req_s(a, "rel_path")?, "line_start": req_i(a, "line_start")?, "line_end": req_i(a, "line_end")?, "text": text }))
        }
        "stats" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            Ok(json!({ "project": p, "stats": query::project_stats(conn, &p.id)? }))
        }
        "retire" => {
            let p = resolve_project(conn, req_s(a, "project")?)?;
            memory::retire(conn, &p.id, req_s(a, "table")?, req_i(a, "id")?)?;
            Ok(json!({ "retired": true }))
        }
        other => bail!("未知操作: {other}"),
    }
}

// ---------- schema ----------

fn prop(ty: &str, desc: &str) -> Value {
    json!({ "type": ty, "description": desc })
}

fn schema(props: Value, required: &[&str]) -> Value {
    json!({
        "type": "object",
        "properties": props,
        "required": required,
        "additionalProperties": false
    })
}

fn project_prop() -> Value {
    prop("string", "项目 id、名称或根目录路径")
}

fn evidence_props(props: &mut serde_json::Map<String, Value>) {
    props.insert("rel_path".into(), prop("string", "证据所在文件（相对项目根目录）"));
    props.insert("quote".into(), prop("string", "证据原文片段，必须逐字存在于该文件中，否则写入失败"));
    props.insert("story_order".into(), prop("number", "剧情内顺序；省略则按章节号排序"));
    props.insert("author_confirmed".into(), prop("boolean", "是否经过作者确认"));
}

/// MCP `tools/list` 用的工具清单。
pub fn tool_defs() -> Vec<Value> {
    let mut ev = serde_json::Map::new();
    evidence_props(&mut ev);
    let search_props = json!({
        "project": project_prop(),
        "query": prop("string", "检索词（中文自动分词）"),
        "mode": prop("string", "any=任一词命中（默认，召回高）；all=全部命中（精确）"),
        "chapter_min": prop("integer", "只看该章及之后"),
        "chapter_max": prop("integer", "只看该章及之前"),
        "doc_types": prop("string", "文档类型过滤，逗号分隔：chapter,setting,outline,review,note"),
        "limit": prop("integer", "返回条数，默认 20")
    });
    vec![
        json!({
            "name": "project_add",
            "description": "注册一个小说项目根目录（只读扫描，不改文件）",
            "inputSchema": schema(json!({ "root": prop("string", "项目根目录绝对路径") }), &["root"])
        }),
        json!({
            "name": "project_list",
            "description": "列出已注册项目",
            "inputSchema": schema(json!({}), &[])
        }),
        json!({
            "name": "project_show",
            "description": "查看项目统计与已索引文档清单",
            "inputSchema": schema(json!({ "project": project_prop() }), &["project"])
        }),
        json!({
            "name": "index_project",
            "description": "增量索引：仅重建内容有变化的文件，移除已消失的文件",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "include_catalog": prop("boolean", "索引后附带项目统计与文档清单，默认关闭")
            }), &["project"])
        }),
        json!({
            "name": "search",
            "description": "分词检索原文片段（BM25 排序）。章节范围与文档类型先过滤，再排序",
            "inputSchema": schema(search_props.clone(), &["project", "query"])
        }),
        json!({
            "name": "grep",
            "description": "精确子串检索原文（逐字匹配），用于核对台词与证据",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "needle": prop("string", "要精确匹配的子串"),
                "chapter_min": prop("integer", "只看该章及之后"),
                "chapter_max": prop("integer", "只看该章及之前"),
                "doc_types": prop("string", "文档类型过滤，逗号分隔"),
                "limit": prop("integer", "返回条数，默认 20")
            }), &["project", "needle"])
        }),
        json!({
            "name": "entity_add",
            "description": "登记人物/地点/组织等实体（可带别名）",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "name": prop("string", "正式名称"),
                "kind": prop("string", "character（默认）/location/organization/item/concept"),
                "aliases": prop("string", "别名，逗号分隔"),
                "summary": prop("string", "一句话简介")
            }), &["project", "name"])
        }),
        json!({
            "name": "entity_list",
            "description": "列出项目内实体",
            "inputSchema": schema(json!({ "project": project_prop() }), &["project"])
        }),
        json!({
            "name": "event_add",
            "description": "记录一个剧情事件（可带参与者与原文证据）",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "summary": prop("string", "事件摘要"),
                "chapter": prop("integer", "叙事章节号"),
                "scene": prop("integer", "场景序号"),
                "story_time": prop("string", "故事世界内的客观时间"),
                "participants": prop("string", "参与者，逗号分隔"),
                "rel_path": ev["rel_path"].clone(),
                "quote": ev["quote"].clone(),
                "story_order": ev["story_order"].clone()
            }), &["project", "summary"])
        }),
        json!({
            "name": "events_list",
            "description": "按章节与剧情顺序列出事件时间线",
            "inputSchema": schema(json!({
                "project": project_prop(), "limit": prop("integer", "返回条数，默认 50"),
                "chapter_min": prop("integer", "起始章（含）"), "at": prop("integer", "截至章节（含）")
            }), &["project"])
        }),
        json!({
            "name": "memory_snapshot",
            "description": "一次查询人物、状态、关系、认知与事件。写作时指定 at，排除未来与无时间信息的记忆。",
            "inputSchema": schema(json!({
                "project": project_prop(), "at": prop("integer", "截至章节（含），省略时浏览全书")
            }), &["project"])
        }),
        json!({
            "name": "state_add",
            "description": "追加一次人物/世界状态变化（事件溯源，不覆盖旧值）。旧值可省略，自动推导",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "entity": prop("string", "实体名或别名"),
                "field": prop("string", "状态字段，如“处境”“对X的态度”"),
                "value": prop("string", "变化后的值"),
                "old_value": prop("string", "变化前的值（省略则自动取上一章生效值）"),
                "chapter": prop("integer", "生效章节"),
                "event_id": prop("integer", "关联事件 id"),
                "rel_path": ev["rel_path"].clone(),
                "quote": ev["quote"].clone(),
                "story_order": ev["story_order"].clone(),
                "author_confirmed": ev["author_confirmed"].clone()
            }), &["project", "entity", "field", "value", "chapter"])
        }),
        json!({
            "name": "state_query",
            "description": "重建某实体“截至第 N 章”的状态；不传 at 则取最新",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "entity": prop("string", "实体名或别名"),
                "at": prop("integer", "截至第几章")
            }), &["project", "entity"])
        }),
        json!({
            "name": "relation_add",
            "description": "记录一次人物关系变化（同一对人物同一类型以最新章节为准）",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "from": prop("string", "起点实体"),
                "to": prop("string", "终点实体"),
                "rel_type": prop("string", "关系类型，如“信任”“敌对”“合作”"),
                "chapter": prop("integer", "生效章节"),
                "event_id": prop("integer", "关联事件 id"),
                "rel_path": ev["rel_path"].clone(),
                "quote": ev["quote"].clone(),
                "story_order": ev["story_order"].clone(),
                "author_confirmed": ev["author_confirmed"].clone()
            }), &["project", "from", "to", "rel_type", "chapter"])
        }),
        json!({
            "name": "relations_query",
            "description": "查询某实体“截至第 N 章”仍然成立的关系",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "entity": prop("string", "实体名或别名"),
                "at": prop("integer", "截至第几章")
            }), &["project", "entity"])
        }),
        json!({
            "name": "belief_add",
            "description": "记录角色的认知（知道什么、误解什么）。is_true=false 表示角色误解",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "holder": prop("string", "持有信念的角色"),
                "subject": prop("string", "信念对象"),
                "belief": prop("string", "信念内容"),
                "is_true": prop("boolean", "是否与事实一致；省略表示未判定"),
                "chapter": prop("integer", "角色获知的章节"),
                "rel_path": ev["rel_path"].clone(),
                "quote": ev["quote"].clone(),
                "story_order": ev["story_order"].clone(),
                "author_confirmed": ev["author_confirmed"].clone()
            }), &["project", "holder", "subject", "belief", "chapter"])
        }),
        json!({
            "name": "beliefs_query",
            "description": "查询某角色“截至第 N 章”持有的信念",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "holder": prop("string", "角色名或别名"),
                "at": prop("integer", "截至第几章")
            }), &["project", "holder"])
        }),
        json!({
            "name": "passage",
            "description": "按文件与行号回读原文（证据回溯）",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "rel_path": prop("string", "相对项目根目录的文件路径"),
                "line_start": prop("integer", "起始行（含，1 起始）"),
                "line_end": prop("integer", "结束行（含）")
            }), &["project", "rel_path", "line_start", "line_end"])
        }),
        json!({
            "name": "stats",
            "description": "项目记忆统计",
            "inputSchema": schema(json!({ "project": project_prop() }), &["project"])
        }),
        json!({
            "name": "retire",
            "description": "作废一条记忆（不物理删除，保留审计记录）",
            "inputSchema": schema(json!({
                "project": project_prop(),
                "table": prop("string", "state_changes / relations / beliefs"),
                "id": prop("integer", "记录 id")
            }), &["project", "table", "id"])
        }),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_memory;

    #[test]
    fn tool_defs_are_wellformed_and_unique() {
        let defs = tool_defs();
        let mut names: Vec<&str> = defs.iter().map(|d| d["name"].as_str().unwrap()).collect();
        names.sort_unstable();
        let before = names.len();
        names.dedup();
        assert_eq!(before, names.len(), "工具名重复");
        assert_eq!(before, 20);
        for d in &defs {
            let s = &d["inputSchema"];
            assert_eq!(s["type"], "object");
            for r in s["required"].as_array().unwrap() {
                let key = r.as_str().unwrap();
                assert!(s["properties"].get(key).is_some(), "required 字段 {key} 未在 properties 中声明");
            }
        }
    }

    #[test]
    fn args_accept_strings_and_native_json() {
        let a = json!({ "n": "12", "f": "1.5", "b": "true", "list": "甲,乙", "req": " x " });
        assert_eq!(opt_i(&a, "n").unwrap(), Some(12));
        assert_eq!(opt_f(&a, "f").unwrap(), Some(1.5));
        assert_eq!(opt_b(&a, "b").unwrap(), Some(true));
        assert_eq!(arr(&a, "list"), vec!["甲", "乙"]);
        assert_eq!(req_s(&a, "req").unwrap(), "x");
        let b = json!({ "n": 7, "b": false, "list": ["甲", "乙"] });
        assert_eq!(opt_i(&b, "n").unwrap(), Some(7));
        assert_eq!(opt_b(&b, "b").unwrap(), Some(false));
        assert_eq!(arr(&b, "list"), vec!["甲", "乙"]);
        assert!(req_s(&b, "missing").is_err());
        assert!(opt_i(&json!({ "n": "abc" }), "n").is_err());
    }

    #[test]
    fn unknown_op_is_rejected() {
        let mut conn = open_memory().unwrap();
        let err = call(&mut conn, "nope", &json!({})).unwrap_err().to_string();
        assert!(err.contains("未知操作"));
    }
}
