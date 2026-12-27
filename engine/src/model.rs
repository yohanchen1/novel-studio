//! 对外数据结构（均可直接序列化为 JSON，供 CLI / MCP / 插件共用）。

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub root_path: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Document {
    pub id: i64,
    pub project_id: String,
    pub rel_path: String,
    pub doc_type: String,
    pub chapter_no: Option<i64>,
    pub title: Option<String>,
    pub content_hash: String,
    pub char_len: i64,
    pub mtime_unix: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Hit {
    pub chunk_id: i64,
    pub rel_path: String,
    pub doc_type: String,
    pub chapter_no: Option<i64>,
    pub scene_index: i64,
    pub line_start: i64,
    pub line_end: i64,
    pub char_start: i64,
    pub score: f64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Entity {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub aliases: Vec<String>,
    pub summary: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Event {
    pub id: i64,
    pub chapter_no: Option<i64>,
    pub scene_index: Option<i64>,
    pub story_time: Option<String>,
    pub story_order: Option<f64>,
    pub summary: String,
    pub participants: Vec<String>,
    pub rel_path: Option<String>,
    pub evidence_quote: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StateItem {
    pub field: String,
    pub value: String,
    pub since_chapter: i64,
    pub author_confirmed: bool,
    pub rel_path: Option<String>,
    pub evidence_quote: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Relation {
    pub from_name: String,
    pub to_name: String,
    pub rel_type: String,
    pub chapter_no: i64,
    pub author_confirmed: bool,
    pub rel_path: Option<String>,
    pub evidence_quote: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Belief {
    pub holder: String,
    pub subject: String,
    pub belief: String,
    /// None = 未判定真伪；Some(false) = 角色误解。
    pub is_true: Option<bool>,
    pub learned_chapter: i64,
    pub author_confirmed: bool,
    pub rel_path: Option<String>,
    pub evidence_quote: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct IndexReport {
    pub scanned: usize,
    pub unchanged: usize,
    pub updated: usize,
    pub removed: usize,
    pub skipped: usize,
    pub chunks: usize,
    pub chunk_chars: usize,
    pub elapsed_ms: u128,
}
