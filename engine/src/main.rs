//! CLI 入口：`call` 单次操作、`ops` 导出工具清单、`mcp` 启动 stdio MCP 服务。

use anyhow::{bail, Context, Result};
use novel_memory_engine::{mcp, open_db, ops};
use serde_json::{json, Value};
use std::path::PathBuf;

const USAGE: &str = "\
novel-memory-engine —— 小说记忆引擎

用法:
  novel-memory-engine call <操作> [JSON | @参数文件]   执行一个操作并输出 JSON
  novel-memory-engine ops                                列出全部操作及参数 schema
  novel-memory-engine mcp                                以 stdio 方式运行 MCP 服务

数据库位置: 环境变量 NOVEL_MEMORY_DB，缺省为当前目录的 novel-memory.db
操作列表见 `ops`。
";

fn db_path() -> PathBuf {
    match std::env::var("NOVEL_MEMORY_DB") {
        Ok(p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => PathBuf::from("novel-memory.db"),
    }
}

fn parse_args(raw: Option<&String>) -> Result<Value> {
    match raw {
        None => Ok(json!({})),
        Some(s) if s.starts_with('@') => {
            let text = std::fs::read_to_string(&s[1..])
                .with_context(|| format!("读取参数文件失败: {}", &s[1..]))?;
            serde_json::from_str(&text).context("参数文件不是合法 JSON")
        }
        Some(s) => serde_json::from_str(s).context("参数不是合法 JSON"),
    }
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let path = db_path();
    let mut conn = open_db(&path)?;
    match args.first().map(String::as_str) {
        Some("call") => {
            let name = args.get(1).context("缺少操作名；见 `ops`")?;
            let a = parse_args(args.get(2))?;
            let out = ops::call(&mut conn, name, &a)?;
            println!("{}", serde_json::to_string_pretty(&out)?);
        }
        Some("ops") => println!("{}", serde_json::to_string_pretty(&ops::tool_defs())?),
        Some("mcp") => mcp::serve_stdio(&mut conn)?,
        Some("help") | Some("--help") | Some("-h") | None => print!("{USAGE}"),
        Some(other) => bail!("未知命令: {other}\n\n{USAGE}"),
    }
    Ok(())
}
