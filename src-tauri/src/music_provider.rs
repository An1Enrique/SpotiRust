use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;

use crate::models::Track;
use crate::ytdlp::{
    format_duration_mm_ss, is_valid_video_id, resolve_stream_url_cached, search_tracks_ytdlp,
    CachedStream, CACHE_TTL,
};

/// Public Piped API mirrors used as a pure-HTTP fallback on desktop (when yt-dlp is unavailable)
/// and as the primary binary-free music engine on Android & iOS where external binaries cannot run.
const PIPED_INSTANCES: &[&str] = &[
    "https://pipedapi.kavin.rocks",
    "https://pipedapi.adminforge.de",
    "https://api.piped.private.coffee",
];

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("SpotiRust/1.0.0")
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("No se pudo preparar la conexión de audio: {e}"))
}

/// Pure-HTTP search using Piped API (zero external binaries — works on Android, iOS, and desktop fallback).
pub async fn search_tracks_http(query: &str) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let client = build_http_client()?;
    let mut last_err = String::from("No se pudo buscar música en este momento.");

    for base in PIPED_INSTANCES {
        let url = format!("{base}/search");
        let resp = match client
            .get(&url)
            .query(&[("q", trimmed), ("filter", "music_songs")])
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                last_err = format!("Servidor respondió con error {}", r.status());
                continue;
            }
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };

        let Ok(json) = resp.json::<serde_json::Value>().await else {
            continue;
        };
        let Some(items) = json.get("items").and_then(|v| v.as_array()) else {
            continue;
        };

        let mut tracks = Vec::new();
        for item in items.iter().take(15) {
            let raw_url = item.get("url").and_then(|v| v.as_str()).unwrap_or("");
            let id = raw_url
                .split("v=")
                .nth(1)
                .map(|s| s.split('&').next().unwrap_or(s))
                .unwrap_or("")
                .trim();
            if !is_valid_video_id(id) {
                continue;
            }

            let title = item
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Sin título")
                .to_string();
            let artist = item
                .get("uploaderName")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Artista desconocido")
                .to_string();
            let dur_f64 = item.get("duration").and_then(|v| v.as_f64());
            let (duration, duration_secs) = format_duration_mm_ss(dur_f64);
            let thumbnail = item
                .get("thumbnail")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(String::from)
                .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg"));

            tracks.push(Track {
                id: id.to_string(),
                title,
                artist,
                duration,
                duration_secs,
                thumbnail,
            });
        }

        if !tracks.is_empty() {
            return Ok(tracks);
        }
    }

    Err(format!(
        "No se pudieron cargar resultados de música ({last_err})."
    ))
}

/// Pure-HTTP audio stream resolver using Piped API (zero external binaries — Android & iOS ready).
pub async fn resolve_stream_url_http(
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

    let client = build_http_client()?;
    let mut last_err = String::from("No se pudo obtener el audio.");

    for base in PIPED_INSTANCES {
        let url = format!("{base}/streams/{video_id}");
        let resp = match client.get(&url).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                last_err = format!("Error {}", r.status());
                continue;
            }
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };

        let Ok(json) = resp.json::<serde_json::Value>().await else {
            continue;
        };
        let Some(streams) = json.get("audioStreams").and_then(|v| v.as_array()) else {
            continue;
        };

        let best = streams
            .iter()
            .filter_map(|s| {
                let u = s.get("url").and_then(|x| x.as_str())?;
                if !u.starts_with("http") {
                    return None;
                }
                let bitrate = s.get("bitrate").and_then(|x| x.as_u64()).unwrap_or(0);
                Some((bitrate, u.to_string()))
            })
            .max_by_key(|(b, _)| *b);

        if let Some((_, stream_url)) = best {
            let mut write_guard = cache.write().await;
            write_guard.insert(
                video_id.to_string(),
                CachedStream {
                    url: stream_url.clone(),
                    cached_at: Instant::now(),
                },
            );
            return Ok(stream_url);
        }
    }

    Err(format!("No se pudo cargar el audio ({last_err})."))
}

/// Unified MusicProvider search: uses `yt-dlp` on desktop with pure-HTTP fallback,
/// and pure-HTTP directly on mobile (Android/iOS).
pub async fn provider_search_tracks(query: &str) -> Result<Vec<Track>, String> {
    #[cfg(desktop)]
    {
        match search_tracks_ytdlp(query).await {
            Ok(tracks) => Ok(tracks),
            Err(_) => search_tracks_http(query).await,
        }
    }
    #[cfg(not(desktop))]
    {
        search_tracks_http(query).await
    }
}

/// Unified MusicProvider limited search used by Recommendations and Radio Autoplay.
pub async fn provider_search_limit(query: &str, limit: usize) -> Result<Vec<Track>, String> {
    #[cfg(desktop)]
    {
        match crate::ytdlp::search_ytdlp_limit(query, limit).await {
            Ok(tracks) if !tracks.is_empty() => Ok(tracks),
            _ => {
                let mut http_tracks = search_tracks_http(query).await?;
                http_tracks.truncate(limit);
                Ok(http_tracks)
            }
        }
    }
    #[cfg(not(desktop))]
    {
        let mut http_tracks = search_tracks_http(query).await?;
        http_tracks.truncate(limit);
        Ok(http_tracks)
    }
}

/// Unified MusicProvider matcher for imported Spotify / CSV tracks (works on Desktop & Mobile).
pub async fn provider_match_spotify_track(title: &str, artist: &str) -> Result<Track, String> {
    #[cfg(desktop)]
    {
        if let Ok(t) = crate::ytdlp::match_spotify_track_on_youtube(title, artist).await {
            return Ok(t);
        }
    }

    let query = format!("{artist} - {title}");
    let results = search_tracks_http(&query).await?;
    results
        .into_iter()
        .next()
        .ok_or_else(|| format!("No se encontró \"{title}\" para reproducir"))
}

/// Unified MusicProvider stream resolver: uses `yt-dlp` on desktop with pure-HTTP fallback,
/// and pure-HTTP directly on mobile (Android/iOS).
pub async fn provider_resolve_stream_url(
    video_id: &str,
    cache: &Arc<RwLock<HashMap<String, CachedStream>>>,
) -> Result<String, String> {
    #[cfg(desktop)]
    {
        match resolve_stream_url_cached(video_id, cache).await {
            Ok(url) => Ok(url),
            Err(_) => resolve_stream_url_http(video_id, cache).await,
        }
    }
    #[cfg(not(desktop))]
    {
        resolve_stream_url_http(video_id, cache).await
    }
}
