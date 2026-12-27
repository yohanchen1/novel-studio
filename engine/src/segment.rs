//! 中文分词与 FTS5 查询构造。
//!
//! FTS5 自带的 unicode61 分词器会把连续的中文当成一个词，所以入库前用 jieba 预分词并以空格连接，
//! 查询时对查询串做同样的分词，保证两侧口径一致。

use jieba_rs::Jieba;
use std::sync::OnceLock;

/// 全局词典（加载约数百毫秒，只做一次）。
pub fn jieba() -> &'static Jieba {
    static J: OnceLock<Jieba> = OnceLock::new();
    J.get_or_init(Jieba::new)
}

fn is_term(w: &str) -> bool {
    !w.trim().is_empty() && w.chars().any(|c| c.is_alphanumeric())
}

/// 切词并丢弃纯标点/空白。
pub fn tokens(text: &str) -> Vec<&str> {
    jieba()
        .cut(text, true)
        .into_iter()
        .map(|t| t.word)
        .filter(|w| is_term(w))
        .collect()
}

/// 入库用：分词后以空格连接。
pub fn segment(text: &str) -> String {
    tokens(text).join(" ")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MatchMode {
    /// 所有词都要命中（精确度高）。
    All,
    /// 任一词命中即可（召回高，配合 bm25 排序）。
    Any,
}

fn quote(tok: &str) -> String {
    format!("\"{}\"", tok.replace('"', " "))
}

/// 构造 FTS5 MATCH 表达式；查询串没有可用词时返回 None。
pub fn fts_query(text: &str, mode: MatchMode) -> Option<String> {
    let toks = tokens(text);
    if toks.is_empty() {
        return None;
    }
    let joiner = match mode {
        MatchMode::All => " AND ",
        MatchMode::Any => " OR ",
    };
    Some(toks.iter().map(|t| quote(t)).collect::<Vec<_>>().join(joiner))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn segments_chinese_into_words() {
        let seg = segment("新书的意象与创作笔记");
        assert!(seg.split(' ').count() >= 3, "seg={seg}");
        assert!(seg.contains("意象"));
    }

    #[test]
    fn query_is_quoted_and_drops_punctuation() {
        let q = fts_query("镜中之影，0.3秒", MatchMode::All).unwrap();
        assert!(q.contains(" AND "));
        assert!(!q.contains('，'));
        assert!(fts_query("……——", MatchMode::All).is_none());
    }
}
