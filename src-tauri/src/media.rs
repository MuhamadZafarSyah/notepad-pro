use crate::db::{self, DbState};
use crate::models::SavedMediaResult;
use base64::Engine;
use image::{ImageFormat, RgbaImage};
use rusqlite::Connection;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

fn media_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = db::app_data_dir(app)?.join("media");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create media dir: {e}"))?;
    Ok(dir)
}

/// Reads an image from the Windows clipboard and saves it as PNG in `%LOCALAPPDATA%/.../media/`.
/// Returns `Ok(None)` if the clipboard currently contains no image.
#[tauri::command]
pub fn save_clipboard_image(app: AppHandle) -> Result<Option<SavedMediaResult>, String> {
    let mut clipboard = match arboard::Clipboard::new() {
        Ok(cb) => cb,
        Err(_) => return Ok(None),
    };

    let img_data = match clipboard.get_image() {
        Ok(data) => data,
        Err(_) => return Ok(None),
    };

    let width = img_data.width as u32;
    let height = img_data.height as u32;
    let rgba = RgbaImage::from_raw(width, height, img_data.bytes.into_owned())
        .ok_or_else(|| "Failed to parse clipboard RGBA buffer".to_string())?;

    let id = Uuid::new_v4().to_string();
    let filename = format!("paste_{id}.png");
    let dest = media_dir(&app)?.join(filename);

    rgba.save_with_format(&dest, ImageFormat::Png)
        .map_err(|e| format!("Failed to save clipboard PNG: {e}"))?;

    let _ = app.asset_protocol_scope().allow_file(&dest);

    Ok(Some(SavedMediaResult {
        id,
        path: dest.to_string_lossy().to_string(),
        width,
        height,
    }))
}

/// Reads plain text from the Windows clipboard using `arboard`.
#[tauri::command]
pub fn read_clipboard_text() -> Result<Option<String>, String> {
    let mut clipboard = match arboard::Clipboard::new() {
        Ok(cb) => cb,
        Err(_) => return Ok(None),
    };
    match clipboard.get_text() {
        Ok(text) if !text.is_empty() => Ok(Some(text)),
        _ => Ok(None),
    }
}

/// Writes plain text to the Windows clipboard using `arboard`.
#[tauri::command]
pub fn write_clipboard_text(text: String) -> Result<(), String> {
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| format!("Failed to access clipboard: {e}"))?;
    clipboard
        .set_text(text)
        .map_err(|e| format!("Failed to write clipboard text: {e}"))?;
    Ok(())
}

/// Saves a base64-encoded image (e.g. from pasted web HTML) into the managed media folder.
#[tauri::command]
pub fn save_base64_image(
    app: AppHandle,
    data_url: String,
) -> Result<SavedMediaResult, String> {
    let (header, b64) = data_url
        .split_once(',')
        .ok_or_else(|| "Invalid data URL".to_string())?;

    let ext = if header.contains("image/webp") {
        "webp"
    } else if header.contains("image/jpeg") || header.contains("image/jpg") {
        "jpg"
    } else if header.contains("image/gif") {
        "gif"
    } else {
        "png"
    };

    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|e| format!("Invalid base64 image: {e}"))?;

    let id = Uuid::new_v4().to_string();
    let dest = media_dir(&app)?.join(format!("paste_{id}.{ext}"));
    fs::write(&dest, bytes).map_err(|e| format!("Failed to write image: {e}"))?;
    let _ = app.asset_protocol_scope().allow_file(&dest);

    Ok(SavedMediaResult {
        id,
        path: dest.to_string_lossy().to_string(),
        width: 0,
        height: 0,
    })
}

/// Checks existence of referenced local files and grants asset scope access for existing ones.
#[tauri::command]
pub fn check_files_exist(
    app: AppHandle,
    paths: Vec<String>,
) -> Result<HashMap<String, bool>, String> {
    let mut map = HashMap::new();
    for p in paths {
        let path_obj = Path::new(&p);
        let exists = path_obj.is_file();
        if exists {
            let _ = app.asset_protocol_scope().allow_file(path_obj);
        }
        map.insert(p, exists);
    }
    Ok(map)
}

/// Opens Windows Explorer with the given file highlighted.
#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err("File no longer exists on disk".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(format!("/select,{}", p.to_string_lossy()))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    Ok(())
}

/// Opens an external http(s) or mailto URL in the system's default browser/handler.
#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("https://")
        && !lower.starts_with("http://")
        && !lower.starts_with("mailto:")
    {
        return Err("Only http, https, or mailto links are supported.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to open link: {e}"))?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = trimmed;
    }
    Ok(())
}

/// Recursively collects all `src` / `sourcePath` media paths referenced in a TipTap JSON document.
fn collect_media_paths(node: &Value, out: &mut HashSet<String>) {
    match node {
        Value::Object(map) => {
            if let Some(attrs) = map.get("attrs").and_then(|v| v.as_object()) {
                if let Some(src) = attrs.get("sourcePath").and_then(|v| v.as_str()) {
                    if !src.is_empty() {
                        out.insert(src.to_string());
                    }
                }
            }
            for v in map.values() {
                collect_media_paths(v, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_media_paths(v, out);
            }
        }
        _ => {}
    }
}

/// Deletes managed media files in `%LOCALAPPDATA%/.../media` that are not referenced by any note.
pub fn cleanup_orphan_media_with_conn(
    app: &AppHandle,
    conn: &Connection,
) -> Result<usize, String> {
    let mdir = media_dir(app)?;
    let mut stmt = conn
        .prepare("SELECT content_json FROM notes")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?;

    let mut referenced_names = HashSet::new();
    for raw in rows.flatten() {
        if let Ok(json) = serde_json::from_str::<Value>(&raw) {
            let mut paths = HashSet::new();
            collect_media_paths(&json, &mut paths);
            for p in paths {
                if let Some(fname) = Path::new(&p).file_name().and_then(|s| s.to_str()) {
                    referenced_names.insert(fname.to_lowercase());
                }
            }
        }
    }

    let mut removed = 0;
    if let Ok(entries) = fs::read_dir(&mdir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if let Some(fname) = path.file_name().and_then(|s| s.to_str()) {
                    if !referenced_names.contains(&fname.to_lowercase()) && fs::remove_file(&path).is_ok()
                    {
                        removed += 1;
                    }
                }
            }
        }
    }

    Ok(removed)
}

#[tauri::command]
pub fn run_media_cleanup(app: AppHandle, db: State<'_, DbState>) -> Result<usize, String> {
    let conn = db.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    cleanup_orphan_media_with_conn(&app, &conn)
}

/// Reads a local image file (up to 15 MB) as a base64 data URI for standalone HTML export.
#[tauri::command]
pub fn read_image_as_data_url(path: String) -> Result<String, String> {
    let p = Path::new(&path);
    if !p.is_file() {
        return Err("Image file not found on disk".to_string());
    }
    let meta = fs::metadata(p).map_err(|e| format!("Failed to stat image: {e}"))?;
    if meta.len() > 15 * 1024 * 1024 {
        return Err("Image exceeds 15 MB embed limit".to_string());
    }

    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        _ => return Err("Unsupported image format".to_string()),
    };

    let bytes = fs::read(p).map_err(|e| format!("Failed to read image: {e}"))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{b64}"))
}

const MAX_SHARED_MEDIA_BYTES: usize = 50 * 1024 * 1024;

fn sanitize_media_ext(raw_ext: &str) -> String {
    let cleaned: String = raw_ext
        .trim()
        .trim_start_matches('.')
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(10)
        .collect::<String>()
        .to_lowercase();
    if cleaned.is_empty() {
        "bin".to_string()
    } else {
        cleaned
    }
}

/// Reads raw bytes of a local media file (up to 50 MiB) for encrypted cloud sharing.
#[tauri::command]
pub fn read_media_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let p = Path::new(&path);
    if !p.is_file() {
        return Err("Media file not found on disk".to_string());
    }
    let meta = fs::metadata(p).map_err(|e| format!("Failed to stat media file: {e}"))?;
    if meta.len() > MAX_SHARED_MEDIA_BYTES as u64 {
        return Err("Media file exceeds 50 MiB share limit".to_string());
    }
    let bytes = fs::read(p).map_err(|e| format!("Failed to read media file: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Saves decrypted shared media bytes into the managed media folder and returns the local file path.
#[tauri::command]
pub fn save_shared_media_bytes(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<SavedMediaResult, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(data) => data,
        tauri::ipc::InvokeBody::Json(_) => {
            return Err("Expected raw binary media payload".to_string())
        }
    };
    if bytes.is_empty() {
        return Err("Shared media payload is empty".to_string());
    }
    if bytes.len() > MAX_SHARED_MEDIA_BYTES {
        return Err("Shared media payload exceeds 50 MiB limit".to_string());
    }

    let raw_ext = request
        .headers()
        .get("x-ext")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("bin");
    let ext = sanitize_media_ext(raw_ext);
    let id = Uuid::new_v4().to_string();
    let dest = media_dir(&app)?.join(format!("shared_{id}.{ext}"));

    fs::write(&dest, bytes).map_err(|e| format!("Failed to save shared media: {e}"))?;
    let _ = app.asset_protocol_scope().allow_file(&dest);

    Ok(SavedMediaResult {
        id,
        path: dest.to_string_lossy().to_string(),
        width: 0,
        height: 0,
    })
}

#[cfg(test)]
mod tests {
    use super::sanitize_media_ext;

    #[test]
    fn sanitizes_shared_media_extension() {
        assert_eq!(sanitize_media_ext(".PNG"), "png");
        assert_eq!(sanitize_media_ext("../mp4"), "mp4");
        assert_eq!(sanitize_media_ext("..."), "bin");
    }
}
