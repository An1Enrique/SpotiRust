mod audio_proxy;
mod cloud_sync;
mod discord_rpc;
mod lyrics;
mod models;
mod recommendations;
mod repair;
mod spotify;
mod storage;
mod updater;
mod ytdlp;

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tokio::sync::{Mutex, RwLock};

use audio_proxy::start_audio_proxy;
use cloud_sync::{
    get_account_status, pull_cloud_data, push_cloud_data, send_password_reset, sign_in, sign_out,
    sign_up,
};
use discord_rpc::{DiscordRpcManager, DiscordStatus, PresencePayload};
use lyrics::fetch_lyrics;
use models::{
    AppConfig, AppPathsInfo, CloudAccountStatus, CloudAuthResult, CloudSyncData, ImportedPlaylist,
    LibraryData, LyricsResult, RecommendationsCache, RepairReport, Track, UpdateCheckResult,
    UserProfile,
};
use recommendations::{fetch_radio_tracks, get_or_refresh_recommendations};
use repair::run_repair_and_diagnostics;
use spotify::{import_playlist_file, import_spotify_url};
use storage::{
    config_path, exe_dir, library_path, load_or_init_config, load_or_init_library,
    save_config_file, save_library_file,
};
use updater::{check_for_updates, current_app_version, install_portable_update};
use ytdlp::{
    import_youtube_playlist, invalidate_stream_cache_entry, is_valid_video_id,
    match_spotify_track_on_youtube, resolve_stream_url_cached, resolve_ytdlp_path,
    run_self_update, search_tracks_ytdlp, spawn_preload, CachedStream,
};

pub struct AppState {
    pub stream_cache: Arc<RwLock<HashMap<String, CachedStream>>>,
    pub inflight_preloads: Arc<Mutex<HashSet<String>>>,
    pub recommendations_cache: Arc<RwLock<Option<RecommendationsCache>>>,
    pub discord_rpc: DiscordRpcManager,
    pub io_lock: Arc<Mutex<()>>,
    pub audio_proxy_port: Arc<AtomicU16>,
    pub minimize_to_tray: Arc<AtomicBool>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            stream_cache: Arc::new(RwLock::new(HashMap::new())),
            inflight_preloads: Arc::new(Mutex::new(HashSet::new())),
            recommendations_cache: Arc::new(RwLock::new(None)),
            discord_rpc: DiscordRpcManager::default(),
            io_lock: Arc::new(Mutex::new(())),
            audio_proxy_port: Arc::new(AtomicU16::new(0)),
            minimize_to_tray: Arc::new(AtomicBool::new(true)),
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
    if !is_valid_video_id(&video_id) {
        return Err("Identificador de canción no válido".to_string());
    }
    // Pre-resolve and cache the upstream URL so playback starts cleanly and errors are surfaced
    let direct_url = resolve_stream_url_cached(&video_id, &state.stream_cache).await?;
    let port = state.audio_proxy_port.load(Ordering::Relaxed);
    if port > 0 {
        Ok(format!("http://127.0.0.1:{port}/stream/{video_id}"))
    } else {
        Ok(direct_url)
    }
}

#[tauri::command]
async fn invalidate_stream_cache(
    video_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    invalidate_stream_cache_entry(&video_id, &state.stream_cache).await;
    Ok(())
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
    let cfg = load_or_init_config(&state.io_lock).await?;
    state
        .minimize_to_tray
        .store(cfg.minimize_to_tray, Ordering::Relaxed);
    Ok(cfg)
}

#[tauri::command]
async fn save_config(
    config: AppConfig,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .minimize_to_tray
        .store(config.minimize_to_tray, Ordering::Relaxed);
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
async fn import_spotify_playlist(url: String) -> Result<ImportedPlaylist, String> {
    import_spotify_url(&url).await
}

#[tauri::command]
async fn import_youtube_playlist_url(url: String) -> Result<ImportedPlaylist, String> {
    import_youtube_playlist(&url).await
}

#[tauri::command]
async fn pick_and_import_playlist_file() -> Result<Option<ImportedPlaylist>, String> {
    let file = rfd::AsyncFileDialog::new()
        .set_title("Seleccionar archivo de lista (CSV, M3U o TXT)")
        .add_filter("Listas de música", &["csv", "m3u", "m3u8", "txt"])
        .pick_file()
        .await;

    let Some(handle) = file else {
        return Ok(None);
    };
    let path_str = handle.path().to_string_lossy().to_string();
    let imported = import_playlist_file(&path_str).await?;
    Ok(Some(imported))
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
async fn get_lyrics(
    title: String,
    artist: String,
    duration_secs: Option<u64>,
) -> Result<LyricsResult, String> {
    fetch_lyrics(&title, &artist, duration_secs).await
}

#[tauri::command]
async fn check_app_update() -> Result<UpdateCheckResult, String> {
    check_for_updates().await
}

#[tauri::command]
async fn install_app_update(download_url: String, app: AppHandle) -> Result<String, String> {
    let msg = install_portable_update(&download_url).await?;
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(700)).await;
        app_clone.exit(0);
    });
    Ok(msg)
}

#[tauri::command]
async fn run_repair(
    use_nightly: bool,
    state: State<'_, AppState>,
) -> Result<RepairReport, String> {
    Ok(run_repair_and_diagnostics(
        use_nightly,
        &state.stream_cache,
        &state.recommendations_cache,
        &state.io_lock,
    )
    .await)
}

#[tauri::command]
async fn update_discord_presence(
    payload: PresencePayload,
    state: State<'_, AppState>,
) -> Result<DiscordStatus, String> {
    let manager = state.discord_rpc.clone();
    tokio::task::spawn_blocking(move || manager.update_sync(payload))
        .await
        .map_err(|e| format!("Error conectando con Discord: {e}"))
}

#[tauri::command]
async fn clear_discord_presence(state: State<'_, AppState>) -> Result<DiscordStatus, String> {
    let manager = state.discord_rpc.clone();
    tokio::task::spawn_blocking(move || manager.clear_sync())
        .await
        .map_err(|e| format!("Error limpiando estado de Discord: {e}"))
}

#[tauri::command]
async fn get_app_paths() -> Result<AppPathsInfo, String> {
    let ytdlp = resolve_ytdlp_path()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|e| e);

    Ok(AppPathsInfo {
        version: current_app_version().to_string(),
        exe_dir: exe_dir().to_string_lossy().to_string(),
        ytdlp_path: ytdlp,
        config_path: config_path().to_string_lossy().to_string(),
        library_path: library_path().to_string_lossy().to_string(),
    })
}

#[tauri::command]
async fn cloud_get_status(state: State<'_, AppState>) -> Result<CloudAccountStatus, String> {
    Ok(get_account_status(&state.io_lock).await)
}

#[tauri::command]
async fn cloud_sign_up(
    email: String,
    password: String,
    state: State<'_, AppState>,
) -> Result<CloudAuthResult, String> {
    sign_up(&email, &password, &state.io_lock).await
}

#[tauri::command]
async fn cloud_sign_in(
    email: String,
    password: String,
    state: State<'_, AppState>,
) -> Result<CloudAuthResult, String> {
    sign_in(&email, &password, &state.io_lock).await
}

#[tauri::command]
async fn cloud_reset_password(email: String) -> Result<String, String> {
    send_password_reset(&email).await
}

#[tauri::command]
async fn cloud_sign_out(state: State<'_, AppState>) -> Result<(), String> {
    sign_out(&state.io_lock).await
}

#[tauri::command]
async fn cloud_pull(state: State<'_, AppState>) -> Result<Option<CloudSyncData>, String> {
    pull_cloud_data(&state.io_lock).await
}

#[tauri::command]
async fn cloud_push(
    config: AppConfig,
    library: LibraryData,
    state: State<'_, AppState>,
) -> Result<String, String> {
    push_cloud_data(&config, &library, &state.io_lock).await
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .setup(|app| {
            let state = app.state::<AppState>();
            let stream_cache = Arc::clone(&state.stream_cache);
            let proxy_port = Arc::clone(&state.audio_proxy_port);

            // Start local CORS-enabled audio proxy for real-time visualizer and equalizer
            tauri::async_runtime::spawn(async move {
                if let Ok(port) = start_audio_proxy(stream_cache).await {
                    proxy_port.store(port, Ordering::Relaxed);
                }
            });

            // Silently auto-update yt-dlp in the background without blocking UI or showing a window
            tauri::async_runtime::spawn(run_self_update());

            // Configure System Tray icon & menu
            let show_i = MenuItem::with_id(app, "show", "Abrir SpotiRust", true, None::<&str>)?;
            let play_i =
                MenuItem::with_id(app, "play_pause", "Reproducir / Pausar", true, None::<&str>)?;
            let next_i =
                MenuItem::with_id(app, "next", "Siguiente canción", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Salir completamente", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &play_i, &next_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("SpotiRust")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "play_pause" => {
                        let _ = app.emit("tray-action", "play_pause");
                    }
                    "next" => {
                        let _ = app.emit("tray-action", "next");
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app);

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                if state.minimize_to_tray.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            search_tracks,
            get_stream_url,
            invalidate_stream_cache,
            preload_track,
            load_config,
            save_config,
            load_library,
            save_library,
            pick_background_image,
            import_spotify_playlist,
            import_youtube_playlist_url,
            pick_and_import_playlist_file,
            resolve_spotify_track,
            get_recommendations,
            get_radio_tracks,
            get_lyrics,
            check_app_update,
            install_app_update,
            run_repair,
            update_discord_presence,
            clear_discord_presence,
            get_app_paths,
            cloud_get_status,
            cloud_sign_up,
            cloud_sign_in,
            cloud_reset_password,
            cloud_sign_out,
            cloud_pull,
            cloud_push
        ])
        .run(tauri::generate_context!())
        .expect("error while running SpotiRust");
}
