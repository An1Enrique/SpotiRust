use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::fs;
use tokio::process::Command;
use tokio::sync::{Mutex, RwLock};

use crate::models::{ImportedPlaylist, Track};
use crate::storage::{data_dir, exe_dir};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Cached direct audio stream URL valid for up to 4 hours.
#[derive(Debug, Clone)]
pub struct CachedStream {
    pub url: String,
    pub cached_at: Instant,
}

pub const CACHE_TTL: Duration = Duration::from_secs(4 * 3600);

pub fn ytdlp_binary_name() -> &'static str {
    #[cfg(windows)]
    {
        "yt-dlp.exe"
    }
    #[cfg(not(windows))]
    {
        "yt-dlp"
    }
}

/// Locates `yt-dlp` in `data_dir()`, next to the executable, ancestor/cwd folders, or Homebrew on macOS.
pub fn resolve_ytdlp_path() -> Result<PathBuf, String> {
    let bin = ytdlp_binary_name();

    let in_data = data_dir().join(bin);
    if in_data.is_file() {
        return Ok(in_data);
    }

    let exe_folder = exe_dir();
    let direct = exe_folder.join(bin);
    if direct.is_file() {
        return Ok(direct);
    }

    // Fallback for dev/test binaries nested under target/<profile>/
    for ancestor in exe_folder.ancestors().skip(1).take(4) {
        let candidate = ancestor.join(bin);
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        let cwd_candidate = cwd.join(bin);
        if cwd_candidate.is_file() {
            return Ok(cwd_candidate);
        }
    }

    #[cfg(target_os = "macos")]
    {
        for brew_path in ["/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp"] {
            let p = PathBuf::from(brew_path);
            if p.is_file() {
                return Ok(p);
            }
        }
    }

    Err(format!(
        "No se encontró el motor de música ({bin}). Puedes descargarlo automáticamente desde Ajustes → Reparar."
    ))
}

/// Creates a `tokio::process::Command` configured with `CREATE_NO_WINDOW` on Windows.
pub fn hidden_command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Silently runs `yt-dlp -U` without blocking the UI or showing a console window.
pub async fn run_self_update() {
    if let Ok(ytdlp) = resolve_ytdlp_path() {
        let _ = hidden_command(&ytdlp)
            .arg("-U")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .await;
    }
}

/// Downloads the latest `yt-dlp` binary directly into `data_dir()` (stable or nightly).
pub async fn download_ytdlp_binary(use_nightly: bool) -> Result<PathBuf, String> {
    let bin = ytdlp_binary_name();
    let target_dir = data_dir();
    let _ = fs::create_dir_all(&target_dir).await;
    let target_path = target_dir.join(bin);

    let url = if use_nightly {
        #[cfg(windows)]
        {
            "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp.exe"
        }
        #[cfg(target_os = "macos")]
        {
            "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp_macos"
        }
        #[cfg(all(not(windows), not(target_os = "macos")))]
        {
            "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp"
        }
    } else {
        #[cfg(windows)]
        {
            "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
        }
        #[cfg(target_os = "macos")]
        {
            "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos"
        }
        #[cfg(all(not(windows), not(target_os = "macos")))]
        {
            "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp"
        }
    };

    let client = reqwest::Client::builder()
        .user_agent("VelvetBeat/1.0.2")
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|e| format!("No se pudo iniciar la descarga del motor de música: {e}"))?;

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar para descargar el motor de música: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "El servidor respondió con error ({}) al descargar el motor de música",
            resp.status()
        ));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Error descargando el motor de música: {e}"))?;

    if bytes.len() < 100_000 {
        return Err("El archivo descargado parece incompleto. Inténtalo de nuevo.".to_string());
    }

    let tmp_path = target_dir.join(format!("{bin}.new"));
    fs::write(&tmp_path, &bytes)
        .await
        .map_err(|e| format!("No se pudo guardar el motor de música en la carpeta: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o755)).await;
    }

    if fs::rename(&tmp_path, &target_path).await.is_err() {
        let _ = fs::remove_file(&target_path).await;
        fs::rename(&tmp_path, &target_path)
            .await
            .map_err(|e| format!("No se pudo reemplazar el motor de música: {e}"))?;
    }

    Ok(target_path)
}

/// Updates existing `yt-dlp` (or reinstalls it from GitHub if missing or broken).
pub async fn update_or_reinstall_ytdlp(use_nightly: bool) -> Result<String, String> {
    if let Ok(ytdlp) = resolve_ytdlp_path() {
        let mut cmd = hidden_command(&ytdlp);
        if use_nightly {
            cmd.args(["--update-to", "nightly"]);
        } else {
            cmd.arg("-U");
        }

        if let Ok(output) = cmd.output().await {
            if output.status.success() {
                let ver_out = hidden_command(&ytdlp).arg("--version").output().await.ok();
                let ver = ver_out
                    .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "actualizada".to_string());
                return Ok(if use_nightly {
                    format!("Motor de música actualizado a la versión experimental ({ver}).")
                } else {
                    format!("Motor de música al día (versión {ver}).")
                });
            }
        }
    }

    // Fallback: fresh download from GitHub
    let path = download_ytdlp_binary(use_nightly).await?;
    let ver_out = hidden_command(&path).arg("--version").output().await.ok();
    let ver = ver_out
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "reciente".to_string());

    Ok(if use_nightly {
        format!("Motor de música reinstalado en versión experimental ({ver}).")
    } else {
        format!("Motor de música reinstalado correctamente (versión {ver}).")
    })
}

pub fn format_duration_mm_ss(seconds_opt: Option<f64>) -> (String, Option<u64>) {
    match seconds_opt {
        Some(secs) if secs.is_finite() && secs >= 0.0 => {
            let total = secs.round() as u64;
            let mins = total / 60;
            let rem = total % 60;
            (format!("{mins:02}:{rem:02}"), Some(total))
        }
        _ => ("00:00".to_string(), None),
    }
}

fn pick_best_thumbnail(v: &serde_json::Value, video_id: &str) -> String {
    if let Some(arr) = v.get("thumbnails").and_then(|t| t.as_array()) {
        if let Some(best) = arr
            .iter()
            .filter_map(|item| {
                let url = item.get("url").and_then(|u| u.as_str())?;
                let width = item.get("width").and_then(|w| w.as_u64()).unwrap_or(0);
                Some((width, url))
            })
            .max_by_key(|(w, _)| *w)
        {
            return best.1.to_string();
        }
    }

    if let Some(thumb) = v.get("thumbnail").and_then(|t| t.as_str()) {
        if !thumb.is_empty() {
            return thumb.to_string();
        }
    }

    format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg")
}

fn parse_track_from_json(v: &serde_json::Value) -> Option<Track> {
    let id = v.get("id").and_then(|x| x.as_str())?;
    if id.is_empty() {
        return None;
    }

    let title = v
        .get("title")
        .and_then(|x| x.as_str())
        .unwrap_or("Sin título")
        .to_string();

    // Skip deleted/private placeholders in YouTube playlists
    let lower_title = title.to_lowercase();
    if lower_title == "[deleted video]" || lower_title == "[private video]" {
        return None;
    }

    let artist = v
        .get("artist")
        .or_else(|| v.get("uploader"))
        .or_else(|| v.get("channel"))
        .and_then(|x| x.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Artista desconocido")
        .to_string();

    let dur_f64 = v.get("duration").and_then(|d| d.as_f64());
    let (duration, duration_secs) = format_duration_mm_ss(dur_f64);
    let thumbnail = pick_best_thumbnail(v, id);

    Some(Track {
        id: id.to_string(),
        title,
        artist,
        duration,
        duration_secs,
        thumbnail,
    })
}

pub fn is_youtube_url(input: &str) -> bool {
    let lower = input.trim().to_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://"))
        && (lower.contains("youtube.com/")
            || lower.contains("youtu.be/")
            || lower.contains("music.youtube.com/"))
}

/// Searches YouTube tracks via `yt-dlp --dump-json --flat-playlist "ytsearch{limit}:<query>"`.
pub(crate) async fn search_ytdlp_limit(query: &str, limit: usize) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let ytdlp = resolve_ytdlp_path()?;
    let search_arg = format!("ytsearch{limit}:{trimmed}");

    let output = hidden_command(&ytdlp)
        .args([
            "--dump-json",
            "--flat-playlist",
            "--no-warnings",
            "--encoding",
            "utf-8",
            &search_arg,
        ])
        .output()
        .await
        .map_err(|e| format!("No se pudo ejecutar el motor de música: {e}"))?;

    if !output.status.success() && output.stdout.is_empty() {
        let err_msg = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "No se pudieron obtener resultados en este momento ({})",
            err_msg.trim()
        ));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut tracks = Vec::new();
    for line in stdout.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(line) {
            if let Some(track) = parse_track_from_json(&v) {
                tracks.push(track);
            }
        }
    }

    Ok(tracks)
}

/// Resolves a direct YouTube video or playlist URL pasted into the search bar.
pub async fn resolve_youtube_url_tracks(url: &str) -> Result<Vec<Track>, String> {
    let trimmed = url.trim();
    let ytdlp = resolve_ytdlp_path()?;

    let is_playlist_only = trimmed.contains("/playlist?") || trimmed.contains("/playlist/");
    let mut args = vec![
        "--dump-json",
        "--flat-playlist",
        "--no-warnings",
        "--encoding",
        "utf-8",
    ];
    if !is_playlist_only {
        args.push("--no-playlist");
    }
    args.push(trimmed);

    let output = hidden_command(&ytdlp)
        .args(&args)
        .output()
        .await
        .map_err(|e| format!("No se pudo abrir el enlace de YouTube: {e}"))?;

    if !output.status.success() && output.stdout.is_empty() {
        return Err("No se pudo leer ese enlace de YouTube. Comprueba que sea público.".to_string());
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut tracks = Vec::new();
    for line in stdout.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(line) {
            if let Some(track) = parse_track_from_json(&v) {
                tracks.push(track);
            }
        }
    }

    if tracks.is_empty() {
        return Err("No se encontraron canciones en ese enlace de YouTube.".to_string());
    }
    Ok(tracks)
}

/// Imports an entire public YouTube / YouTube Music playlist with NO 100-song limit.
pub async fn import_youtube_playlist(url: &str) -> Result<ImportedPlaylist, String> {
    let trimmed = url.trim();
    if !is_youtube_url(trimmed) {
        return Err("Ese enlace no parece ser de YouTube o YouTube Music.".to_string());
    }

    let ytdlp = resolve_ytdlp_path()?;
    let output = hidden_command(&ytdlp)
        .args([
            "--dump-json",
            "--flat-playlist",
            "--no-warnings",
            "--encoding",
            "utf-8",
            trimmed,
        ])
        .output()
        .await
        .map_err(|e| format!("No se pudo leer la lista de YouTube: {e}"))?;

    if !output.status.success() && output.stdout.is_empty() {
        return Err(
            "No se pudo importar la lista de YouTube. Asegúrate de que sea pública o no listada."
                .to_string(),
        );
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut tracks = Vec::new();
    let mut playlist_name = String::new();

    for line in stdout.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };

        if playlist_name.is_empty() {
            if let Some(pl_title) = v
                .get("playlist_title")
                .or_else(|| v.get("playlist"))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                playlist_name = pl_title.to_string();
            }
        }

        if let Some(track) = parse_track_from_json(&v) {
            tracks.push(track);
        }
    }

    if tracks.is_empty() {
        return Err("La lista de YouTube está vacía o es privada.".to_string());
    }

    if playlist_name.is_empty() {
        playlist_name = "Playlist de YouTube".to_string();
    }

    let cover = tracks
        .first()
        .map(|t| t.thumbnail.clone())
        .unwrap_or_default();

    Ok(ImportedPlaylist {
        name: playlist_name,
        cover,
        tracks,
        source: "youtube".to_string(),
        warning: None,
    })
}

/// Searches YouTube tracks, or resolves a direct YouTube URL if pasted.
pub async fn search_tracks_ytdlp(query: &str) -> Result<Vec<Track>, String> {
    if is_youtube_url(query) {
        return resolve_youtube_url_tracks(query).await;
    }
    search_ytdlp_limit(query, 15).await
}

/// Finds the best single YouTube track match for an imported Spotify/CSV track (`artist - title`).
pub async fn match_spotify_track_on_youtube(title: &str, artist: &str) -> Result<Track, String> {
    let query = format!("{artist} - {title} audio");
    let results = search_ytdlp_limit(&query, 1).await?;
    if let Some(first) = results.into_iter().next() {
        return Ok(first);
    }

    let fallback_query = format!("{artist} {title}");
    search_ytdlp_limit(&fallback_query, 1)
        .await?
        .into_iter()
        .next()
        .ok_or_else(|| format!("No se encontró \"{title}\" para reproducir"))
}

pub fn is_valid_video_id(video_id: &str) -> bool {
    !video_id.is_empty()
        && video_id.len() <= 32
        && video_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Removes a single video_id from the RAM stream cache (e.g. after an expired URL error).
pub async fn invalidate_stream_cache_entry(
    video_id: &str,
    cache: &Arc<RwLock<HashMap<String, CachedStream>>>,
) {
    let mut write_guard = cache.write().await;
    write_guard.remove(video_id);
}

/// Clears the entire RAM stream cache (used by the Repair assistant).
pub async fn clear_stream_cache(cache: &Arc<RwLock<HashMap<String, CachedStream>>>) -> usize {
    let mut write_guard = cache.write().await;
    let count = write_guard.len();
    write_guard.clear();
    count
}

/// Resolves direct audio stream URL with a 4-hour in-memory RAM cache.
pub async fn resolve_stream_url_cached(
    video_id: &str,
    cache: &Arc<RwLock<HashMap<String, CachedStream>>>,
) -> Result<String, String> {
    if !is_valid_video_id(video_id) {
        return Err("Identificador de canción no válido".to_string());
    }

    {
        let read_guard = cache.read().await;
        if let Some(entry) = read_guard.get(video_id) {
            if entry.cached_at.elapsed() < CACHE_TTL {
                return Ok(entry.url.clone());
            }
        }
    }

    let ytdlp = resolve_ytdlp_path()?;
    let watch_url = format!("https://www.youtube.com/watch?v={video_id}");

    let output = hidden_command(&ytdlp)
        .args(["-g", "-f", "bestaudio", "--no-warnings", &watch_url])
        .output()
        .await
        .map_err(|e| format!("No se pudo ejecutar el motor de música: {e}"))?;

    if !output.status.success() {
        let err_msg = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "No se pudo cargar el audio. Si pasa con varias canciones, usa el botón Reparar en Ajustes. ({})",
            err_msg.trim()
        ));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stream_url = stdout
        .lines()
        .map(str::trim)
        .find(|line| line.starts_with("http://") || line.starts_with("https://"))
        .ok_or_else(|| "No se pudo obtener el audio de esta canción".to_string())?
        .to_string();

    {
        let mut write_guard = cache.write().await;
        if write_guard.len() > 200 {
            write_guard.retain(|_, v| v.cached_at.elapsed() < CACHE_TTL);
        }
        write_guard.insert(
            video_id.to_string(),
            CachedStream {
                url: stream_url.clone(),
                cached_at: Instant::now(),
            },
        );
    }

    Ok(stream_url)
}

/// Preloads a track's stream URL in the background if not already cached or currently resolving.
pub fn spawn_preload(
    video_id: String,
    cache: Arc<RwLock<HashMap<String, CachedStream>>>,
    inflight: Arc<Mutex<HashSet<String>>>,
) {
    if !is_valid_video_id(&video_id) {
        return;
    }

    tokio::spawn(async move {
        {
            let read_guard = cache.read().await;
            if let Some(entry) = read_guard.get(&video_id) {
                if entry.cached_at.elapsed() < CACHE_TTL {
                    return;
                }
            }
        }

        {
            let mut set = inflight.lock().await;
            if !set.insert(video_id.clone()) {
                return;
            }
        }

        let _ = resolve_stream_url_cached(&video_id, &cache).await;

        let mut set = inflight.lock().await;
        set.remove(&video_id);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_mm_ss_correctly() {
        assert_eq!(format_duration_mm_ss(Some(340.0)), ("05:40".to_string(), Some(340)));
        assert_eq!(format_duration_mm_ss(Some(9.2)), ("00:09".to_string(), Some(9)));
        assert_eq!(format_duration_mm_ss(Some(4275.0)), ("71:15".to_string(), Some(4275)));
        assert_eq!(format_duration_mm_ss(None), ("00:00".to_string(), None));
    }

    #[test]
    fn validates_video_ids() {
        assert!(is_valid_video_id("a5uQMwRMHcs"));
        assert!(is_valid_video_id("dQw4w9WgXcQ"));
        assert!(!is_valid_video_id(""));
        assert!(!is_valid_video_id("bad id with spaces"));
        assert!(!is_valid_video_id("https://evil.com"));
    }

    #[test]
    fn detects_youtube_urls() {
        assert!(is_youtube_url("https://www.youtube.com/watch?v=a5uQMwRMHcs"));
        assert!(is_youtube_url("https://youtu.be/a5uQMwRMHcs"));
        assert!(is_youtube_url("https://music.youtube.com/playlist?list=PL123"));
        assert!(!is_youtube_url("daft punk instant crush"));
    }
}
