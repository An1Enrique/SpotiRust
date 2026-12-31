use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::fs;
use tokio::sync::Mutex;

use crate::models::{AppConfig, CloudAccountStatus, CloudAuthResult, CloudSyncData, LibraryData};
use crate::storage::data_dir;

const SUPABASE_URL: &str = "https://oqzvwjfffijgdrfoipki.supabase.co";
const SUPABASE_PUBLISHABLE_KEY: &str = "sb_publishable_ahJ5q_KtAgMP5zAc-Rn2XQ_xaAl5604";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CloudSession {
    access_token: String,
    refresh_token: String,
    expires_at: u64,
    user_id: String,
    email: String,
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn session_path() -> PathBuf {
    data_dir().join("session.json")
}

fn build_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("VelvetBeat/1.0.2")
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("No se pudo preparar la conexión con la nube: {e}"))
}

async fn load_session(io_lock: &Mutex<()>) -> Option<CloudSession> {
    let _guard = io_lock.lock().await;
    let content = fs::read_to_string(session_path()).await.ok()?;
    serde_json::from_str::<CloudSession>(&content).ok()
}

async fn save_session(session: &CloudSession, io_lock: &Mutex<()>) -> Result<(), String> {
    let _guard = io_lock.lock().await;
    let path = session_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent).await;
    }
    let json = serde_json::to_string_pretty(session)
        .map_err(|e| format!("Error guardando tu sesión: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json.as_bytes())
        .await
        .map_err(|e| format!("No se pudo guardar tu sesión local: {e}"))?;
    if fs::rename(&tmp, &path).await.is_err() {
        let _ = fs::remove_file(&path).await;
        fs::rename(&tmp, &path)
            .await
            .map_err(|e| format!("No se pudo actualizar tu sesión local: {e}"))?;
    }
    Ok(())
}

async fn delete_session(io_lock: &Mutex<()>) {
    let _guard = io_lock.lock().await;
    let _ = fs::remove_file(session_path()).await;
}

fn friendly_auth_error(raw: &str) -> String {
    let lower = raw.to_lowercase();
    if lower.contains("invalid login credentials") || lower.contains("invalid_grant") {
        return "El correo o la contraseña no son correctos.".to_string();
    }
    if lower.contains("email not confirmed") {
        return "Aún falta confirmar tu correo. Revisa tu bandeja de entrada (o spam) y pulsa el enlace de confirmación.".to_string();
    }
    if lower.contains("user already registered") || lower.contains("already been registered") {
        return "Ya existe una cuenta con ese correo. Prueba a iniciar sesión.".to_string();
    }
    if lower.contains("password should be at least") || lower.contains("weak_password") {
        return "La contraseña es demasiado corta. Usa al menos 6 caracteres.".to_string();
    }
    if lower.contains("unable to validate email") || lower.contains("invalid format") {
        return "El correo electrónico no parece válido.".to_string();
    }
    if lower.contains("rate limit") || lower.contains("too many requests") {
        return "Has hecho demasiados intentos seguidos. Espera un minuto y vuelve a probar.".to_string();
    }
    if raw.trim().is_empty() {
        "No se pudo completar la operación en este momento. Inténtalo de nuevo.".to_string()
    } else {
        raw.trim().to_string()
    }
}

fn extract_supabase_error(val: &serde_json::Value) -> String {
    let raw = val
        .get("msg")
        .or_else(|| val.get("error_description"))
        .or_else(|| val.get("message"))
        .or_else(|| val.get("error"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    friendly_auth_error(raw)
}

fn parse_session_from_auth_json(val: &serde_json::Value, fallback_email: &str) -> Option<CloudSession> {
    let access_token = val.get("access_token").and_then(|v| v.as_str())?.to_string();
    let refresh_token = val
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if access_token.is_empty() {
        return None;
    }

    let expires_in = val.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(3600);
    let expires_at = val
        .get("expires_at")
        .and_then(|v| v.as_u64())
        .unwrap_or_else(|| now_unix_secs().saturating_add(expires_in));

    let user_id = val
        .pointer("/user/id")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let email = val
        .pointer("/user/email")
        .and_then(|v| v.as_str())
        .unwrap_or(fallback_email)
        .to_string();

    if user_id.is_empty() {
        return None;
    }

    Some(CloudSession {
        access_token,
        refresh_token,
        expires_at,
        user_id,
        email,
    })
}

async fn refresh_session_if_needed(
    client: &reqwest::Client,
    io_lock: &Mutex<()>,
) -> Result<CloudSession, String> {
    let Some(session) = load_session(io_lock).await else {
        return Err("No has iniciado sesión.".to_string());
    };

    // Refresh if expiring within the next 90 seconds
    if session.expires_at > now_unix_secs().saturating_add(90) {
        return Ok(session);
    }

    if session.refresh_token.is_empty() {
        delete_session(io_lock).await;
        return Err("Tu sesión ha caducado. Inicia sesión de nuevo.".to_string());
    }

    let url = format!("{SUPABASE_URL}/auth/v1/token?grant_type=refresh_token");
    let resp = client
        .post(&url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .json(&serde_json::json!({ "refresh_token": session.refresh_token }))
        .send()
        .await
        .map_err(|e| format!("No se pudo renovar tu sesión: {e}"))?;

    if !resp.status().is_success() {
        delete_session(io_lock).await;
        return Err("Tu sesión ha caducado. Inicia sesión de nuevo.".to_string());
    }

    let val: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo la sesión renovada: {e}"))?;

    let refreshed = parse_session_from_auth_json(&val, &session.email)
        .ok_or_else(|| "Tu sesión ha caducado. Inicia sesión de nuevo.".to_string())?;
    save_session(&refreshed, io_lock).await?;
    Ok(refreshed)
}

/// Returns current cloud account status (refreshing token silently if needed).
pub async fn get_account_status(io_lock: &Mutex<()>) -> CloudAccountStatus {
    let Ok(client) = build_client() else {
        return CloudAccountStatus {
            signed_in: false,
            email: None,
            user_id: None,
        };
    };

    match refresh_session_if_needed(&client, io_lock).await {
        Ok(sess) => CloudAccountStatus {
            signed_in: true,
            email: Some(sess.email),
            user_id: Some(sess.user_id),
        },
        Err(_) => CloudAccountStatus {
            signed_in: false,
            email: None,
            user_id: None,
        },
    }
}

/// Creates a new user account with email and password.
pub async fn sign_up(
    email: &str,
    password: &str,
    io_lock: &Mutex<()>,
) -> Result<CloudAuthResult, String> {
    let clean_email = email.trim();
    if !clean_email.contains('@') || !clean_email.contains('.') {
        return Err("Escribe un correo electrónico válido.".to_string());
    }
    if password.len() < 6 {
        return Err("La contraseña debe tener al menos 6 caracteres.".to_string());
    }

    let client = build_client()?;
    let url = format!("{SUPABASE_URL}/auth/v1/signup");
    let resp = client
        .post(&url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .json(&serde_json::json!({
            "email": clean_email,
            "password": password
        }))
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar para crear tu cuenta: {e}"))?;

    let status = resp.status();
    let val: serde_json::Value = resp
        .json()
        .await
        .unwrap_or_else(|_| serde_json::Value::Null);

    if !status.is_success() {
        return Err(extract_supabase_error(&val));
    }

    if let Some(sess) = parse_session_from_auth_json(&val, clean_email) {
        save_session(&sess, io_lock).await?;
        Ok(CloudAuthResult {
            signed_in: true,
            needs_email_confirmation: false,
            email: Some(sess.email),
            message: "¡Cuenta creada! Tus listas y ajustes se sincronizarán automáticamente.".to_string(),
        })
    } else {
        Ok(CloudAuthResult {
            signed_in: false,
            needs_email_confirmation: true,
            email: Some(clean_email.to_string()),
            message: "¡Cuenta creada! Revisa tu correo para confirmarla y después inicia sesión.".to_string(),
        })
    }
}

/// Signs in an existing user with email and password.
pub async fn sign_in(
    email: &str,
    password: &str,
    io_lock: &Mutex<()>,
) -> Result<CloudAuthResult, String> {
    let clean_email = email.trim();
    if clean_email.is_empty() || password.is_empty() {
        return Err("Escribe tu correo y contraseña para entrar.".to_string());
    }

    let client = build_client()?;
    let url = format!("{SUPABASE_URL}/auth/v1/token?grant_type=password");
    let resp = client
        .post(&url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .json(&serde_json::json!({
            "email": clean_email,
            "password": password
        }))
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar para iniciar sesión: {e}"))?;

    let status = resp.status();
    let val: serde_json::Value = resp
        .json()
        .await
        .unwrap_or_else(|_| serde_json::Value::Null);

    if !status.is_success() {
        return Err(extract_supabase_error(&val));
    }

    let sess = parse_session_from_auth_json(&val, clean_email)
        .ok_or_else(|| "No se pudo iniciar sesión. Inténtalo de nuevo.".to_string())?;
    save_session(&sess, io_lock).await?;

    Ok(CloudAuthResult {
        signed_in: true,
        needs_email_confirmation: false,
        email: Some(sess.email),
        message: "Sesión iniciada correctamente.".to_string(),
    })
}

/// Sends a password reset email to the user.
pub async fn send_password_reset(email: &str) -> Result<String, String> {
    let clean_email = email.trim();
    if !clean_email.contains('@') {
        return Err("Escribe primero tu correo electrónico para enviarte el enlace de recuperación.".to_string());
    }

    let client = build_client()?;
    let url = format!("{SUPABASE_URL}/auth/v1/recover");
    let resp = client
        .post(&url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .json(&serde_json::json!({ "email": clean_email }))
        .send()
        .await
        .map_err(|e| format!("No se pudo enviar el correo de recuperación: {e}"))?;

    if !resp.status().is_success() {
        let val: serde_json::Value = resp.json().await.unwrap_or_default();
        return Err(extract_supabase_error(&val));
    }

    Ok("Te hemos enviado un correo para restablecer tu contraseña. Revisa tu bandeja de entrada.".to_string())
}

/// Signs out locally (and notifies Supabase best-effort) while keeping all local playlists intact.
pub async fn sign_out(io_lock: &Mutex<()>) -> Result<(), String> {
    if let Some(sess) = load_session(io_lock).await {
        if let Ok(client) = build_client() {
            let url = format!("{SUPABASE_URL}/auth/v1/logout");
            let _ = client
                .post(&url)
                .header("apikey", SUPABASE_PUBLISHABLE_KEY)
                .bearer_auth(&sess.access_token)
                .send()
                .await;
        }
    }
    delete_session(io_lock).await;
    Ok(())
}

/// Downloads the user's synced config and library from Supabase.
pub async fn pull_cloud_data(io_lock: &Mutex<()>) -> Result<Option<CloudSyncData>, String> {
    let client = build_client()?;
    let sess = refresh_session_if_needed(&client, io_lock).await?;

    let url = format!(
        "{SUPABASE_URL}/rest/v1/user_sync?user_id=eq.{}&select=config,library,updated_at",
        sess.user_id
    );
    let resp = client
        .get(&url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .bearer_auth(&sess.access_token)
        .send()
        .await
        .map_err(|e| format!("No se pudo leer tu copia en la nube: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if text.contains("user_sync") && text.contains("does not exist") {
            return Err("La tabla de sincronización aún no está creada en la nube.".to_string());
        }
        return Err(format!("No se pudo descargar tu copia en la nube (error {status})."));
    }

    let rows: Vec<serde_json::Value> = resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo los datos de la nube: {e}"))?;

    let Some(row) = rows.into_iter().next() else {
        return Ok(None);
    };

    let config = row
        .get("config")
        .and_then(|v| serde_json::from_value::<AppConfig>(v.clone()).ok());
    let library = row
        .get("library")
        .and_then(|v| serde_json::from_value::<LibraryData>(v.clone()).ok());
    let updated_at = row
        .get("updated_at")
        .and_then(|v| v.as_str())
        .map(String::from);

    Ok(Some(CloudSyncData {
        config,
        library,
        updated_at,
    }))
}

/// Uploads the user's config and library (excluding transient recommendation cache) to Supabase.
pub async fn push_cloud_data(
    config: &AppConfig,
    library: &LibraryData,
    io_lock: &Mutex<()>,
) -> Result<String, String> {
    let client = build_client()?;
    let sess = refresh_session_if_needed(&client, io_lock).await?;

    // Keep cloud payload lightweight by excluding transient recommendations cache
    let mut clean_lib = library.clone();
    clean_lib.recommendations_cache = None;

    let url = format!("{SUPABASE_URL}/rest/v1/user_sync?on_conflict=user_id");
    let body = serde_json::json!({
        "user_id": sess.user_id,
        "config": config,
        "library": clean_lib,
        "updated_at": chrono_iso_now()
    });

    let resp = client
        .post(&url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .bearer_auth(&sess.access_token)
        .header("Prefer", "resolution=merge-duplicates,return=minimal")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("No se pudo guardar tu copia en la nube: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        return Err(format!("No se pudo sincronizar con la nube (error {status})."));
    }

    Ok("Sincronizado con la nube".to_string())
}

fn chrono_iso_now() -> String {
    // Simple UTC epoch seconds string — PostgreSQL timestamptz accepts ISO-8601 or "to_timestamp",
    // so let's format a clean RFC-3339 UTC timestamp without adding extra crates.
    let secs = now_unix_secs();
    let days = secs / 86_400;
    let rem = secs % 86_400;
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;

    // Howard Hinnant's civil-from-days algorithm
    let z = days as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}Z")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_iso_utc_timestamp() {
        let ts = chrono_iso_now();
        assert!(ts.ends_with('Z'));
        assert_eq!(ts.len(), 20);
    }

    #[test]
    fn translates_auth_errors_to_friendly_spanish() {
        assert!(friendly_auth_error("Invalid login credentials").contains("no son correctos"));
        assert!(friendly_auth_error("Email not confirmed").contains("confirmar tu correo"));
        assert!(friendly_auth_error("User already registered").contains("Ya existe"));
    }
}
