#[cfg(desktop)]
mod audio_proxy;
mod cloud_sync;
mod discord_rpc;
mod lyrics;
mod models;
mod music_provider;
mod recommendations;
mod repair;
mod spotify;
mod storage;
mod updater;
mod ytdlp;

use std::collections::{HashMap, HashSet};
#[cfg(desktop)]
use std::sync::atomic::AtomicU16;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(desktop)]
use tauri::{Emitter, WindowEvent};
use tauri::{AppHandle, Manager, State};
use tokio::sync::{Mutex, RwLock};

#[cfg(desktop)]
use audio_proxy::start_audio_proxy;
use cloud_sync::{
    get_account_status, pull_cloud_data, push_cloud_data, send_password_reset, sign_in, sign_out,
    sign_up,
};
use discord_rpc::{DiscordRpcManager, DiscordStatus, PresencePayload};
use lyrics::fetch_lyrics;
use models::{
    AppConfig, AppPathsInfo, CloudAccountStatus, CloudAuthResult, CloudSyncData, FullBackupData,
    ImportedPlaylist, LibraryData, LyricsResult, RecommendationsCache, RepairReport,
    SearchPlaylist, Track, UpdateCheckResult, UserProfile,
};
use music_provider::{
    fetch_remote_playlist_by_id, import_youtube_playlist_http, provider_match_spotify_track,
    provider_resolve_stream_url, provider_search_playlists, provider_search_tracks,
    spawn_provider_preload,
};
use recommendations::{fetch_radio_tracks, get_or_refresh_recommendations};
use repair::run_repair_and_diagnostics;
use spotify::import_spotify_url;
#[cfg(desktop)]
use spotify::import_playlist_file;
use storage::{
    config_path, data_dir, library_path, load_or_init_config, load_or_init_library,
    save_config_file, save_library_file,
};
#[cfg(any(not(desktop), target_os = "macos"))]
use storage::init_data_dir;
use updater::{check_for_updates, current_app_version, install_portable_update};
use ytdlp::{invalidate_stream_cache_entry, is_valid_video_id, CachedStream};
#[cfg(desktop)]
use ytdlp::{import_youtube_playlist, resolve_ytdlp_path, run_self_update};

pub struct AppState {
    pub stream_cache: Arc<RwLock<HashMap<String, CachedStream>>>,
    pub inflight_preloads: Arc<Mutex<HashSet<String>>>,
    pub recommendations_cache: Arc<RwLock<Option<RecommendationsCache>>>,
    pub discord_rpc: DiscordRpcManager,
    pub io_lock: Arc<Mutex<()>>,
    #[cfg(desktop)]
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
            #[cfg(desktop)]
            audio_proxy_port: Arc::new(AtomicU16::new(0)),
            minimize_to_tray: Arc::new(AtomicBool::new(true)),
        }
    }
}

#[derive(serde::Serialize)]
struct PlatformInfo {
    os: &'static str,
    is_mobile: bool,
    is_ios: bool,
}

#[tauri::command]
fn get_platform_info() -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS,
        is_mobile: cfg!(not(desktop)),
        is_ios: cfg!(target_os = "ios"),
    }
}

#[tauri::command]
async fn search_tracks(query: String) -> Result<Vec<Track>, String> {
    provider_search_tracks(&query).await
}

#[tauri::command]
async fn search_playlists(query: String) -> Result<Vec<SearchPlaylist>, String> {
    provider_search_playlists(&query, 10).await
}

#[tauri::command]
async fn fetch_remote_playlist(
    playlist_id: String,
    fallback_title: Option<String>,
    fallback_cover: Option<String>,
) -> Result<ImportedPlaylist, String> {
    fetch_remote_playlist_by_id(
        &playlist_id,
        fallback_title.as_deref(),
        fallback_cover.as_deref(),
    )
    .await
}

#[tauri::command]
async fn get_stream_url(
    video_id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    if !is_valid_video_id(&video_id) {
        return Err("Identificador de canción no válido".to_string());
    }
    let direct_url = provider_resolve_stream_url(&video_id, &state.stream_cache).await?;
    #[cfg(desktop)]
    {
        let port = state.audio_proxy_port.load(Ordering::Relaxed);
        if port > 0 {
            return Ok(format!("http://127.0.0.1:{port}/stream/{video_id}"));
        }
    }
    Ok(direct_url)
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
    spawn_provider_preload(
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
    #[cfg(desktop)]
    {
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
    #[cfg(not(desktop))]
    {
        Err("En móvil puedes pegar directamente el enlace de tu imagen de fondo.".to_string())
    }
}

#[tauri::command]
async fn import_spotify_playlist(url: String) -> Result<ImportedPlaylist, String> {
    import_spotify_url(&url).await
}

#[tauri::command]
async fn import_youtube_playlist_url(url: String) -> Result<ImportedPlaylist, String> {
    #[cfg(desktop)]
    {
        match import_youtube_playlist(&url).await {
            Ok(pl) => Ok(pl),
            Err(_) => import_youtube_playlist_http(&url).await,
        }
    }
    #[cfg(not(desktop))]
    {
        import_youtube_playlist_http(&url).await
    }
}

#[tauri::command]
async fn pick_and_import_playlist_file() -> Result<Option<ImportedPlaylist>, String> {
    #[cfg(desktop)]
    {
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
    #[cfg(not(desktop))]
    {
        Err("Usa tu cuenta en la nube para sincronizar tus listas en móvil.".to_string())
    }
}

#[tauri::command]
async fn export_backup(config: AppConfig, mut library: LibraryData) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        let file = rfd::AsyncFileDialog::new()
            .set_title("Guardar copia de seguridad de VelvetBeat")
            .set_file_name("velvetbeat-copia-seguridad.json")
            .add_filter("Copia de seguridad VelvetBeat", &["json"])
            .save_file()
            .await;

        let Some(handle) = file else {
            return Ok(None);
        };

        library.recommendations_cache = None;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let backup = FullBackupData {
            version: current_app_version().to_string(),
            exported_at: now,
            config,
            library,
        };

        let json = serde_json::to_string_pretty(&backup)
            .map_err(|e| format!("Error preparando la copia de seguridad: {e}"))?;
        tokio::fs::write(handle.path(), json.as_bytes())
            .await
            .map_err(|e| format!("No se pudo guardar el archivo de copia: {e}"))?;

        Ok(Some(handle.path().to_string_lossy().to_string()))
    }
    #[cfg(not(desktop))]
    {
        let _ = (config, library);
        Err("En móvil usa tu cuenta en la nube para guardar y restaurar tus listas.".to_string())
    }
}

#[tauri::command]
async fn import_backup() -> Result<Option<FullBackupData>, String> {
    #[cfg(desktop)]
    {
        let file = rfd::AsyncFileDialog::new()
            .set_title("Restaurar copia de seguridad de VelvetBeat")
            .add_filter("Copia de seguridad VelvetBeat", &["json"])
            .pick_file()
            .await;

        let Some(handle) = file else {
            return Ok(None);
        };

        let content = tokio::fs::read_to_string(handle.path())
            .await
            .map_err(|e| format!("No se pudo leer el archivo seleccionado: {e}"))?;

        let backup: FullBackupData = serde_json::from_str(&content).map_err(|_| {
            "El archivo seleccionado no parece ser una copia de seguridad válida de VelvetBeat."
                .to_string()
        })?;

        Ok(Some(backup))
    }
    #[cfg(not(desktop))]
    {
        Err("En móvil usa tu cuenta en la nube para restaurar tus listas.".to_string())
    }
}

#[tauri::command]
async fn resolve_spotify_track(title: String, artist: String) -> Result<Track, String> {
    provider_match_spotify_track(&title, &artist).await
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
    seed_video_id: Option<String>,
    seed_title: String,
    seed_artist: String,
    profile: UserProfile,
    exclude_ids: Vec<String>,
) -> Result<Vec<Track>, String> {
    fetch_radio_tracks(
        seed_video_id.as_deref(),
        &seed_title,
        &seed_artist,
        &profile,
        &exclude_ids,
    )
    .await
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
    #[cfg(desktop)]
    {
        let manager = state.discord_rpc.clone();
        tokio::task::spawn_blocking(move || manager.update_sync(payload))
            .await
            .map_err(|e| format!("Error conectando con Discord: {e}"))
    }
    #[cfg(not(desktop))]
    {
        let _ = (payload, state);
        Ok(DiscordStatus {
            connected: false,
            message: "Discord Rich Presence solo está disponible en ordenador.".to_string(),
        })
    }
}

#[tauri::command]
async fn clear_discord_presence(state: State<'_, AppState>) -> Result<DiscordStatus, String> {
    #[cfg(desktop)]
    {
        let manager = state.discord_rpc.clone();
        tokio::task::spawn_blocking(move || manager.clear_sync())
            .await
            .map_err(|e| format!("Error limpiando estado de Discord: {e}"))
    }
    #[cfg(not(desktop))]
    {
        let _ = state;
        Ok(DiscordStatus {
            connected: false,
            message: "Desactivado".to_string(),
        })
    }
}

#[tauri::command]
async fn get_app_paths() -> Result<AppPathsInfo, String> {
    #[cfg(desktop)]
    let ytdlp = resolve_ytdlp_path()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|e| e);
    #[cfg(not(desktop))]
    let ytdlp = "Motor HTTP integrado (móvil)".to_string();

    Ok(AppPathsInfo {
        version: current_app_version().to_string(),
        exe_dir: data_dir().to_string_lossy().to_string(),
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

#[cfg(desktop)]
fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .manage(AppState::default())
        .setup(|app| {
            #[cfg(any(not(desktop), target_os = "macos"))]
            {
                if let Ok(dir) = app.path().app_data_dir() {
                    let _ = std::fs::create_dir_all(&dir);
                    init_data_dir(dir);
                }
            }

            #[cfg(desktop)]
            {
                let state = app.state::<AppState>();
                let stream_cache = Arc::clone(&state.stream_cache);
                let proxy_port = Arc::clone(&state.audio_proxy_port);

                // Start local CORS-enabled audio proxy for real-time visualizer, normalizer, and equalizer (Desktop only)
                tauri::async_runtime::spawn(async move {
                    if let Ok(port) = start_audio_proxy(stream_cache).await {
                        proxy_port.store(port, Ordering::Relaxed);
                    }
                });

                // Silently auto-update yt-dlp in the background without blocking UI or showing a window
                tauri::async_runtime::spawn(run_self_update());

                // Configure System Tray icon & menu (Desktop only)
                let show_i =
                    MenuItem::with_id(app, "show", "Abrir VelvetBeat", true, None::<&str>)?;
                let play_i = MenuItem::with_id(
                    app,
                    "play_pause",
                    "Reproducir / Pausar",
                    true,
                    None::<&str>,
                )?;
                let next_i =
                    MenuItem::with_id(app, "next", "Siguiente canción", true, None::<&str>)?;
                let quit_i =
                    MenuItem::with_id(app, "quit", "Salir completamente", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&show_i, &play_i, &next_i, &quit_i])?;

                let mut tray_builder = TrayIconBuilder::new()
                    .menu(&menu)
                    .tooltip("VelvetBeat")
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
            }

            Ok(())
        });

    #[cfg(desktop)]
    let builder = builder.on_window_event(|window, event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            let state = window.state::<AppState>();
            if state.minimize_to_tray.load(Ordering::Relaxed) {
                api.prevent_close();
                let _ = window.hide();
            }
        }
    });

    builder
        .invoke_handler(tauri::generate_handler![
            get_platform_info,
            search_tracks,
            search_playlists,
            fetch_remote_playlist,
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
            export_backup,
            import_backup,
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
        .expect("error while running VelvetBeat");
}
