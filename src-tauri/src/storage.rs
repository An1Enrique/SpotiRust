use std::path::PathBuf;
use tokio::fs;
use tokio::sync::Mutex;

use crate::models::{AppConfig, LibraryData};

/// Returns the directory containing the running executable for 100% portable storage.
pub fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}

pub fn config_path() -> PathBuf {
    exe_dir().join("config.json")
}

pub fn library_path() -> PathBuf {
    exe_dir().join("library.json")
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

pub async fn load_or_init_library(io_lock: &Mutex<()>) -> Result<LibraryData, String> {
    let path = library_path();
    match fs::read_to_string(&path).await {
        Ok(content) => match serde_json::from_str::<LibraryData>(&content) {
            Ok(lib) => Ok(lib),
            Err(_) => {
                let default_lib = LibraryData::default();
                let _ = write_json_atomic(&path, &default_lib, io_lock).await;
                Ok(default_lib)
            }
        },
        Err(_) => {
            let default_lib = LibraryData::default();
            write_json_atomic(&path, &default_lib, io_lock).await?;
            Ok(default_lib)
        }
    }
}

pub async fn save_library_file(library: &LibraryData, io_lock: &Mutex<()>) -> Result<(), String> {
    write_json_atomic(&library_path(), library, io_lock).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{Playlist, Track};

    #[tokio::test]
    async fn atomic_config_and_library_roundtrip() {
        let lock = Mutex::new(());
        let tmp_dir = std::env::temp_dir().join("spotirust_test_portable");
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
        };
        write_json_atomic(&cfg_file, &cfg, &lock).await.unwrap();
        let read_cfg: AppConfig =
            serde_json::from_str(&fs::read_to_string(&cfg_file).await.unwrap()).unwrap();
        assert_eq!(read_cfg.theme_preset, "cyberpunk");
        assert_eq!(read_cfg.accent_color, "#A855F7");
        assert_eq!(read_cfg.bg_blur, 18);

        let lib = LibraryData {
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
            }],
            history: vec![],
        };
        write_json_atomic(&lib_file, &lib, &lock).await.unwrap();
        let read_lib: LibraryData =
            serde_json::from_str(&fs::read_to_string(&lib_file).await.unwrap()).unwrap();
        assert_eq!(read_lib.playlists.len(), 1);
        assert_eq!(read_lib.playlists[0].name, "Favoritas Rust");
        assert_eq!(read_lib.playlists[0].tracks[0].duration, "05:40");

        let _ = fs::remove_dir_all(&tmp_dir).await;
    }
}

