//! 最小 MCP stdio 服务端：JSON-RPC 2.0，消息按行分隔。
//!
//! 只实现工具服务所需的核心生命周期：initialize → notifications/initialized → tools/list → tools/call。
//! 业务错误按 MCP 约定放在 `result.isError` 里，不当作协议层错误。

use crate::ops;
use anyhow::Result;
use rusqlite::Connection;
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};

pub const PROTOCOL_VERSION: &str = "2025-06-18";
const SUPPORTED_VERSIONS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];

fn ok(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn err(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

fn initialize_result(params: &Value) -> Value {
    let requested = params.get("protocolVersion").and_then(Value::as_str).unwrap_or("");
    let version = if SUPPORTED_VERSIONS.contains(&requested) {
        requested
    } else {
        PROTOCOL_VERSION
    };
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": { "listChanged": false } },
        "serverInfo": { "name": "novel-memory-engine", "version": env!("CARGO_PKG_VERSION") },
        "instructions": "小说记忆引擎：检索原文、读写人物状态/关系/认知，所有写入都要求原文证据。"
    })
}

fn tools_call(conn: &mut Connection, params: &Value) -> Value {
    let name = params.get("name").and_then(Value::as_str).unwrap_or("");
    if name.is_empty() {
        return json!({
            "content": [{ "type": "text", "text": "缺少 params.name" }],
            "isError": true
        });
    }
    let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
    match ops::call(conn, name, &args) {
        Ok(v) => json!({
            "content": [{ "type": "text", "text": v.to_string() }],
            "isError": false
        }),
        Err(e) => json!({
            "content": [{ "type": "text", "text": format!("{e:#}") }],
            "isError": true
        }),
    }
}

/// 处理一条消息。通知（无 id）返回 None；请求（带 id）总是返回一条响应。
pub fn handle(conn: &mut Connection, msg: &Value) -> Option<Value> {
    if !msg.is_object() {
        return Some(err(Value::Null, -32600, "invalid request: 期望 JSON 对象"));
    }
    let id = msg.get("id").cloned();
    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    let id = id?; // 通知：无需响应
    Some(match method {
        "initialize" => ok(id, initialize_result(&params)),
        "ping" => ok(id, json!({})),
        "tools/list" => ok(id, json!({ "tools": ops::tool_defs() })),
        "tools/call" => ok(id, tools_call(conn, &params)),
        other => err(id, -32601, &format!("method not found: {other}")),
    })
}

/// 从标准输入读取消息、处理、把响应写到标准输出，直到 EOF。
pub fn serve_stdio(conn: &mut Connection) -> Result<()> {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();
    for line in stdin.lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<Value>(&line) {
            Ok(msg) => handle(conn, &msg),
            Err(e) => Some(err(Value::Null, -32700, &format!("parse error: {e}"))),
        };
        if let Some(resp) = response {
            writeln!(out, "{resp}")?;
            out.flush()?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_memory;

    #[test]
    fn initialize_echoes_supported_version() {
        let mut conn = open_memory().unwrap();
        let req = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2024-11-05" } });
        let resp = handle(&mut conn, &req).unwrap();
        assert_eq!(resp["id"], 1);
        assert_eq!(resp["result"]["protocolVersion"], "2024-11-05");
        assert_eq!(resp["result"]["serverInfo"]["name"], "novel-memory-engine");

        let unknown = json!({ "jsonrpc": "2.0", "id": 2, "method": "initialize", "params": { "protocolVersion": "1999-01-01" } });
        let resp = handle(&mut conn, &unknown).unwrap();
        assert_eq!(resp["result"]["protocolVersion"], PROTOCOL_VERSION);
    }

    #[test]
    fn notifications_get_no_response() {
        let mut conn = open_memory().unwrap();
        let note = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
        assert!(handle(&mut conn, &note).is_none());
    }

    #[test]
    fn tools_list_and_call_roundtrip() {
        let mut conn = open_memory().unwrap();
        let list = handle(&mut conn, &json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list" })).unwrap();
        assert_eq!(list["result"]["tools"].as_array().unwrap().len(), 20);

        let ok = handle(
            &mut conn,
            &json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": { "name": "project_list", "arguments": {} } }),
        )
        .unwrap();
        assert_eq!(ok["result"]["isError"], false);
        assert_eq!(ok["result"]["content"][0]["text"], "[]");

        let bad = handle(
            &mut conn,
            &json!({ "jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": { "name": "state_query", "arguments": { "project": "无" } } }),
        )
        .unwrap();
        assert_eq!(bad["result"]["isError"], true);
        assert!(bad["result"]["content"][0]["text"].as_str().unwrap().contains("未找到项目"));
        assert!(bad.get("error").is_none(), "业务错误不应是协议错误");
    }

    #[test]
    fn unknown_method_is_protocol_error() {
        let mut conn = open_memory().unwrap();
        let resp = handle(&mut conn, &json!({ "jsonrpc": "2.0", "id": 6, "method": "resources/list" })).unwrap();
        assert_eq!(resp["error"]["code"], -32601);
        let arr = handle(&mut conn, &json!([1, 2, 3])).unwrap();
        assert_eq!(arr["error"]["code"], -32600);
    }
}
