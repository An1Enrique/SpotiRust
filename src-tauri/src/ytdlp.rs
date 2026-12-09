use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::process::Command;
use tokio::sync::{Mutex, RwLock};

use crate::models::Track;
use crate::storage::exe_dir;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Cached direct audio stream URL valid for up to 4 hours.
#[derive(Debug, Clone)]
pub struct CachedStream {
    pub url: String,
    pub cached_at: Instant,
}

pub const CACHE_TTL: Duration = Duration::from_secs(4 * 3600);

/// Locates `yt-dlp.exe` next to the executable first, falling back to ancestor/project directories.
pub fn resolve_ytdlp_path() -> Result<PathBuf, String> {
    let exe_folder = exe_dir();
    let direct = exe_folder.join("yt-dlp.exe");
    if direct.is_file() {
        return Ok(direct);
    }

    // Fallback for dev/test binaries nested under target/<profile>/
    for ancestor in exe_folder.ancestors().skip(1).take(4) {
        let candidate = ancestor.join("yt-dlp.exe");
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        let cwd_candidate = cwd.join("yt-dlp.exe");
        if cwd_candidate.is_file() {
            return Ok(cwd_candidate);
        }
    }

    Err(format!(
        "No se encontró yt-dlp.exe junto al ejecutable ({})",
        direct.display()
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

/// Silently runs `yt-dlp.exe -U` without blocking the UI or showing a console window.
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
        .map_err(|e| format!("No se pudo ejecutar yt-dlp.exe: {e}"))?;

    if !output.status.success() && output.stdout.is_empty() {
        let err_msg = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Error buscando en yt-dlp: {}", err_msg.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut tracks = Vec::new();

    for line in stdout.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };

        let Some(id) = v.get("id").and_then(|x| x.as_str()) else {
            continue;
        };
        if id.is_empty() {
            continue;
        }

        let title = v
            .get("title")
            .and_then(|x| x.as_str())
            .unwrap_or("Sin título")
            .to_string();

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
        let thumbnail = pick_best_thumbnail(&v, id);

        tracks.push(Track {
            id: id.to_string(),
            title,
            artist,
            duration,
            duration_secs,
            thumbnail,
        });
    }

    Ok(tracks)
}

/// Searches YouTube tracks via `yt-dlp --dump-json --flat-playlist "ytsearch15:<query>"`.
pub async fn search_tracks_ytdlp(query: &str) -> Result<Vec<Track>, String> {
    search_ytdlp_limit(query, 15).await
}

/// Finds the best single YouTube track match for an imported Spotify track (`artist - title`).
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
        .ok_or_else(|| format!("No se encontró coincidencia en YouTube para \"{title}\""))
}

fn is_valid_video_id(video_id: &str) -> bool {
    !video_id.is_empty()
        && video_id.len() <= 32
        && video_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Resolves direct audio stream URL with a 4-hour in-memory RAM cache.
pub async fn resolve_stream_url_cached(
    video_id: &str,
    cache: &Arc<RwLock<HashMap<String, CachedStream>>>,
) -> Result<String, String> {
    if !is_valid_video_id(video_id) {
        return Err("ID de video inválido".to_string());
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
        .map_err(|e| format!("No se pudo ejecutar yt-dlp.exe: {e}"))?;

    if !output.status.success() {
        let err_msg = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Error obteniendo flujo de audio: {}", err_msg.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stream_url = stdout
        .lines()
        .map(str::trim)
        .find(|line| line.starts_with("http://") || line.starts_with("https://"))
        .ok_or_else(|| "yt-dlp no devolvió una URL de audio válida".to_string())?
        .to_string();

    {
        let mut write_guard = cache.write().await;
        // Opportunistically prune expired entries if cache grows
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

    #[tokio::test]
    async fn live_search_and_cached_stream_resolution() {
        let ytdlp = resolve_ytdlp_path().expect("yt-dlp.exe debe existir en el proyecto");
        assert!(ytdlp.is_file());

        let results = search_tracks_ytdlp("daft punk instant crush")
            .await
            .expect("search_tracks_ytdlp debe responder sin error");
        assert!(!results.is_empty(), "Debe devolver resultados de búsqueda");
        let first = &results[0];
        assert!(!first.id.is_empty());
        assert!(!first.title.is_empty());
        assert!(!first.artist.is_empty());
        assert!(first.duration.contains(':'));
        assert!(first.thumbnail.starts_with("http"));

        let cache = Arc::new(RwLock::new(HashMap::new()));
        let url1 = resolve_stream_url_cached(&first.id, &cache)
            .await
            .expect("get_stream_url debe devolver URL de streaming");
        assert!(url1.starts_with("https://") || url1.starts_with("http://"));

        // Second call must hit the 4-hour RAM cache instantaneously
        let t0 = Instant::now();
        let url2 = resolve_stream_url_cached(&first.id, &cache)
            .await
            .expect("cache hit debe funcionar");
        let elapsed = t0.elapsed();
        assert_eq!(url1, url2);
        assert!(elapsed < Duration::from_millis(20), "Cache hit tardó {elapsed:?}");
    }
}
