//! 项目注册与增量索引：Markdown 原稿 → documents / chunks / chunks_fts。
//!
//! 只读原稿，不改写、不移动任何文件。数据库里的内容全部可由原稿重建。

use crate::db::{now_iso, now_unix, sha256_hex};
use crate::model::{Document, IndexReport, Project};
use crate::segment::segment;
use anyhow::{bail, Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Instant;
use walkdir::WalkDir;

/// 单个 chunk 的最大字符数（不含拼接分隔符）。
pub const MAX_CHUNK_CHARS: usize = 480;
/// 超过这个大小的文件不索引。
const MAX_FILE_BYTES: u64 = 8 * 1024 * 1024;

// ---------- 项目注册 ----------

pub fn add_project(conn: &Connection, root: &Path) -> Result<Project> {
    let root = std::fs::canonicalize(root)
        .with_context(|| format!("目录不存在或不可访问: {}", root.display()))?;
    if !root.is_dir() {
        bail!("不是目录: {}", root.display());
    }
    let root_str = plain_path(&root.to_string_lossy());
    // v0.1：ID 由规范化路径派生，目录改名/移动后需要重新注册（见 README 的已知限制）。
    let id = format!("proj_{}", &sha256_hex(root_str.as_bytes())[..12]);
    let name = root
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| root_str.clone());
    let now = now_iso();
    conn.execute(
        "INSERT INTO projects(id, name, root_path, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, 'active', ?4, ?4)
         ON CONFLICT(root_path) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at",
        params![id, name, root_str, now],
    )?;
    conn.query_row("SELECT id FROM projects WHERE root_path = ?1", [&root_str], |r| r.get::<_, String>(0))
        .map_err(Into::into)
        .and_then(|existing| get_project(conn, &existing))
}

/// Rebind an already moved folder without changing the identity of its memory records.
pub fn relocate_project(conn: &Connection, id: &str, previous: &str, root: &Path) -> Result<Project> {
    let project = get_project(conn, id)?;
    if project.root_path != previous || Path::new(previous).exists() {
        bail!("作品目录已变化，无法更新索引");
    }
    let root = std::fs::canonicalize(root)?;
    if !root.is_dir() || root.parent() != Path::new(previous).parent().map(std::fs::canonicalize).transpose()?.as_deref() {
        bail!("只能在原上级目录下修改作品名称");
    }
    let name = root.file_name().context("缺少作品名称")?.to_string_lossy();
    let next = plain_path(&root.to_string_lossy());
    let changed = conn.execute(
        "UPDATE projects SET root_path=?1, name=?2, updated_at=?3 WHERE id=?4 AND root_path=?5",
        params![next, name, now_iso(), id, previous],
    )?;
    if changed != 1 { bail!("作品已变化"); }
    get_project(conn, id)
}

pub fn get_project(conn: &Connection, id: &str) -> Result<Project> {
    conn.query_row(
        "SELECT id, name, root_path, status FROM projects WHERE id = ?1",
        [id],
        |r| {
            Ok(Project {
                id: r.get(0)?,
                name: r.get(1)?,
                root_path: r.get(2)?,
                status: r.get(3)?,
            })
        },
    )
    .with_context(|| format!("未找到项目: {id}"))
}

/// 按 id / 名称 / 路径解析项目。
pub fn resolve_project(conn: &Connection, key: &str) -> Result<Project> {
    let key = key.trim();
    if let Some(p) = conn
        .query_row(
            "SELECT id, name, root_path, status FROM projects WHERE id = ?1",
            [key],
            |r| {
                Ok(Project {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    root_path: r.get(2)?,
                    status: r.get(3)?,
                })
            },
        )
        .optional()?
    {
        return Ok(p);
    }
    // 路径大小写不敏感，并容忍用户带/不带 \\?\ 前缀或末尾分隔符
    let mut stmt = conn.prepare(
        "SELECT id, name, root_path, status FROM projects
         WHERE name = ?1
            OR lower(root_path) = lower(?1)
            OR lower(root_path) = lower(rtrim(?1, '/\\'))",
    )?;
    let rows = stmt.query_map([key], |r| {
        Ok(Project {
            id: r.get(0)?,
            name: r.get(1)?,
            root_path: r.get(2)?,
            status: r.get(3)?,
        })
    })?;
    let mut found = Vec::new();
    for row in rows {
        found.push(row?);
    }
    match found.len() {
        0 => bail!("未找到项目（可用 id / 名称 / 路径）: {key}"),
        1 => Ok(found.remove(0)),
        n => bail!("项目名 {key} 匹配到 {n} 个项目，请改用 id 或完整路径"),
    }
}

pub fn list_projects(conn: &Connection) -> Result<Vec<Project>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, root_path, status FROM projects ORDER BY created_at, id",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Project {
            id: r.get(0)?,
            name: r.get(1)?,
            root_path: r.get(2)?,
            status: r.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// 去掉 Windows 逐字路径前缀（`\\?\`、`\\?\UNC\`），只用于展示与匹配；
/// 文件访问用普通路径即可，逐字前缀反而让路径难读。
pub fn plain_path(p: &str) -> String {
    if let Some(rest) = p.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{rest}");
    }
    p.strip_prefix(r"\\?\").unwrap_or(p).to_string()
}

// ---------- 扫描与索引 ----------

fn is_indexable(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(ext.as_str(), "md" | "markdown" | "txt")
}

fn is_hidden_dir(name: &str) -> bool {
    name.starts_with('.') || name == "node_modules" || name == "__pycache__"
}

/// 收集项目根目录下的可索引文件（跳过隐藏目录），按相对路径排序保证确定性。
pub fn collect_files(root: &Path) -> Result<Vec<PathBuf>> {
    let mut files = Vec::new();
    for entry in WalkDir::new(root).into_iter().filter_entry(|e| {
        if e.depth() == 0 {
            return true;
        }
        let name = e.file_name().to_string_lossy();
        !(e.file_type().is_dir() && is_hidden_dir(&name))
    }) {
        let entry = entry?;
        if !entry.file_type().is_file() || !is_indexable(entry.path()) {
            continue;
        }
        if entry.metadata().map(|m| m.len()).unwrap_or(u64::MAX) > MAX_FILE_BYTES {
            continue;
        }
        files.push(entry.path().to_path_buf());
    }
    files.sort();
    Ok(files)
}

pub fn rel_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join("/")
}

fn classify(rel: &str) -> &'static str {
    let folders = || rel.split('/');
    if rel.contains("正文") || folders().any(|part| part.eq_ignore_ascii_case("Chapters")) {
        "chapter"
    } else if rel.contains("设定") || folders().any(|part| part.eq_ignore_ascii_case("Worldbuilding")) {
        "setting"
    } else if rel.contains("大纲") || folders().any(|part| part.eq_ignore_ascii_case("Outlines")) {
        "outline"
    } else if rel.contains("审查") || rel.contains("报告") {
        "review"
    } else {
        "note"
    }
}

/// 分离 YAML frontmatter。返回 (键值对, 正文, 正文起始行号)。
fn split_frontmatter(raw: &str) -> (Vec<(String, String)>, &str, usize) {
    let mut fm = Vec::new();
    if !raw.starts_with("---") {
        return (fm, raw, 1);
    }
    let mut offset = 0usize;
    let mut line_no = 0usize;
    for line in raw.split_inclusive('\n') {
        line_no += 1;
        offset += line.len();
        if line_no == 1 {
            if line.trim_end() != "---" {
                return (Vec::new(), raw, 1);
            }
            continue;
        }
        if line.trim_end_matches(['\r', '\n']).trim_end() == "---" {
            return (fm, &raw[offset..], line_no + 1);
        }
        if let Some((k, v)) = line.split_once(':') {
            fm.push((k.trim().to_string(), v.trim().trim_matches('"').to_string()));
        }
    }
    (Vec::new(), raw, 1)
}

// Accept decimal digits and Chinese chapter ordinals up to 9999.
fn ordinal(value: &str) -> Option<i64> {
    let s = value.trim();
    if s.is_empty() {
        return None;
    }
    if s.bytes().all(|b| b.is_ascii_digit()) {
        return s.parse().ok();
    }
    let mut total = 0;
    let mut digit = None;
    let mut previous = 10000;
    let mut zero = false;
    for c in s.chars() {
        let unit = match c {
            '十' => 10,
            '百' => 100,
            '千' => 1000,
            '零' | '〇' if digit.is_none() && !zero && total != 0 => {
                zero = true;
                continue;
            }
            _ if digit.is_none() => {
                let n = if c == '两' { 2 } else { "一二三四五六七八九".chars().position(|ch| ch == c)? as i64 + 1 };
                digit = Some(n);
                zero = false;
                continue;
            }
            _ => return None,
        };
        if unit >= previous || zero {
            return None;
        }
        let n = if unit == 10 && total == 0 { digit.take().unwrap_or(1) } else { digit.take()? };
        total += n * unit;
        previous = unit;
    }
    (!zero).then_some(total + digit.unwrap_or(0))
}

fn parse_chapter_no(stem: &str, fm: &[(String, String)]) -> Option<i64> {
    if let Some((_, v)) = fm.iter().find(|(k, _)| k == "chapter") {
        if let Some(n) = ordinal(v) {
            return Some(n);
        }
    }
    if let Some((_, suffix)) = stem.split_once('第') {
        if let Some((n, _)) = suffix.split_once('章') {
            if let Some(n) = ordinal(n) {
                return Some(n);
            }
        }
    }
    let lower = stem.to_ascii_lowercase();
    let prefix = lower.strip_prefix("chapter ").unwrap_or(&lower);
    let leading: String = prefix.trim_start().chars().take_while(|c| c.is_ascii_digit()).collect();
    if !leading.is_empty() {
        return leading.parse::<i64>().ok();
    }
    None
}

fn pick_title(stem: &str, fm: &[(String, String)], body: &str) -> Option<String> {
    if let Some((_, v)) = fm.iter().find(|(k, _)| k == "title") {
        if !v.is_empty() {
            return Some(v.clone());
        }
    }
    for line in body.lines().take(40) {
        if let Some(rest) = line.trim().strip_prefix("# ") {
            let t = rest.trim();
            if !t.is_empty() {
                return Some(t.to_string());
            }
        }
    }
    Some(stem.to_string())
}

struct Block {
    text: String,
    char_start: usize,
    char_end: usize,
    line_start: i64,
    line_end: i64,
    is_hr: bool,
}

/// 单段超过上限时按句末标点切成多个块。切出的子块在原文中首尾相接，
/// 因此合并时不能再插入分隔符（见 `flush_piece`），否则偏移与文本长度会错位。
fn split_long_block(b: &Block, max: usize) -> Vec<Block> {
    let total = b.char_end - b.char_start;
    if total <= max {
        return vec![Block {
            text: b.text.clone(),
            char_start: b.char_start,
            char_end: b.char_end,
            line_start: b.line_start,
            line_end: b.line_end,
            is_hr: b.is_hr,
        }];
    }
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut cur_start = 0usize; // 相对块起点的字符偏移
    let mut cur_lines = 0i64; // 起点之前出现过的换行数
    let mut seen_lines = 0i64;
    let mut last_char_line = b.line_start; // 最后一个字符所在的文件行
    let mut pos = 0usize;
    for ch in b.text.chars() {
        cur.push(ch);
        pos += 1;
        last_char_line = b.line_start + seen_lines;
        if ch == '\n' {
            seen_lines += 1;
        }
        let is_end = matches!(ch, '。' | '！' | '？' | '!' | '?' | '…' | '”' | '」');
        let len = pos - cur_start;
        if (is_end && len >= max / 2) || len >= max {
            let n = cur.chars().count();
            out.push(Block {
                text: cur.clone(),
                char_start: b.char_start + cur_start,
                char_end: b.char_start + cur_start + n,
                line_start: b.line_start + cur_lines,
                line_end: last_char_line,
                is_hr: false,
            });
            cur.clear();
            cur_start = pos;
            cur_lines = seen_lines;
        }
    }
    if !cur.is_empty() {
        let n = cur.chars().count();
        out.push(Block {
            text: cur,
            char_start: b.char_start + cur_start,
            char_end: b.char_start + cur_start + n,
            line_start: b.line_start + cur_lines,
            line_end: last_char_line,
            is_hr: false,
        });
    }
    out
}

struct Piece {
    text: String,
    scene_index: i64,
    line_start: i64,
    line_end: i64,
    char_start: usize,
    char_end: usize,
}

/// 按空行分段、按 `---` 分场，再把相邻段落合并成不超过 MAX_CHUNK_CHARS 的 chunk。
/// 偏移口径：char_* 是正文内的 Unicode 字符偏移；line_* 是文件内的 1 起始行号。
fn chunk_body(body: &str, first_line: usize) -> Vec<Piece> {
    let mut blocks: Vec<Block> = Vec::new();
    let mut buf = String::new();
    let mut buf_start = 0usize;
    let mut buf_line = first_line as i64;
    let mut last_line = first_line as i64;
    let mut char_pos = 0usize;

    for (i, line) in body.split('\n').enumerate() {
        let line_no = first_line as i64 + i as i64;
        let len = line.chars().count();
        let trimmed = line.trim();
        if buf.is_empty() && trimmed == "---" {
            blocks.push(Block {
                text: String::new(),
                char_start: char_pos,
                char_end: char_pos + len,
                line_start: line_no,
                line_end: line_no,
                is_hr: true,
            });
        } else if trimmed.is_empty() {
            if !buf.is_empty() {
                let n = buf.trim_end_matches('\n').chars().count();
                blocks.push(Block {
                    text: buf.trim_end_matches('\n').to_string(),
                    char_start: buf_start,
                    char_end: buf_start + n,
                    line_start: buf_line,
                    line_end: last_line,
                    is_hr: false,
                });
                buf.clear();
            }
        } else {
            if buf.is_empty() {
                buf_start = char_pos;
                buf_line = line_no;
            }
            buf.push_str(line);
            buf.push('\n');
            last_line = line_no;
        }
        char_pos += len + 1; // +1 = 换行符
    }
    if !buf.is_empty() {
        let text = buf.trim_end_matches('\n').to_string();
        let n = text.chars().count();
        blocks.push(Block {
            text,
            char_start: buf_start,
            char_end: buf_start + n,
            line_start: buf_line,
            line_end: last_line,
            is_hr: false,
        });
    }

    // 超长段落先拆开，保证每个块都不超过上限
    let blocks: Vec<Block> = blocks.iter().flat_map(|b| split_long_block(b, MAX_CHUNK_CHARS)).collect();

    let mut pieces = Vec::new();
    let mut scene = 0i64;
    let mut cur: Vec<usize> = Vec::new();
    let mut cur_len = 0usize;

    for (i, b) in blocks.iter().enumerate() {
        if b.is_hr {
            flush_piece(&blocks, &mut cur, &mut cur_len, scene, &mut pieces);
            scene += 1;
            continue;
        }
        let blen = b.char_end - b.char_start;
        if !cur.is_empty() && cur_len + blen > MAX_CHUNK_CHARS {
            flush_piece(&blocks, &mut cur, &mut cur_len, scene, &mut pieces);
        }
        cur.push(i);
        cur_len += blen;
    }
    flush_piece(&blocks, &mut cur, &mut cur_len, scene, &mut pieces);
    pieces
}

/// 把当前累积的块合并成一个 chunk 并清空缓冲。
/// 首尾相接的子块（同一段落被拆开）直接拼接，段落之间才补空行，
/// 保证 `text` 与原文 `[char_start, char_end)` 逐字一致。
fn flush_piece(
    blocks: &[Block],
    cur: &mut Vec<usize>,
    cur_len: &mut usize,
    scene: i64,
    pieces: &mut Vec<Piece>,
) {
    if cur.is_empty() {
        return;
    }
    let first = &blocks[cur[0]];
    let last = &blocks[*cur.last().unwrap()];
    let mut text = String::new();
    for (k, &i) in cur.iter().enumerate() {
        if k > 0 && blocks[i].char_start != blocks[cur[k - 1]].char_end {
            text.push_str("\n\n");
        }
        text.push_str(&blocks[i].text);
    }
    pieces.push(Piece {
        text,
        scene_index: scene,
        line_start: first.line_start,
        line_end: last.line_end,
        char_start: first.char_start,
        char_end: last.char_end,
    });
    cur.clear();
    *cur_len = 0;
}

fn upsert_document(
    conn: &Connection,
    project_id: &str,
    rel: &str,
    doc_type: &str,
    chapter_no: Option<i64>,
    title: Option<&str>,
    hash: &str,
    body: &str,
    char_len: i64,
    line_offset: i64,
    mtime: i64,
) -> Result<i64> {
    let existing: Option<(i64, String, Option<i64>)> = conn
        .query_row(
            "SELECT id, content_hash, chapter_no FROM documents WHERE project_id = ?1 AND rel_path = ?2",
            params![project_id, rel],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let now = now_iso();
    match existing {
        Some((id, old_hash, old_chapter)) => {
            if old_hash == hash && chapter_no == old_chapter {
                return Ok(-id); // 负数 = 未变化
            }
            conn.execute(
                "UPDATE documents SET doc_type=?2, chapter_no=?3, title=?4, content_hash=?5, body=?6,
                 char_len=?7, line_offset=?8, mtime_unix=?9, indexed_at=?10 WHERE id=?1",
                params![id, doc_type, chapter_no, title, hash, body, char_len, line_offset, mtime, now],
            )?;
            Ok(id)
        }
        None => {
            conn.execute(
                "INSERT INTO documents(project_id, rel_path, doc_type, chapter_no, title, content_hash,
                 body, char_len, line_offset, mtime_unix, indexed_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
                params![project_id, rel, doc_type, chapter_no, title, hash, body, char_len, line_offset, mtime, now],
            )?;
            Ok(conn.last_insert_rowid())
        }
    }
}

fn clear_chunks(conn: &Connection, document_id: i64) -> Result<()> {
    conn.execute(
        "DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ?1)",
        [document_id],
    )?;
    conn.execute("DELETE FROM chunks WHERE document_id = ?1", [document_id])?;
    Ok(())
}

fn insert_chunks(conn: &Connection, project_id: &str, document_id: i64, chapter_no: Option<i64>, pieces: &[Piece]) -> Result<(usize, usize)> {
    let mut n = 0usize;
    let mut chars = 0usize;
    for (ordinal, p) in pieces.iter().enumerate() {
        conn.execute(
            "INSERT INTO chunks(document_id, project_id, ordinal, kind, scene_index, chapter_no,
             line_start, line_end, char_start, char_end, text)
             VALUES (?1,?2,?3,'scene',?4,?5,?6,?7,?8,?9,?10)",
            params![
                document_id,
                project_id,
                ordinal as i64,
                p.scene_index,
                chapter_no,
                p.line_start,
                p.line_end,
                p.char_start as i64,
                p.char_end as i64,
                p.text
            ],
        )?;
        let chunk_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO chunks_fts(seg, chunk_id, project_id, chapter_no) VALUES (?1,?2,?3,?4)",
            params![segment(&p.text), chunk_id, project_id, chapter_no],
        )?;
        n += 1;
        chars += p.char_end - p.char_start;
    }
    Ok((n, chars))
}

/// 对一个项目做增量索引：内容哈希未变的文件跳过，只重建变更文件；已消失的文件从索引移除。
pub fn index_project(conn: &mut Connection, project: &Project) -> Result<IndexReport> {
    let t0 = Instant::now();
    let root = PathBuf::from(&project.root_path);
    let files = collect_files(&root)?;
    let mut report = IndexReport::default();
    let mut seen: HashSet<String> = HashSet::new();
    let mut unchanged = conn.prepare(
        "SELECT chapter_no FROM documents WHERE project_id = ?1 AND rel_path = ?2 AND content_hash = ?3",
    )?;

    for path in &files {
        let rel = rel_path(&root, path);
        seen.insert(rel.clone());
        report.scanned += 1;
        let bytes = match std::fs::read(path) {
            Ok(b) => b,
            Err(_) => {
                report.skipped += 1;
                continue;
            }
        };
        let raw = match String::from_utf8(bytes) {
            Ok(s) => s,
            Err(_) => {
                report.skipped += 1;
                continue;
            }
        };
        let hash = sha256_hex(raw.as_bytes());
        let (fm, body_raw, first_line) = split_frontmatter(&raw);
        let stem = path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        let chapter_no = parse_chapter_no(&stem, &fm);
        let previous_chapter: Option<Option<i64>> = unchanged
            .query_row(params![project.id, rel, hash], |row| row.get(0))
            .optional()?;
        if previous_chapter == Some(chapter_no) {
            report.unchanged += 1;
            continue;
        }

        let body = body_raw.replace("\r\n", "\n");
        let doc_type = classify(&rel);
        let title = pick_title(&stem, &fm, &body);
        let char_len = body.chars().count() as i64;
        let mtime = std::fs::metadata(path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or_else(now_unix);

        let tx = conn.unchecked_transaction()?;
        let doc_id = upsert_document(
            &tx,
            &project.id,
            &rel,
            doc_type,
            chapter_no,
            title.as_deref(),
            &hash,
            &body,
            char_len,
            first_line as i64 - 1,
            mtime,
        )?;
        if doc_id < 0 {
            tx.commit()?;
            report.unchanged += 1;
            continue;
        }
        crate::evidence::capture(&tx, doc_id)?;
        clear_chunks(&tx, doc_id)?;
        let pieces = chunk_body(&body, first_line);
        let (n, chars) = insert_chunks(&tx, &project.id, doc_id, chapter_no, &pieces)?;
        crate::evidence::restore(&tx, doc_id)?;
        tx.commit()?;
        report.updated += 1;
        report.chunks += n;
        report.chunk_chars += chars;
    }

    drop(unchanged);
    // 移除已不存在的文件
    let mut stmt = conn.prepare("SELECT id, rel_path FROM documents WHERE project_id = ?1")?;
    let rows: Vec<(i64, String)> = stmt
        .query_map([&project.id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    drop(stmt);
    for (id, rel) in rows {
        if !seen.contains(&rel) {
            let tx = conn.unchecked_transaction()?;
            clear_chunks(&tx, id)?;
            tx.execute("DELETE FROM documents WHERE id = ?1", [id])?;
            tx.commit()?;
            report.removed += 1;
        }
    }

    conn.execute(
        "UPDATE projects SET updated_at = ?2 WHERE id = ?1",
        params![project.id, now_iso()],
    )?;
    report.elapsed_ms = t0.elapsed().as_millis();
    Ok(report)
}

pub fn list_documents(conn: &Connection, project_id: &str) -> Result<Vec<Document>> {
    let mut stmt = conn.prepare(
        "SELECT id, project_id, rel_path, doc_type, chapter_no, title, content_hash, char_len, mtime_unix
         FROM documents WHERE project_id = ?1 ORDER BY doc_type, chapter_no, rel_path",
    )?;
    let rows = stmt.query_map([project_id], |r| {
        Ok(Document {
            id: r.get(0)?,
            project_id: r.get(1)?,
            rel_path: r.get(2)?,
            doc_type: r.get(3)?,
            chapter_no: r.get(4)?,
            title: r.get(5)?,
            content_hash: r.get(6)?,
            char_len: r.get(7)?,
            mtime_unix: r.get(8)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frontmatter_is_split_and_numbered() {
        let raw = "---\ncreated: 2026-04-27\nchapter: 7\ntitle: 镜中之影\n---\n\n# 第七章\n\n正文第一段。\n";
        let (fm, body, first_line) = split_frontmatter(raw);
        assert_eq!(first_line, 6);
        assert_eq!(parse_chapter_no("第0007章-镜中之影", &fm), Some(7));
        assert_eq!(pick_title("第0007章-镜中之影", &fm, body).as_deref(), Some("镜中之影"));
        assert!(body.starts_with("\n# 第七章"));
    }

    #[test]
    fn chapter_number_from_filename_without_frontmatter() {
        assert_eq!(parse_chapter_no("第0012章-拱宸桥的裂缝", &[]), Some(12));
        assert_eq!(parse_chapter_no("003_标题", &[]), Some(3));
        assert_eq!(parse_chapter_no("第一章 癸水降生，四柱全阴", &[]), Some(1));
        assert_eq!(parse_chapter_no("第十一章", &[]), Some(11));
        assert_eq!(parse_chapter_no("第一百零九章", &[]), Some(109));
        assert_eq!(parse_chapter_no("卷首 第一千两百三十四章", &[]), Some(1234));
        assert_eq!(parse_chapter_no("第十百章", &[]), None);
        assert_eq!(parse_chapter_no("第七章", &[("chapter".into(), "3".into())]), Some(3));
        assert_eq!(parse_chapter_no("设定", &[]), None);
    }

    #[test]
    fn chunks_respect_scenes_and_size_limit() {
        let body = "第一段。\n\n第二段。\n\n---\n\n第三段。";
        let pieces = chunk_body(body, 1);
        assert_eq!(pieces.len(), 2);
        assert_eq!(pieces[0].scene_index, 0);
        assert_eq!(pieces[1].scene_index, 1);
        assert!(pieces[0].text.contains("第一段") && pieces[0].text.contains("第二段"));
        assert!(!pieces[0].text.contains("第三段"));
        // 偏移与行号自洽
        assert_eq!(pieces[0].line_start, 1);
        assert_eq!(pieces[0].line_end, 3);
        assert_eq!(pieces[1].line_start, 7);
        let c: Vec<char> = body.chars().collect();
        let sliced: String = c[pieces[1].char_start..pieces[1].char_end].iter().collect();
        assert_eq!(sliced, "第三段。");
    }

    #[test]
    fn long_paragraphs_are_split_by_size() {
        let a = "甲".repeat(300);
        let b = "乙".repeat(300);
        let body = format!("{a}\n\n{b}");
        let pieces = chunk_body(&body, 1);
        assert_eq!(pieces.len(), 2);
        assert!(pieces.iter().all(|p| p.char_end - p.char_start <= MAX_CHUNK_CHARS));
    }

    #[test]
    fn single_long_paragraph_is_split_on_sentence_boundaries() {
        let sentence = "这是一句足够长的话，用来把段落撑到上限以上。";
        let body = sentence.repeat(40);
        let pieces = chunk_body(&body, 1);
        assert!(pieces.len() > 1, "len={}", pieces.len());
        for p in &pieces {
            let n = p.char_end - p.char_start;
            assert!(n <= MAX_CHUNK_CHARS, "chunk too big: {n}");
            assert_eq!(n, p.text.chars().count(), "偏移与文本长度必须一致");
        }
        // 原文可按偏移完整还原
        let chars: Vec<char> = body.chars().collect();
        let joined: String = pieces.iter().map(|p| chars[p.char_start..p.char_end].iter().collect::<String>()).collect();
        assert_eq!(joined, body);
    }

    #[test]
    fn every_piece_text_equals_source_slice() {
        let long = "这是一句足够长的话，用来把段落撑到上限以上。".repeat(40);
        let body = format!(
            "序章第一段。\n\n{long}\n\n---\n\n第二场第一段。\n第二场第二行。\n\n尾声。"
        );
        let pieces = chunk_body(&body, 1);
        let chars: Vec<char> = body.chars().collect();
        assert!(pieces.len() >= 4, "pieces={}", pieces.len());
        for p in &pieces {
            let slice: String = chars[p.char_start..p.char_end].iter().collect();
            assert_eq!(
                slice, p.text,
                "scene={} lines={}..{} chars={}..{}",
                p.scene_index, p.line_start, p.line_end, p.char_start, p.char_end
            );
            assert!(p.char_end - p.char_start <= MAX_CHUNK_CHARS);
            assert_eq!(
                (p.line_end - p.line_start) as usize,
                p.text.matches('\n').count(),
                "行号跨度必须等于文本内的换行数"
            );
        }
        // 分场：序章在前两段，尾声在第二场
        assert_eq!(pieces[0].scene_index, 0);
        assert_eq!(pieces.last().unwrap().scene_index, 1);
    }
}
