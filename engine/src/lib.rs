//! Novel Memory Engine：面向长篇小说的时序、证据可追溯记忆引擎。
//!
//! 分层：
//! - `db`：SQLite（WAL）建表与基础工具；
//! - `segment`：中文分词与 FTS5 查询构造；
//! - `ingest`：项目注册、Markdown 增量索引；
//! - `query`：检索、状态重建、关系、认知、证据追溯；
//! - `memory`：人物/事件/状态变化/关系/认知的写入（事件溯源）。

pub mod db;
mod evidence;
pub mod ingest;
pub mod mcp;
pub mod memory;
pub mod model;
pub mod ops;
pub mod query;
pub mod segment;

pub use db::{open_db, open_memory};
pub use ingest::{add_project, index_project, list_projects, resolve_project};
pub use model::*;
pub use ops::{call, tool_defs};
pub use segment::MatchMode;
