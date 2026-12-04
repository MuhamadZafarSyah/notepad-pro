use crate::models::{AiPullProgress, AiStreamEvent, LocalAiStatus};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub struct AiCancelState(pub Mutex<HashMap<String, Arc<AtomicBool>>>);

impl Default for AiCancelState {
    fn default() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

fn find_ollama_exe() -> Option<PathBuf> {
    if let Ok(out) = hidden_command("where").arg("ollama").output() {
        if out.status.success() {
            let line = String::from_utf8_lossy(&out.stdout)
                .lines()
                .next()
                .unwrap_or("")
                .trim()
                .to_string();
            if !line.is_empty() {
                return Some(PathBuf::from(line));
            }
        }
    }
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        let candidate = PathBuf::from(local_app)
            .join("Programs")
            .join("Ollama")
            .join("ollama.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn find_foundry_exe() -> Option<PathBuf> {
    if let Ok(out) = hidden_command("where").arg("foundry").output() {
        if out.status.success() {
            let line = String::from_utf8_lossy(&out.stdout)
                .lines()
                .next()
                .unwrap_or("")
                .trim()
                .to_string();
            if !line.is_empty() {
                return Some(PathBuf::from(line));
            }
        }
    }
    None
}

fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

async fn fetch_ollama_models(client: &reqwest::Client, base_url: &str) -> Option<Vec<String>> {
    let url = format!("{}/api/tags", base_url.trim_end_matches('/'));
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body = resp.text().await.ok()?;
    let json: Value = serde_json::from_str(&body).ok()?;
    let models = json
        .get("models")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|m| m.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    Some(models)
}

async fn fetch_openai_models(client: &reqwest::Client, base_url: &str) -> Option<Vec<String>> {
    let clean = base_url.trim_end_matches('/');
    let url = if clean.ends_with("/v1") {
        format!("{clean}/models")
    } else {
        format!("{clean}/v1/models")
    };
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body = resp.text().await.ok()?;
    let json: Value = serde_json::from_str(&body).ok()?;
    let models = json
        .get("data")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|m| m.get("id").and_then(|n| n.as_str()).map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    Some(models)
}

fn discover_foundry_endpoint() -> Option<String> {
    let foundry = find_foundry_exe()?;
    let out = hidden_command(foundry.to_string_lossy().as_ref())
        .args(["service", "status"])
        .output()
        .ok()?;
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    for token in text.split_whitespace() {
        let cleaned = token.trim_matches(|c: char| !c.is_alphanumeric() && c != ':' && c != '/' && c != '.');
        if cleaned.starts_with("http://127.0.0.1:") || cleaned.starts_with("http://localhost:") {
            return Some(cleaned.trim_end_matches('/').to_string());
        }
    }
    None
}

#[tauri::command]
pub async fn detect_local_ai(custom_endpoint: Option<String>) -> Result<LocalAiStatus, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(2))
        .build()
        .map_err(|e| e.to_string())?;

    if let Some(ep) = custom_endpoint.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        if let Some(models) = fetch_ollama_models(&client, ep).await {
            return Ok(LocalAiStatus {
                provider: "ollama".to_string(),
                endpoint: ep.trim_end_matches('/').to_string(),
                running: true,
                installed_cli: find_ollama_exe().map(|_| "ollama".to_string()),
                models,
            });
        }
        if let Some(models) = fetch_openai_models(&client, ep).await {
            return Ok(LocalAiStatus {
                provider: "custom".to_string(),
                endpoint: ep.trim_end_matches('/').to_string(),
                running: true,
                installed_cli: None,
                models,
            });
        }
    }

    // 1. Ollama default port
    let ollama_ep = "http://127.0.0.1:11434";
    if let Some(models) = fetch_ollama_models(&client, ollama_ep).await {
        return Ok(LocalAiStatus {
            provider: "ollama".to_string(),
            endpoint: ollama_ep.to_string(),
            running: true,
            installed_cli: Some("ollama".to_string()),
            models,
        });
    }

    // 2. Microsoft Foundry Local
    if let Some(foundry_ep) = discover_foundry_endpoint() {
        if let Some(models) = fetch_openai_models(&client, &foundry_ep).await {
            return Ok(LocalAiStatus {
                provider: "foundry".to_string(),
                endpoint: foundry_ep,
                running: true,
                installed_cli: Some("foundry".to_string()),
                models,
            });
        }
    }

    // 3. LM Studio default port
    let lms_ep = "http://127.0.0.1:1234";
    if let Some(models) = fetch_openai_models(&client, lms_ep).await {
        return Ok(LocalAiStatus {
            provider: "lmstudio".to_string(),
            endpoint: lms_ep.to_string(),
            running: true,
            installed_cli: None,
            models,
        });
    }

    // Not running — report if CLI is installed on system
    if find_ollama_exe().is_some() {
        return Ok(LocalAiStatus {
            provider: "ollama".to_string(),
            endpoint: ollama_ep.to_string(),
            running: false,
            installed_cli: Some("ollama".to_string()),
            models: Vec::new(),
        });
    }
    if find_foundry_exe().is_some() {
        return Ok(LocalAiStatus {
            provider: "foundry".to_string(),
            endpoint: String::new(),
            running: false,
            installed_cli: Some("foundry".to_string()),
            models: Vec::new(),
        });
    }

    Ok(LocalAiStatus {
        provider: "none".to_string(),
        endpoint: String::new(),
        running: false,
        installed_cli: None,
        models: Vec::new(),
    })
}

#[tauri::command]
pub async fn start_local_ai_service() -> Result<LocalAiStatus, String> {
    if let Some(ollama_path) = find_ollama_exe() {
        let _ = hidden_command(ollama_path.to_string_lossy().as_ref())
            .arg("serve")
            .spawn();
        tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
    } else if let Some(foundry_path) = find_foundry_exe() {
        let _ = hidden_command(foundry_path.to_string_lossy().as_ref())
            .args(["service", "start"])
            .output();
        tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
    }
    detect_local_ai(None).await
}

#[tauri::command]
pub async fn install_ollama_via_winget(app: AppHandle) -> Result<LocalAiStatus, String> {
    let _ = app.emit(
        "ai-pull-progress",
        AiPullProgress {
            status: "Downloading & installing Ollama via winget...".to_string(),
            percent: None,
            detail: Some("Please wait".to_string()),
            done: false,
        },
    );

    let app_clone = app.clone();
    let success = tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let mut child = hidden_command("winget")
            .args([
                "install",
                "--id",
                "Ollama.Ollama",
                "-e",
                "--accept-package-agreements",
                "--accept-source-agreements",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Failed to run winget: {e}"))?;

        if let Some(mut stdout) = child.stdout.take() {
            let mut buf = [0u8; 512];
            let mut pending = String::new();
            while let Ok(n) = stdout.read(&mut buf) {
                if n == 0 {
                    break;
                }
                pending.push_str(&String::from_utf8_lossy(&buf[..n]));
                while let Some(pos) = pending.find(['\r', '\n']) {
                    let line = pending[..pos].trim().to_string();
                    pending = pending[pos + 1..].to_string();
                    if line.is_empty() {
                        continue;
                    }
                    let pct = line
                        .split_whitespace()
                        .find_map(|tok| tok.strip_suffix('%').and_then(|num| num.parse::<u8>().ok()))
                        .map(|p| p.min(100));
                    let clean_line: String = line
                        .chars()
                        .filter(|c| c.is_ascii_graphic() || *c == ' ')
                        .collect();
                    let trimmed = clean_line.trim();
                    if !trimmed.is_empty() && !trimmed.chars().all(|c| "-\\|/█▒ ".contains(c)) {
                        let _ = app_clone.emit(
                            "ai-pull-progress",
                            AiPullProgress {
                                status: "Installing Ollama...".to_string(),
                                percent: pct,
                                detail: Some(trimmed.chars().take(60).collect()),
                                done: false,
                            },
                        );
                    }
                }
            }
        }

        let st = child.wait().map_err(|e| format!("Winget wait error: {e}"))?;
        Ok(st.success())
    })
    .await
    .map_err(|e| e.to_string())??;

    if !success && find_ollama_exe().is_none() {
        return Err(
            "Winget installation did not complete. Please try installing Ollama manually."
                .to_string(),
        );
    }

    let _ = app.emit(
        "ai-pull-progress",
        AiPullProgress {
            status: "Starting local AI service...".to_string(),
            percent: Some(100),
            detail: None,
            done: false,
        },
    );

    start_local_ai_service().await
}

fn format_bytes(bytes: u64) -> String {
    if bytes >= 1024 * 1024 * 1024 {
        format!("{:.2} GB", bytes as f64 / (1024.0 * 1024.0 * 1024.0))
    } else {
        format!("{:.0} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}

#[tauri::command]
pub async fn pull_ollama_model(app: AppHandle, model: String) -> Result<LocalAiStatus, String> {
    let _ = app.emit(
        "ai-pull-progress",
        AiPullProgress {
            status: format!("Connecting to Ollama for {model}..."),
            percent: None,
            detail: None,
            done: false,
        },
    );

    // Ensure Ollama service is running first
    let status = detect_local_ai(None).await?;
    if !status.running {
        let started = start_local_ai_service().await?;
        if !started.running {
            return Err("Ollama service is not running.".to_string());
        }
    }

    let client = reqwest::Client::new();
    let payload = json!({ "name": model, "stream": true }).to_string();
    let mut resp = client
        .post("http://127.0.0.1:11434/api/pull")
        .header("Content-Type", "application/json")
        .body(payload)
        .send()
        .await
        .map_err(|e| format!("Failed to pull model: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Ollama pull failed with status {}", resp.status()));
    }

    let mut buffer = String::new();
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        buffer.push_str(&String::from_utf8_lossy(&chunk));
        while let Some(nl) = buffer.find('\n') {
            let line = buffer[..nl].trim().to_string();
            buffer = buffer[nl + 1..].to_string();
            if line.is_empty() {
                continue;
            }
            if let Ok(val) = serde_json::from_str::<Value>(&line) {
                if let Some(err) = val.get("error").and_then(|e| e.as_str()) {
                    return Err(err.to_string());
                }
                let st = val
                    .get("status")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Downloading...")
                    .to_string();
                let completed = val.get("completed").and_then(|v| v.as_u64()).unwrap_or(0);
                let total = val.get("total").and_then(|v| v.as_u64()).unwrap_or(0);
                let percent = if total > 0 {
                    Some(((completed as f64 / total as f64) * 100.0).min(100.0) as u8)
                } else {
                    None
                };
                let detail = if total > 0 {
                    Some(format!("{} / {}", format_bytes(completed), format_bytes(total)))
                } else {
                    None
                };
                let _ = app.emit(
                    "ai-pull-progress",
                    AiPullProgress {
                        status: st,
                        percent,
                        detail,
                        done: false,
                    },
                );
            }
        }
    }

    let _ = app.emit(
        "ai-pull-progress",
        AiPullProgress {
            status: "Ready".to_string(),
            percent: Some(100),
            detail: None,
            done: true,
        },
    );

    detect_local_ai(None).await
}

#[tauri::command]
pub async fn ai_chat_stream(
    app: AppHandle,
    cancel_state: State<'_, AiCancelState>,
    request_id: String,
    endpoint: String,
    provider: String,
    model: String,
    system_prompt: String,
    user_prompt: String,
) -> Result<String, String> {
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut guard = cancel_state
            .0
            .lock()
            .map_err(|_| "AI cancel lock poisoned".to_string())?;
        guard.insert(request_id.clone(), cancel_flag.clone());
    }

    let result = run_stream(
        &app,
        &cancel_flag,
        &request_id,
        &endpoint,
        &provider,
        &model,
        &system_prompt,
        &user_prompt,
    )
    .await;

    if let Ok(mut guard) = cancel_state.0.lock() {
        guard.remove(&request_id);
    }

    result
}

#[tauri::command]
pub fn cancel_ai_stream(
    cancel_state: State<'_, AiCancelState>,
    request_id: String,
) -> Result<(), String> {
    if let Ok(guard) = cancel_state.0.lock() {
        if let Some(flag) = guard.get(&request_id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
    Ok(())
}

async fn run_stream(
    app: &AppHandle,
    cancel_flag: &AtomicBool,
    request_id: &str,
    endpoint: &str,
    provider: &str,
    model: &str,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<String, String> {
    let client = reqwest::Client::new();
    let clean_ep = endpoint.trim_end_matches('/');
    let is_ollama = provider == "ollama";

    let (url, body) = if is_ollama {
        (
            format!("{clean_ep}/api/chat"),
            json!({
                "model": model,
                "stream": true,
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": user_prompt }
                ]
            })
            .to_string(),
        )
    } else {
        let chat_url = if clean_ep.ends_with("/v1") {
            format!("{clean_ep}/chat/completions")
        } else {
            format!("{clean_ep}/v1/chat/completions")
        };
        (
            chat_url,
            json!({
                "model": model,
                "stream": true,
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": user_prompt }
                ]
            })
            .to_string(),
        )
    };

    let mut resp = client
        .post(&url)
        .header("Content-Type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Could not connect to local AI at {clean_ep}: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!("Local AI error ({status}): {err_body}"));
    }

    let mut accumulated = String::new();
    let mut buffer = String::new();

    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        if cancel_flag.load(Ordering::Relaxed) {
            break;
        }
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        while let Some(nl) = buffer.find('\n') {
            let line = buffer[..nl].trim().to_string();
            buffer = buffer[nl + 1..].to_string();
            if line.is_empty() {
                continue;
            }

            if is_ollama {
                if let Ok(val) = serde_json::from_str::<Value>(&line) {
                    if let Some(delta) = val
                        .get("message")
                        .and_then(|m| m.get("content"))
                        .and_then(|c| c.as_str())
                    {
                        accumulated.push_str(delta);
                        let _ = app.emit(
                            "ai-stream",
                            AiStreamEvent {
                                request_id: request_id.to_string(),
                                delta: delta.to_string(),
                                done: false,
                            },
                        );
                    }
                    if val.get("done").and_then(|d| d.as_bool()) == Some(true) {
                        let _ = app.emit(
                            "ai-stream",
                            AiStreamEvent {
                                request_id: request_id.to_string(),
                                delta: String::new(),
                                done: true,
                            },
                        );
                        return Ok(accumulated);
                    }
                }
            } else if let Some(data) = line.strip_prefix("data:") {
                let trimmed = data.trim();
                if trimmed == "[DONE]" {
                    let _ = app.emit(
                        "ai-stream",
                        AiStreamEvent {
                            request_id: request_id.to_string(),
                            delta: String::new(),
                            done: true,
                        },
                    );
                    return Ok(accumulated);
                }
                if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                    if let Some(delta) = val
                        .get("choices")
                        .and_then(|c| c.get(0))
                        .and_then(|c0| c0.get("delta"))
                        .and_then(|d| d.get("content"))
                        .and_then(|s| s.as_str())
                    {
                        accumulated.push_str(delta);
                        let _ = app.emit(
                            "ai-stream",
                            AiStreamEvent {
                                request_id: request_id.to_string(),
                                delta: delta.to_string(),
                                done: false,
                            },
                        );
                    }
                }
            }
        }
    }

    let _ = app.emit(
        "ai-stream",
        AiStreamEvent {
            request_id: request_id.to_string(),
            delta: String::new(),
            done: true,
        },
    );

    Ok(accumulated)
}
