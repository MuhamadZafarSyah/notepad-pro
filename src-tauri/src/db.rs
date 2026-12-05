use crate::media;
use crate::models::{Group, Note, SessionState, WorkspaceState};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

pub struct DbState(pub Mutex<Connection>);

/// Returns the app's local data directory, migrating from legacy WinPad data if present.
pub fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed to resolve app_local_data_dir: {e}"))?;

    if !dir.join("app.db").exists() {
        if let Some(parent) = dir.parent() {
            let legacy_dir = parent.join("com.winpad.notepad");
            if legacy_dir.join("app.db").is_file() {
                let _ = fs::create_dir_all(&dir);
                let _ = fs::copy(legacy_dir.join("app.db"), dir.join("app.db"));
                let legacy_media = legacy_dir.join("media");
                let new_media = dir.join("media");
                if legacy_media.is_dir() {
                    let _ = fs::create_dir_all(&new_media);
                    if let Ok(entries) = fs::read_dir(&legacy_media) {
                        for entry in entries.flatten() {
                            let src = entry.path();
                            if src.is_file() {
                                if let Some(name) = src.file_name() {
                                    let _ = fs::copy(&src, new_media.join(name));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {e}"))?;
    Ok(dir)
}

/// Initializes SQLite tables and returns an open connection wrapped in `DbState`.
pub fn init_db(app: &AppHandle) -> Result<DbState, String> {
    let data_dir = app_data_dir(app)?;
    let db_path = data_dir.join("app.db");
    let conn = Connection::open(&db_path).map_err(|e| format!("Failed to open SQLite: {e}"))?;

    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;

        CREATE TABLE IF NOT EXISTS groups (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            group_id TEXT NULL REFERENCES groups(id) ON DELETE SET NULL,
            pinned INTEGER NOT NULL DEFAULT 0,
            file_path TEXT NULL,
            format TEXT NOT NULL DEFAULT 'npro',
            content_json TEXT NOT NULL,
            plain_preview TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_state (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        ",
    )
    .map_err(|e| format!("Failed to initialize schema: {e}"))?;

    let _ = conn.execute(
        "UPDATE notes SET format = 'npro' WHERE format = 'wpnote' AND (file_path IS NULL OR LOWER(file_path) NOT LIKE '%.wpnote')",
        [],
    );

    Ok(DbState(Mutex::new(conn)))
}

#[tauri::command]
pub fn get_workspace_state(db: State<'_, DbState>) -> Result<WorkspaceState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;

    let mut group_stmt = conn
        .prepare("SELECT id, name, sort_order, created_at FROM groups ORDER BY sort_order ASC, created_at ASC")
        .map_err(|e| e.to_string())?;
    let groups = group_stmt
        .query_map([], |row| {
            Ok(Group {
                id: row.get(0)?,
                name: row.get(1)?,
                sort_order: row.get(2)?,
                created_at: row.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut note_stmt = conn
        .prepare(
            "SELECT id, title, group_id, pinned, file_path, format, content_json, plain_preview, updated_at, created_at
             FROM notes
             ORDER BY pinned DESC, updated_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let notes = note_stmt
        .query_map([], |row| {
            Ok(Note {
                id: row.get(0)?,
                title: row.get(1)?,
                group_id: row.get(2)?,
                pinned: row.get::<_, i64>(3)? != 0,
                file_path: row.get(4)?,
                format: row.get(5)?,
                content_json: row.get(6)?,
                plain_preview: row.get(7)?,
                updated_at: row.get(8)?,
                created_at: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let session_json: Option<String> = conn
        .query_row(
            "SELECT value FROM app_state WHERE key = 'session'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let session = match session_json {
        Some(raw) => serde_json::from_str::<SessionState>(&raw).unwrap_or_default(),
        None => SessionState::default(),
    };

    Ok(WorkspaceState {
        groups,
        notes,
        session,
    })
}

#[tauri::command]
pub fn create_group(db: State<'_, DbState>, name: String) -> Result<Group, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Group name cannot be empty".to_string());
    }
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let max_order: i64 = conn
        .query_row("SELECT COALESCE(MAX(sort_order), -1) FROM groups", [], |r| r.get(0))
        .unwrap_or(-1);

    let group = Group {
        id: Uuid::new_v4().to_string(),
        name: trimmed.to_string(),
        sort_order: max_order + 1,
        created_at: Utc::now().to_rfc3339(),
    };

    conn.execute(
        "INSERT INTO groups (id, name, sort_order, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![group.id, group.name, group.sort_order, group.created_at],
    )
    .map_err(|e| e.to_string())?;

    Ok(group)
}

#[tauri::command]
pub fn rename_group(db: State<'_, DbState>, id: String, name: String) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Group name cannot be empty".to_string());
    }
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "UPDATE groups SET name = ?1 WHERE id = ?2",
        params![trimmed, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn delete_group(db: State<'_, DbState>, id: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute("UPDATE notes SET group_id = NULL WHERE group_id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM groups WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn reorder_groups(db: State<'_, DbState>, ordered_ids: Vec<String>) -> Result<(), String> {
    let mut conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for (idx, group_id) in ordered_ids.iter().enumerate() {
        tx.execute(
            "UPDATE groups SET sort_order = ?1 WHERE id = ?2",
            params![idx as i64, group_id],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn upsert_note(db: State<'_, DbState>, note: Note) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "INSERT INTO notes (id, title, group_id, pinned, file_path, format, content_json, plain_preview, updated_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            group_id = excluded.group_id,
            pinned = excluded.pinned,
            file_path = excluded.file_path,
            format = excluded.format,
            content_json = excluded.content_json,
            plain_preview = excluded.plain_preview,
            updated_at = excluded.updated_at",
        params![
            note.id,
            note.title,
            note.group_id,
            if note.pinned { 1 } else { 0 },
            note.file_path,
            note.format,
            note.content_json,
            note.plain_preview,
            note.updated_at,
            note.created_at
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn delete_note(app: AppHandle, db: State<'_, DbState>, id: String) -> Result<usize, String> {
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute("DELETE FROM notes WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    let removed = media::cleanup_orphan_media_with_conn(&app, &conn).unwrap_or(0);
    Ok(removed)
}

#[tauri::command]
pub fn set_note_group(
    db: State<'_, DbState>,
    note_id: String,
    group_id: Option<String>,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "UPDATE notes SET group_id = ?1, updated_at = ?2 WHERE id = ?3",
        params![group_id, Utc::now().to_rfc3339(), note_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn set_note_pinned(db: State<'_, DbState>, note_id: String, pinned: bool) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "UPDATE notes SET pinned = ?1 WHERE id = ?2",
        params![if pinned { 1 } else { 0 }, note_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn save_session_state(db: State<'_, DbState>, session: SessionState) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let raw = serde_json::to_string(&session).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO app_state (key, value) VALUES ('session', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![raw],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
