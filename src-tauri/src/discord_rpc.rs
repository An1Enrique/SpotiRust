use serde::{Deserialize, Serialize};
#[cfg(windows)]
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
#[cfg(unix)]
use std::os::unix::net::UnixStream;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;

#[cfg(windows)]
type IpcStream = File;

#[cfg(unix)]
type IpcStream = UnixStream;

#[derive(Debug, Clone, Deserialize)]
pub struct PresencePayload {
    pub client_id: String,
    pub title: String,
    pub artist: String,
    pub thumbnail: String,
    pub duration_secs: Option<u64>,
    pub elapsed_secs: Option<u64>,
    pub is_playing: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct DiscordStatus {
    pub connected: bool,
    pub message: String,
}

struct PipeConnection {
    client_id: String,
    file: IpcStream,
    nonce_counter: u64,
}

#[derive(Clone, Default)]
pub struct DiscordRpcManager {
    inner: Arc<Mutex<Option<PipeConnection>>>,
}

fn write_frame<W: Write>(file: &mut W, opcode: u32, payload: &serde_json::Value) -> Result<(), String> {
    let bytes = serde_json::to_vec(payload).map_err(|e| format!("JSON error: {e}"))?;
    let len = bytes.len() as u32;
    let mut header = [0u8; 8];
    header[0..4].copy_from_slice(&opcode.to_le_bytes());
    header[4..8].copy_from_slice(&len.to_le_bytes());
    file.write_all(&header).map_err(|e| format!("IPC write header: {e}"))?;
    file.write_all(&bytes).map_err(|e| format!("IPC write body: {e}"))?;
    file.flush().map_err(|e| format!("IPC flush: {e}"))?;
    Ok(())
}

fn read_frame<R: Read>(file: &mut R) -> Result<(u32, serde_json::Value), String> {
    let mut header = [0u8; 8];
    file.read_exact(&mut header)
        .map_err(|e| format!("IPC read header: {e}"))?;
    let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > 1024 * 1024 {
        return Err("IPC frame demasiado grande".to_string());
    }
    let mut buf = vec![0u8; len];
    file.read_exact(&mut buf)
        .map_err(|e| format!("IPC read body: {e}"))?;
    let val = serde_json::from_slice(&buf).unwrap_or(serde_json::Value::Null);
    Ok((opcode, val))
}

#[cfg(windows)]
fn open_discord_pipe() -> Option<IpcStream> {
    for i in 0..10 {
        let pipe_path = format!(r"\\.\pipe\discord-ipc-{i}");
        if let Ok(file) = OpenOptions::new().read(true).write(true).open(&pipe_path) {
            return Some(file);
        }
    }
    None
}

#[cfg(unix)]
fn open_discord_pipe() -> Option<IpcStream> {
    let mut dirs: Vec<String> = Vec::new();
    for var in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
        if let Ok(val) = std::env::var(var) {
            if !val.trim().is_empty() {
                dirs.push(val.trim_end_matches('/').to_string());
            }
        }
    }
    dirs.push("/tmp".to_string());

    for dir in dirs {
        for i in 0..10 {
            let sock_path = format!("{dir}/discord-ipc-{i}");
            if let Ok(stream) = UnixStream::connect(&sock_path) {
                return Some(stream);
            }
        }
    }
    None
}

fn connect_with_client_id(client_id: &str) -> Result<PipeConnection, String> {
    let mut file = open_discord_pipe()
        .ok_or_else(|| "Discord no está abierto en este equipo".to_string())?;

    let handshake = serde_json::json!({
        "v": 1,
        "client_id": client_id
    });
    write_frame(&mut file, OP_HANDSHAKE, &handshake)?;
    let (op, resp) = read_frame(&mut file)?;
    if op == OP_CLOSE {
        let msg = resp
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("Application ID de Discord rechazado");
        return Err(msg.to_string());
    }

    Ok(PipeConnection {
        client_id: client_id.to_string(),
        file,
        nonce_counter: 1,
    })
}

fn truncate_discord_field(s: &str, max_chars: usize) -> String {
    let trimmed = s.trim();
    if trimmed.chars().count() <= max_chars {
        if trimmed.chars().count() < 2 {
            format!("{trimmed} ")
        } else {
            trimmed.to_string()
        }
    } else {
        let mut out: String = trimmed.chars().take(max_chars.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}

fn build_activity_json(p: &PresencePayload) -> serde_json::Value {
    let details = truncate_discord_field(&p.title, 120);
    let state_base = if p.artist.trim().is_empty() {
        "VelvetBeat"
    } else {
        p.artist.trim()
    };
    let state_str = if p.is_playing {
        truncate_discord_field(state_base, 120)
    } else {
        truncate_discord_field(&format!("{state_base} (En pausa)"), 120)
    };

    let mut activity = serde_json::json!({
        "type": 2, // 2 = Listening ("Escuchando ...")
        "details": details,
        "state": state_str,
        "assets": {
            "large_image": if p.thumbnail.starts_with("http") { p.thumbnail.as_str() } else { "" },
            "large_text": "VelvetBeat"
        }
    });

    if p.is_playing {
        let now_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let elapsed = p.elapsed_secs.unwrap_or(0);
        let start = now_secs.saturating_sub(elapsed);
        if let Some(dur) = p.duration_secs {
            if dur > 0 {
                activity["timestamps"] = serde_json::json!({
                    "start": start,
                    "end": start.saturating_add(dur)
                });
            } else {
                activity["timestamps"] = serde_json::json!({ "start": start });
            }
        } else {
            activity["timestamps"] = serde_json::json!({ "start": start });
        }
    }

    activity
}

pub const DEFAULT_DISCORD_CLIENT_ID: &str = "1580337224648626310";

impl DiscordRpcManager {
    pub fn update_sync(&self, payload: PresencePayload) -> DiscordStatus {
        let trimmed = payload.client_id.trim();
        let cid = if trimmed.is_empty() {
            DEFAULT_DISCORD_CLIENT_ID.to_string()
        } else {
            trimmed.to_string()
        };

        let mut guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => {
                return DiscordStatus {
                    connected: false,
                    message: "Error interno de Discord RPC".to_string(),
                }
            }
        };

        let needs_reconnect = match guard.as_ref() {
            Some(conn) => conn.client_id != cid,
            None => true,
        };

        if needs_reconnect {
            *guard = None;
            match connect_with_client_id(&cid) {
                Ok(conn) => *guard = Some(conn),
                Err(msg) => {
                    return DiscordStatus {
                        connected: false,
                        message: msg,
                    };
                }
            }
        }

        let send_once = |conn: &mut PipeConnection| -> Result<(), String> {
            conn.nonce_counter = conn.nonce_counter.wrapping_add(1);
            let frame = serde_json::json!({
                "cmd": "SET_ACTIVITY",
                "args": {
                    "pid": std::process::id(),
                    "activity": build_activity_json(&payload)
                },
                "nonce": format!("velvetbeat-{}", conn.nonce_counter)
            });
            write_frame(&mut conn.file, OP_FRAME, &frame)?;
            let _ = read_frame(&mut conn.file)?;
            Ok(())
        };

        if let Some(conn) = guard.as_mut() {
            if send_once(conn).is_ok() {
                return DiscordStatus {
                    connected: true,
                    message: "Conectado a Discord".to_string(),
                };
            }
        }

        // Retry once if Discord restarted and the previous pipe broke
        *guard = None;
        match connect_with_client_id(&cid) {
            Ok(mut conn) => {
                if send_once(&mut conn).is_ok() {
                    *guard = Some(conn);
                    DiscordStatus {
                        connected: true,
                        message: "Conectado a Discord".to_string(),
                    }
                } else {
                    DiscordStatus {
                        connected: false,
                        message: "No se pudo actualizar la actividad en Discord".to_string(),
                    }
                }
            }
            Err(msg) => DiscordStatus {
                connected: false,
                message: msg,
            },
        }
    }

    pub fn clear_sync(&self) -> DiscordStatus {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(conn) = guard.as_mut() {
                conn.nonce_counter = conn.nonce_counter.wrapping_add(1);
                let frame = serde_json::json!({
                    "cmd": "SET_ACTIVITY",
                    "args": {
                        "pid": std::process::id(),
                        "activity": serde_json::Value::Null
                    },
                    "nonce": format!("velvetbeat-clear-{}", conn.nonce_counter)
                });
                let _ = write_frame(&mut conn.file, OP_FRAME, &frame);
                let _ = read_frame(&mut conn.file);
            }
            *guard = None;
        }
        DiscordStatus {
            connected: false,
            message: "Desactivado".to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_listening_activity_with_timestamps() {
        let p = PresencePayload {
            client_id: "123456789012345678".to_string(),
            title: "Instant Crush".to_string(),
            artist: "Daft Punk".to_string(),
            thumbnail: "https://i.ytimg.com/vi/a5uQMwRMHcs/hqdefault.jpg".to_string(),
            duration_secs: Some(340),
            elapsed_secs: Some(40),
            is_playing: true,
        };
        let act = build_activity_json(&p);
        assert_eq!(act["type"], 2);
        assert_eq!(act["details"], "Instant Crush");
        assert_eq!(act["state"], "Daft Punk");
        assert!(act["timestamps"]["start"].as_u64().is_some());
        assert!(act["timestamps"]["end"].as_u64().is_some());
    }
}
