mod discord_rpc;
mod models;
mod recommendations;
mod spotify;
mod storage;
mod ytdlp;

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use tauri::State;
use tokio::sync::{Mutex, RwLock};

use discord_rpc::{DiscordRpcManager, DiscordStatus, PresencePayload};
use models::{AppConfig, AppPathsInfo, LibraryData, RecommendationsCache, Track, UserProfile};
use recommendations::{fetch_radio_tracks, get_or_refresh_recommendations};
use spotify::{import_spotify_url, ImportedSpotifyPlaylist};
use storage::{
    config_path, exe_dir, library_path, load_or_init_config, load_or_init_library,
    save_config_file, save_library_file,
};
use ytdlp::{
    match_spotify_track_on_youtube, resolve_stream_url_cached, resolve_ytdlp_path,
    run_self_update, search_tracks_ytdlp, spawn_preload, CachedStream,
};

pub struct AppState {
    pub stream_cache: Arc<RwLock<HashMap<String, CachedStream>>>,
    pub inflight_preloads: Arc<Mutex<HashSet<String>>>,
    pub recommendations_cache: Arc<RwLock<Option<RecommendationsCache>>>,
    pub discord_rpc: DiscordRpcManager,
    pub io_lock: Arc<Mutex<()>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            stream_cache: Arc::new(RwLock::new(HashMap::new())),
            inflight_preloads: Arc::new(Mutex::new(HashSet::new())),
            recommendations_cache: Arc::new(RwLock::new(None)),
            discord_rpc: DiscordRpcManager::default(),
            io_lock: Arc::new(Mutex::new(())),
        }
    }
}

#[tauri::command]
async fn search_tracks(query: String) -> Result<Vec<Track>, String> {
    search_tracks_ytdlp(&query).await
}

#[tauri::command]
async fn get_stream_url(
    video_id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    resolve_stream_url_cached(&video_id, &state.stream_cache).await
}

#[tauri::command]
async fn preload_track(
    video_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    spawn_preload(
        video_id,
        Arc::clone(&state.stream_cache),
        Arc::clone(&state.inflight_preloads),
    );
    Ok(())
}

#[tauri::command]
async fn load_config(state: State<'_, AppState>) -> Result<AppConfig, String> {
    load_or_init_config(&state.io_lock).await
}

#[tauri::command]
async fn save_config(
    config: AppConfig,
    state: State<'_, AppState>,
) -> Result<(), String> {
    save_config_file(&config, &state.io_lock).await
}

#[tauri::command]
async fn load_library(state: State<'_, AppState>) -> Result<LibraryData, String> {
    load_or_init_library(&state.io_lock).await
}

#[tauri::command]
async fn save_library(
    library: LibraryData,
    state: State<'_, AppState>,
) -> Result<(), String> {
    save_library_file(&library, &state.io_lock).await
}

#[tauri::command]
async fn pick_background_image() -> Result<Option<String>, String> {
    let file = rfd::AsyncFileDialog::new()
        .set_title("Seleccionar imagen o GIF de fondo")
        .add_filter(
            "Imágenes y GIFs",
            &["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"],
        )
        .pick_file()
        .await;

    Ok(file.map(|f| f.path().to_string_lossy().to_string()))
}

#[tauri::command]
async fn import_spotify_playlist(url: String) -> Result<ImportedSpotifyPlaylist, String> {
    import_spotify_url(&url).await
}

#[tauri::command]
async fn resolve_spotify_track(title: String, artist: String) -> Result<Track, String> {
    match_spotify_track_on_youtube(&title, &artist).await
}

#[tauri::command]
async fn get_recommendations(
    profile: UserProfile,
    force_refresh: bool,
    state: State<'_, AppState>,
) -> Result<RecommendationsCache, String> {
    get_or_refresh_recommendations(
        &profile,
        force_refresh,
        &state.recommendations_cache,
        &state.io_lock,
    )
    .await
}

#[tauri::command]
async fn get_radio_tracks(
    seed_title: String,
    seed_artist: String,
    profile: UserProfile,
    exclude_ids: Vec<String>,
) -> Result<Vec<Track>, String> {
    fetch_radio_tracks(&seed_title, &seed_artist, &profile, &exclude_ids).await
}

#[tauri::command]
async fn update_discord_presence(
    payload: PresencePayload,
    state: State<'_, AppState>,
) -> Result<DiscordStatus, String> {
    let manager = state.discord_rpc.clone();
    tokio::task::spawn_blocking(move || manager.update_sync(payload))
        .await
        .map_err(|e| format!("Error hilo Discord RPC: {e}"))
}

#[tauri::command]
async fn clear_discord_presence(state: State<'_, AppState>) -> Result<DiscordStatus, String> {
    let manager = state.discord_rpc.clone();
    tokio::task::spawn_blocking(move || manager.clear_sync())
        .await
        .map_err(|e| format!("Error hilo Discord RPC: {e}"))
}

#[tauri::command]
async fn get_app_paths() -> Result<AppPathsInfo, String> {
    let ytdlp = resolve_ytdlp_path()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|e| e);

    Ok(AppPathsInfo {
        exe_dir: exe_dir().to_string_lossy().to_string(),
        ytdlp_path: ytdlp,
        config_path: config_path().to_string_lossy().to_string(),
        library_path: library_path().to_string_lossy().to_string(),
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .setup(|_app| {
            // Silently auto-update yt-dlp.exe in the background without blocking UI or showing a window.
            tauri::async_runtime::spawn(run_self_update());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            search_tracks,
            get_stream_url,
            preload_track,
            load_config,
            save_config,
            load_library,
            save_library,
            pick_background_image,
            import_spotify_playlist,
            resolve_spotify_track,
            get_recommendations,
            get_radio_tracks,
            update_discord_presence,
            clear_discord_presence,
            get_app_paths
        ])
        .run(tauri::generate_context!())
        .expect("error while running SpotiRust");
}
