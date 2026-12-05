use crate::models::ExternalFileContent;
use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use tauri::{AppHandle, Manager};

/// Maps a file name / extension to a lowlight syntax-highlighting language, if it is a code/markup/config file.
fn detect_code_language(file_name: &str, ext: &str) -> Option<&'static str> {
    let lower_name = file_name.to_lowercase();

    if lower_name == "dockerfile" || lower_name.ends_with(".dockerfile") {
        return Some("dockerfile");
    }
    if lower_name == "makefile" || lower_name == "gnumakefile" {
        return Some("makefile");
    }
    if lower_name == "cmakelists.txt" {
        return Some("cmake");
    }
    if lower_name == ".env" || lower_name.starts_with(".env.") {
        return Some("ini");
    }
    if matches!(
        lower_name.as_str(),
        ".gitignore"
            | ".gitattributes"
            | ".dockerignore"
            | ".npmignore"
            | ".prettierignore"
            | ".eslintignore"
            | ".editorconfig"
    ) {
        return Some("ini");
    }
    if matches!(
        lower_name.as_str(),
        ".bashrc" | ".zshrc" | ".bash_profile" | ".profile"
    ) {
        return Some("bash");
    }
    if matches!(
        lower_name.as_str(),
        ".prettierrc" | ".eslintrc" | ".babelrc" | "tsconfig.json" | "jsconfig.json"
    ) {
        return Some("json");
    }

    match ext {
        "tsx" => Some("tsx"),
        "ts" | "mts" | "cts" => Some("typescript"),
        "jsx" => Some("jsx"),
        "js" | "mjs" | "cjs" => Some("javascript"),
        "json" | "jsonc" | "json5" => Some("json"),
        "html" | "htm" | "xhtml" | "vue" | "svelte" | "astro" => Some("html"),
        "xml" | "svg" | "plist" | "csproj" | "xaml" | "xsl" => Some("xml"),
        "css" => Some("css"),
        "scss" | "sass" => Some("scss"),
        "less" => Some("less"),
        "py" | "pyw" | "pyi" => Some("python"),
        "rs" => Some("rust"),
        "go" => Some("go"),
        "java" => Some("java"),
        "kt" | "kts" => Some("kotlin"),
        "c" | "h" => Some("c"),
        "cpp" | "cc" | "cxx" | "hpp" | "hh" | "hxx" => Some("cpp"),
        "cs" => Some("csharp"),
        "php" | "phtml" => Some("php"),
        "rb" | "rake" | "gemspec" => Some("ruby"),
        "swift" => Some("swift"),
        "dart" => Some("dart"),
        "lua" => Some("lua"),
        "r" => Some("r"),
        "pl" | "pm" => Some("perl"),
        "ex" | "exs" => Some("elixir"),
        "scala" | "sc" => Some("scala"),
        "hs" => Some("haskell"),
        "sh" | "bash" | "zsh" | "fish" => Some("bash"),
        "ps1" | "psm1" | "psd1" => Some("powershell"),
        "bat" | "cmd" => Some("dos"),
        "sql" => Some("sql"),
        "graphql" | "gql" | "prisma" => Some("graphql"),
        "proto" => Some("protobuf"),
        "yaml" | "yml" => Some("yaml"),
        "toml" => Some("toml"),
        "ini" | "cfg" | "conf" | "env" | "properties" => Some("ini"),
        "diff" | "patch" => Some("diff"),
        "cmake" => Some("cmake"),
        "wasm" | "wat" => Some("wasm"),
        "vb" => Some("vbnet"),
        "mm" | "m" => Some("objectivec"),
        "ino" => Some("arduino"),
        "md" | "markdown" | "mdx" => Some("markdown"),
        _ => None,
    }
}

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

/// Converts source code text into a single syntax-highlighted TipTap `codeBlock` document.
fn code_text_to_tiptap_json(text: &str, language: &str) -> String {
    let normalized = text.replace("\r\n", "\n");
    let code_block = if normalized.is_empty() {
        json!({
            "type": "codeBlock",
            "attrs": { "language": language }
        })
    } else {
        json!({
            "type": "codeBlock",
            "attrs": { "language": language },
            "content": [{ "type": "text", "text": normalized }]
        })
    };

    json!({
        "type": "doc",
        "content": [code_block]
    })
    .to_string()
}

/// Reads an external `.npro` (or legacy `.wpnote`), `.txt`, `.md`, or source code/text file from disk.
#[tauri::command]
pub fn read_external_file(path: String) -> Result<ExternalFileContent, String> {
    let p = Path::new(&path);
    let bytes = fs::read(p).map_err(|e| format!("Failed to read file: {e}"))?;
    let raw = String::from_utf8(bytes)
        .map_err(|_| "Cannot open binary or non-UTF-8 file as text.".to_string())?;
    if raw.contains('\0') {
        return Err("Cannot open binary file as text.".to_string());
    }
    let clean_raw = raw.strip_prefix('\u{FEFF}').unwrap_or(&raw);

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

    if ext == "npro" || ext == "wpnote" {
        let parsed: Value = serde_json::from_str(clean_raw)
            .map_err(|e| format!("Invalid .{ext} JSON: {e}"))?;
        let doc = parsed.get("doc").cloned().unwrap_or(parsed);
        let content_json = serde_json::to_string(&doc).map_err(|e| e.to_string())?;
        Ok(ExternalFileContent {
            title,
            file_path: path,
            format: ext,
            content_json,
            plain_preview: String::new(),
        })
    } else if let Some(lang) = detect_code_language(&title, &ext) {
        let content_json = code_text_to_tiptap_json(clean_raw, lang);
        let plain_preview = clean_raw.chars().take(160).collect();
        let format = if !ext.is_empty() {
            ext
        } else {
            lang.to_string()
        };
        Ok(ExternalFileContent {
            title,
            file_path: path,
            format,
            content_json,
            plain_preview,
        })
    } else {
        let content_json = plain_text_to_tiptap_json(clean_raw);
        let plain_preview = clean_raw.chars().take(160).collect();
        let format = if !ext.is_empty() {
            ext
        } else {
            "txt".to_string()
        };
        Ok(ExternalFileContent {
            title,
            file_path: path,
            format,
            content_json,
            plain_preview,
        })
    }
}

/// Returns any file paths passed as CLI arguments (e.g., Explorer "Open with").
#[tauri::command]
pub fn get_startup_files() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .filter(|arg| Path::new(arg).is_file())
        .collect()
}

/// Writes note contents to disk as either `.txt` (plain text) or `.npro`/`.wpnote` (structured JSON).
#[tauri::command]
pub fn write_external_file(path: String, format: String, content: String) -> Result<(), String> {
    let p = Path::new(&path);
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent dir: {e}"))?;
    }

    if format == "npro" || format == "wpnote" {
        let doc: Value = serde_json::from_str(&content)
            .unwrap_or_else(|_| json!({ "type": "doc", "content": [] }));
        let wrapped = json!({
            "version": 1,
            "app": "Notepad Pro",
            "doc": doc
        });
        let pretty = serde_json::to_string_pretty(&wrapped).map_err(|e| e.to_string())?;
        fs::write(p, pretty).map_err(|e| format!("Failed to write .{format} file: {e}"))?;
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

/// Deletes an external file on disk (used when upgrading a `.txt` file to `.npro`).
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
    fn roundtrip_txt_and_npro_files() {
        let tmp_dir = env::temp_dir().join("notepad_pro_fs_tests");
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

        let npro_path = tmp_dir.join("sample.npro");
        let doc_json = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [{ "type": "text", "text": "Hello" }] },
                { "type": "localImage", "attrs": { "sourcePath": "C:\\test.png", "mode": "reference" } }
            ]
        })
        .to_string();

        write_external_file(
            npro_path.to_string_lossy().to_string(),
            "npro".to_string(),
            doc_json,
        )
        .expect("write npro");

        let read_npro =
            read_external_file(npro_path.to_string_lossy().to_string()).expect("read npro");
        assert_eq!(read_npro.format, "npro");
        assert!(read_npro.content_json.contains("localImage"));
        assert!(read_npro.content_json.contains("C:\\\\test.png") || read_npro.content_json.contains("C:\\test.png"));

        let tsx_path = tmp_dir.join("Component.tsx");
        write_external_file(
            tsx_path.to_string_lossy().to_string(),
            "tsx".to_string(),
            "export const App = () => <div>Hi</div>;".to_string(),
        )
        .expect("write tsx");
        let read_tsx =
            read_external_file(tsx_path.to_string_lossy().to_string()).expect("read tsx");
        assert_eq!(read_tsx.format, "tsx");
        assert!(read_tsx.content_json.contains("\"type\":\"codeBlock\""));
        assert!(read_tsx.content_json.contains("\"language\":\"tsx\""));

        let bin_path = tmp_dir.join("binary.bin");
        fs::write(&bin_path, [0_u8, 159, 146, 150]).expect("write bin");
        assert!(read_external_file(bin_path.to_string_lossy().to_string()).is_err());

        let _ = fs::remove_dir_all(&tmp_dir);
    }
}
