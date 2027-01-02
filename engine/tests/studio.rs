use novel_memory_engine::{add_project, call, index_project, open_memory};
use serde_json::json;
use std::fs;

#[test]
fn index_catalog_is_optional_and_matches_project_show() {
    let root = std::env::temp_dir().join(format!("ns-index-catalog-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let mut db = open_memory().unwrap();
    fs::create_dir(root.join("正文")).unwrap();
    fs::write(root.join("正文/第二章.md"), "群山有雪。").unwrap();
    let book = add_project(&db, &root).unwrap();

    let report = call(&mut db, "index_project", &json!({"project": book.id})).unwrap();
    assert_eq!(report["updated"], 1);
    assert!(report.get("catalog").is_none());

    let report = call(&mut db, "index_project", &json!({
        "project": book.id, "include_catalog": true
    })).unwrap();
    let shown = call(&mut db, "project_show", &json!({"project": book.id})).unwrap();
    assert_eq!(report["unchanged"], 1);
    assert_eq!(report["catalog"], shown);

    // An unchanged hash with a stale chapter number must still be repaired.
    db.execute("UPDATE documents SET chapter_no = 9 WHERE project_id = ?1", [&book.id]).unwrap();
    let report = call(&mut db, "index_project", &json!({
        "project": book.id, "include_catalog": "true"
    })).unwrap();
    assert_eq!(report["updated"], 1);
    assert_eq!(report["catalog"]["documents"][0]["chapter_no"], 2);

    fs::write(root.join("正文/第三章.md"), "山间晴。").unwrap();
    assert!(call(&mut db, "index_project", &json!({
        "project": book.id, "include_catalog": []
    })).is_err());
    let shown = call(&mut db, "project_show", &json!({"project": book.id})).unwrap();
    assert_eq!(shown["documents"].as_array().unwrap().len(), 1);
    let report = call(&mut db, "index_project", &json!({
        "project": book.id, "include_catalog": false
    })).unwrap();
    assert_eq!(report["updated"], 1);
    assert!(report.get("catalog").is_none());

    let definitions = novel_memory_engine::tool_defs();
    for (name, expected) in [("index_project", true), ("project_show", false)] {
        let tool = definitions.iter().find(|t| t["name"] == name).unwrap();
        assert_eq!(tool["inputSchema"]["properties"].get("include_catalog").is_some(), expected);
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn rename_keeps_the_project_identity_and_index() {
    let mut db = open_memory().unwrap();
    let temp = std::env::temp_dir().join(format!("ns-move-{}", std::process::id()));
    let before = temp.join("First");
    let after = temp.join("Second");
    fs::create_dir_all(&before).unwrap();
    fs::write(before.join("notes.md"), "A letter").unwrap();
    let book = add_project(&db, &before).unwrap();
    index_project(&mut db, &book).unwrap();
    fs::rename(&before, &after).unwrap();
    let changed = call(&mut db, "project_relocate", &json!({
        "project": book.id, "previous": book.root_path, "root": after
    })).unwrap();
    assert_eq!(changed["id"], book.id);
    assert_eq!(changed["name"], "Second");
    assert_eq!(add_project(&db, &after).unwrap().id, book.id);
    let read = call(&mut db, "project_show", &json!({"project":book.id})).unwrap();
    assert_eq!(read["documents"].as_array().unwrap().len(), 1);
    fs::remove_dir_all(temp).unwrap();
}

#[test]
fn chinese_chapter_reindex_preserves_only_valid_evidence_and_handles_undo() {
    let mut db = open_memory().unwrap();
    let root = std::env::temp_dir().join(format!("ns-evidence-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    fs::create_dir(root.join("正文")).unwrap();
    let file = root.join("正文/第二章.md");
    fs::write(&file, "群山有雪。").unwrap();
    fs::write(root.join("正文/第二章-异稿.md"), "群山有雪。").unwrap();
    let project = add_project(&db, &root).unwrap();
    index_project(&mut db, &project).unwrap();
    let id = &project.id;
    call(
        &mut db,
        "event_add",
        &json!({"project":id,"summary":"初雪","chapter":2,
        "quote":"群山有雪","rel_path":"正文/第二章.md"}),
    )
    .unwrap();
    for (text, linked) in [
        ("前文。\n\n群山有雪。", true),
        ("山间晴。", false),
        ("群山有雪。", true),
    ] {
        fs::write(&file, text).unwrap();
        index_project(&mut db, &project).unwrap();
        let events = call(&mut db, "events_list", &json!({"project":id,"at":2})).unwrap();
        assert_eq!(
            events[0]["rel_path"].as_str(),
            linked.then_some("正文/第二章.md")
        );
        assert_eq!(events[0]["evidence_quote"], "群山有雪");
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn snapshot_hides_later_people_biographies_aliases_and_undated_events() {
    let mut db = open_memory().unwrap();
    let p = add_project(&db, std::path::Path::new(".")).unwrap();
    let id = &p.id;
    for (name, chapter) in [("甲", 1), ("乙", 7)] {
        call(
            &mut db,
            "entity_add",
            &json!({"project":id,"name":name,
            "summary":"结局", "aliases":"真名"}),
        )
        .unwrap();
        call(
            &mut db,
            "state_add",
            &json!({"project":id, "entity":name,
            "field":"所在", "value":"山顶", "chapter":chapter}),
        )
        .unwrap();
        call(
            &mut db,
            "event_add",
            &json!({"project":id, "summary":name, "chapter":chapter}),
        )
        .unwrap();
    }
    call(
        &mut db,
        "event_add",
        &json!({"project":id,"summary":"未标时间"}),
    )
    .unwrap();
    let snap = call(&mut db, "memory_snapshot", &json!({"project":id,"at":6})).unwrap();
    assert_eq!(snap["entities"].as_array().unwrap().len(), 1);
    assert_eq!(snap["events"].as_array().unwrap().len(), 1);
    for spoiler in ["乙", "结局", "真名", "未标时间"] {
        assert!(!snap.to_string().contains(spoiler));
    }
    let full = call(&mut db, "memory_snapshot", &json!({"project":id})).unwrap();
    assert_eq!(full["entities"].as_array().unwrap().len(), 2);
    assert_eq!(full["events"].as_array().unwrap().len(), 3);
    let filtered = call(
        &mut db,
        "events_list",
        &json!({"project":id,"chapter_min":7,"at":7,"limit":1}),
    )
    .unwrap();
    assert_eq!(filtered[0]["summary"], "乙");
}
