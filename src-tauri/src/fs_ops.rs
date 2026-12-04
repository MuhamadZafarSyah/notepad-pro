use crate::models::ExternalFileContent;
use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use tauri::{AppHandle, Manager};

/// Converts plain text lines into a valid TipTap JSON document string.
fn plain_text_to_tiptap_json(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n");
    let lines: Vec<Value> = if normalized.is_empty() {
        vec![json!({ "type": "paragraph" })]
    } else {
        normalized
            .split('\n')
            .map(|line| {
                if line.is_empty() {
                    json!({ "type": "paragraph" })
                } else {
                    json!({
                        "type": "paragraph",
                        "content": [{ "type": "text", "text": line }]
                    })
                }
            })
            .collect()
    };

    json!({
        "type": "doc",
        "content": lines
    })
    .to_string()
}

/// Reads an external `.txt`, `.md`, or `.wpnote` file from disk.
#[tauri::command]
pub fn read_external_file(path: String) -> Result<ExternalFileContent, String> {
    let p = Path::new(&path);
    let raw = fs::read_to_string(p).map_err(|e| format!("Failed to read file: {e}"))?;
    let title = p
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled")
        .to_string();

    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();

    if ext == "wpnote" {
        let parsed: Value =
            serde_json::from_str(&raw).map_err(|e| format!("Invalid .wpnote JSON: {e}"))?;
        let doc = parsed.get("doc").cloned().unwrap_or(parsed);
        let content_json = serde_json::to_string(&doc).map_err(|e| e.to_string())?;
        Ok(ExternalFileContent {
            title,
            file_path: path,
            format: "wpnote".to_string(),
            content_json,
            plain_preview: String::new(),
        })
    } else {
        let content_json = plain_text_to_tiptap_json(&raw);
        let plain_preview = raw.chars().take(160).collect();
        Ok(ExternalFileContent {
            title,
            file_path: path,
            format: if ext == "md" { "md" } else { "txt" }.to_string(),
            content_json,
            plain_preview,
        })
    }
}

/// Writes note contents to disk as either `.txt` (plain text) or `.wpnote` (structured JSON).
#[tauri::command]
pub fn write_external_file(path: String, format: String, content: String) -> Result<(), String> {
    let p = Path::new(&path);
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent dir: {e}"))?;
    }

    if format == "wpnote" {
        let doc: Value = serde_json::from_str(&content)
            .unwrap_or_else(|_| json!({ "type": "doc", "content": [] }));
        let wrapped = json!({
            "version": 1,
            "app": "WinPad",
            "doc": doc
        });
        let pretty = serde_json::to_string_pretty(&wrapped).map_err(|e| e.to_string())?;
        fs::write(p, pretty).map_err(|e| format!("Failed to write .wpnote file: {e}"))?;
    } else {
        fs::write(p, content).map_err(|e| format!("Failed to write text file: {e}"))?;
    }

    Ok(())
}

/// Grants Tauri's asset protocol access to a specific file path selected/dropped by the user.
#[tauri::command]
pub fn allow_asset_path(app: AppHandle, path: String) -> Result<bool, String> {
    let p = Path::new(&path);
    if p.is_file() {
        app.asset_protocol_scope()
            .allow_file(p)
            .map_err(|e| format!("Failed to allow asset path: {e}"))?;
        Ok(true)
    } else {
        Ok(false)
    }
}

/// Deletes an external file on disk (used when upgrading a `.txt` file to `.wpnote`).
#[tauri::command]
pub fn delete_external_file(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if p.is_file() {
        fs::remove_file(p).map_err(|e| format!("Failed to remove file: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    #[test]
    fn roundtrip_txt_and_wpnote_files() {
        let tmp_dir = env::temp_dir().join("winpad_fs_tests");
        let _ = fs::create_dir_all(&tmp_dir);

        let txt_path = tmp_dir.join("sample.txt");
        write_external_file(
            txt_path.to_string_lossy().to_string(),
            "txt".to_string(),
            "Line 1\nLine 2".to_string(),
        )
        .expect("write txt");

        let read_txt =
            read_external_file(txt_path.to_string_lossy().to_string()).expect("read txt");
        assert_eq!(read_txt.format, "txt");
        assert!(read_txt.content_json.contains("Line 1"));
        assert!(read_txt.content_json.contains("Line 2"));

        let wp_path = tmp_dir.join("sample.wpnote");
        let doc_json = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [{ "type": "text", "text": "Hello" }] },
                { "type": "localImage", "attrs": { "sourcePath": "C:\\test.png", "mode": "reference" } }
            ]
        })
        .to_string();

        write_external_file(
            wp_path.to_string_lossy().to_string(),
            "wpnote".to_string(),
            doc_json,
        )
        .expect("write wpnote");

        let read_wp =
            read_external_file(wp_path.to_string_lossy().to_string()).expect("read wpnote");
        assert_eq!(read_wp.format, "wpnote");
        assert!(read_wp.content_json.contains("localImage"));
        assert!(read_wp.content_json.contains("C:\\\\test.png") || read_wp.content_json.contains("C:\\test.png"));

        let _ = fs::remove_dir_all(&tmp_dir);
    }
}
