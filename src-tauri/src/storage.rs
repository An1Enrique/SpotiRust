use std::path::PathBuf;
use std::sync::OnceLock;
use tokio::fs;
use tokio::sync::Mutex;

use crate::models::{AppConfig, LibraryData, Playlist, LIKED_PLAYLIST_ID, LIKED_PLAYLIST_NAME};

static DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Initializes the writable data directory (called once on startup in `lib.rs`).
/// On desktop this stays `exe_dir()` for 100% portability; on mobile it uses `app_data_dir()`.
pub fn init_data_dir(dir: PathBuf) {
    let _ = DATA_DIR.set(dir);
}

/// Returns the directory containing the running executable for 100% portable desktop storage.
pub fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}

/// Returns the active writable data directory (`exe_dir()` on desktop, `app_data_dir()` on mobile).
pub fn data_dir() -> PathBuf {
    DATA_DIR.get().cloned().unwrap_or_else(exe_dir)
}

pub fn config_path() -> PathBuf {
    data_dir().join("config.json")
}

pub fn library_path() -> PathBuf {
    data_dir().join("library.json")
}

async fn write_json_atomic<T: serde::Serialize>(
    path: &PathBuf,
    value: &T,
    io_lock: &Mutex<()>,
) -> Result<(), String> {
    let _guard = io_lock.lock().await;
    let json = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Error serializando JSON: {e}"))?;

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Error creando carpeta {}: {e}", parent.display()))?;
    }

    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, json.as_bytes())
        .await
        .map_err(|e| format!("Error escribiendo {}: {e}", tmp_path.display()))?;

    // On Windows, rename fails if target exists in older std; tokio::fs::rename replaces on modern Windows,
    // but remove+rename fallback guarantees reliability.
    if fs::rename(&tmp_path, path).await.is_err() {
        let _ = fs::remove_file(path).await;
        fs::rename(&tmp_path, path)
            .await
            .map_err(|e| format!("Error guardando {}: {e}", path.display()))?;
    }

    Ok(())
}

pub async fn load_or_init_config(io_lock: &Mutex<()>) -> Result<AppConfig, String> {
    let path = config_path();
    match fs::read_to_string(&path).await {
        Ok(content) => match serde_json::from_str::<AppConfig>(&content) {
            Ok(cfg) => Ok(cfg),
            Err(_) => {
                let default_cfg = AppConfig::default();
                let _ = write_json_atomic(&path, &default_cfg, io_lock).await;
                Ok(default_cfg)
            }
        },
        Err(_) => {
            let default_cfg = AppConfig::default();
            write_json_atomic(&path, &default_cfg, io_lock).await?;
            Ok(default_cfg)
        }
    }
}

pub async fn save_config_file(config: &AppConfig, io_lock: &Mutex<()>) -> Result<(), String> {
    write_json_atomic(&config_path(), config, io_lock).await
}

/// Ensures the fixed "Tus Me Gusta" system playlist always exists at index 0.
pub fn ensure_liked_playlist(lib: &mut LibraryData) -> bool {
    if let Some(pos) = lib.playlists.iter().position(|p| p.id == LIKED_PLAYLIST_ID) {
        lib.playlists[pos].is_system = true;
        lib.playlists[pos].name = LIKED_PLAYLIST_NAME.to_string();
        if pos != 0 {
            let liked = lib.playlists.remove(pos);
            lib.playlists.insert(0, liked);
            return true;
        }
        return false;
    }

    lib.playlists.insert(
        0,
        Playlist {
            id: LIKED_PLAYLIST_ID.to_string(),
            name: LIKED_PLAYLIST_NAME.to_string(),
            created_at: 0,
            tracks: Vec::new(),
            is_system: true,
        },
    );
    true
}

pub async fn load_or_init_library(io_lock: &Mutex<()>) -> Result<LibraryData, String> {
    let path = library_path();
    match fs::read_to_string(&path).await {
        Ok(content) => match serde_json::from_str::<LibraryData>(&content) {
            Ok(mut lib) => {
                if ensure_liked_playlist(&mut lib) {
                    let _ = write_json_atomic(&path, &lib, io_lock).await;
                }
                Ok(lib)
            }
            Err(_) => {
                let mut default_lib = LibraryData::default();
                ensure_liked_playlist(&mut default_lib);
                let _ = write_json_atomic(&path, &default_lib, io_lock).await;
                Ok(default_lib)
            }
        },
        Err(_) => {
            let mut default_lib = LibraryData::default();
            ensure_liked_playlist(&mut default_lib);
            write_json_atomic(&path, &default_lib, io_lock).await?;
            Ok(default_lib)
        }
    }
}

pub async fn save_library_file(library: &LibraryData, io_lock: &Mutex<()>) -> Result<(), String> {
    let mut normalized = library.clone();
    ensure_liked_playlist(&mut normalized);
    write_json_atomic(&library_path(), &normalized, io_lock).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{Playlist, Track, UserProfile};

    #[tokio::test]
    async fn atomic_config_and_library_roundtrip() {
        let lock = Mutex::new(());
        let tmp_dir = std::env::temp_dir().join("velvetbeat_test_portable");
        let _ = fs::create_dir_all(&tmp_dir).await;

        let cfg_file = tmp_dir.join("config.json");
        let lib_file = tmp_dir.join("library.json");

        let cfg = AppConfig {
            theme_preset: "cyberpunk".to_string(),
            accent_color: "#A855F7".to_string(),
            bg_image: "https://example.com/bg.gif".to_string(),
            bg_opacity: 0.45,
            bg_blur: 18,
            volume: 0.65,
            muted: false,
            autoplay_radio: true,
            discord_rpc_enabled: true,
            discord_client_id: String::new(),
            profile: UserProfile {
                configured: true,
                name: "Anri".to_string(),
                avatar: "".to_string(),
                favorite_genres: vec!["Electrónica".to_string(), "Synthwave".to_string()],
                favorite_artists: vec!["Daft Punk".to_string()],
            },
            ..AppConfig::default()
        };
        write_json_atomic(&cfg_file, &cfg, &lock).await.unwrap();
        let read_cfg: AppConfig =
            serde_json::from_str(&fs::read_to_string(&cfg_file).await.unwrap()).unwrap();
        assert_eq!(read_cfg.theme_preset, "cyberpunk");
        assert_eq!(read_cfg.accent_color, "#A855F7");
        assert_eq!(read_cfg.bg_blur, 18);
        assert!(read_cfg.profile.configured);
        assert_eq!(read_cfg.profile.name, "Anri");

        let mut lib = LibraryData {
            playlists: vec![Playlist {
                id: "pl_1".to_string(),
                name: "Favoritas Rust".to_string(),
                created_at: 12345,
                tracks: vec![Track {
                    id: "a5uQMwRMHcs".to_string(),
                    title: "Instant Crush".to_string(),
                    artist: "Daft Punk".to_string(),
                    duration: "05:40".to_string(),
                    duration_secs: Some(340),
                    thumbnail: "https://i.ytimg.com/vi/a5uQMwRMHcs/hqdefault.jpg".to_string(),
                }],
                is_system: false,
            }],
            ..LibraryData::default()
        };
        assert!(ensure_liked_playlist(&mut lib));
        assert_eq!(lib.playlists[0].id, LIKED_PLAYLIST_ID);

        write_json_atomic(&lib_file, &lib, &lock).await.unwrap();
        let read_lib: LibraryData =
            serde_json::from_str(&fs::read_to_string(&lib_file).await.unwrap()).unwrap();
        assert_eq!(read_lib.playlists.len(), 2);
        assert_eq!(read_lib.playlists[0].name, LIKED_PLAYLIST_NAME);
        assert_eq!(read_lib.playlists[1].name, "Favoritas Rust");
        assert_eq!(read_lib.playlists[1].tracks[0].duration, "05:40");

        let _ = fs::remove_dir_all(&tmp_dir).await;
    }
}

