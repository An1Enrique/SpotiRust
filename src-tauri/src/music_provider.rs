use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{Mutex, RwLock};

use crate::models::{ImportedPlaylist, Track};
use crate::ytdlp::{
    format_duration_mm_ss, is_valid_video_id, CachedStream, CACHE_TTL,
};
#[cfg(desktop)]
use crate::ytdlp::{resolve_stream_url_cached, search_tracks_ytdlp};

const INNERTUBE_SEARCH_URL: &str = "https://www.youtube.com/youtubei/v1/search?prettyPrint=false";
const INNERTUBE_PLAYER_URL: &str = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";

/// Public Piped API mirrors used only as secondary fallback if direct YouTube InnerTube fails.
const PIPED_INSTANCES: &[&str] = &[
    "https://pipedapi.kavin.rocks",
    "https://pipedapi.adminforge.de",
    "https://api.piped.private.coffee",
];

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36")
        .timeout(Duration::from_secs(14))
        .build()
        .map_err(|e| format!("No se pudo preparar la conexión de audio: {e}"))
}

fn parse_duration_text(text: &str) -> (String, Option<u64>) {
    let parts: Vec<u64> = text
        .trim()
        .split(':')
        .filter_map(|p| p.trim().parse::<u64>().ok())
        .collect();
    let secs = match parts.as_slice() {
        [m, s] => Some(m * 60 + s),
        [h, m, s] => Some(h * 3600 + m * 60 + s),
        _ => None,
    };
    format_duration_mm_ss(secs.map(|s| s as f64))
}

fn extract_video_renderers(val: &serde_json::Value, out: &mut Vec<Track>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    match val {
        serde_json::Value::Object(map) => {
            if let Some(vr) = map.get("videoRenderer") {
                if let Some(id) = vr.get("videoId").and_then(|v| v.as_str()) {
                    if is_valid_video_id(id) && !out.iter().any(|t| t.id == id) {
                        let title = vr
                            .pointer("/title/runs/0/text")
                            .or_else(|| vr.pointer("/title/simpleText"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("Sin título")
                            .to_string();
                        let artist = vr
                            .pointer("/ownerText/runs/0/text")
                            .or_else(|| vr.pointer("/shortBylineText/runs/0/text"))
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.trim().is_empty())
                            .unwrap_or("Artista desconocido")
                            .to_string();
                        let dur_text = vr
                            .pointer("/lengthText/simpleText")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        let (duration, duration_secs) = parse_duration_text(dur_text);
                        let thumbnail = vr
                            .pointer("/thumbnail/thumbnails")
                            .and_then(|v| v.as_array())
                            .and_then(|arr| arr.last())
                            .and_then(|t| t.get("url"))
                            .and_then(|u| u.as_str())
                            .filter(|s| s.starts_with("http"))
                            .map(String::from)
                            .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg"));

                        out.push(Track {
                            id: id.to_string(),
                            title,
                            artist,
                            duration,
                            duration_secs,
                            thumbnail,
                        });
                    }
                }
            }
            for child in map.values() {
                if out.len() >= limit {
                    break;
                }
                extract_video_renderers(child, out, limit);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                if out.len() >= limit {
                    break;
                }
                extract_video_renderers(item, out, limit);
            }
        }
        _ => {}
    }
}

/// Direct YouTube InnerTube search (works natively on Android, iOS, and desktop without any external binaries).
pub async fn search_tracks_innertube(query: &str, limit: usize) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let client = build_http_client()?;
    let body = serde_json::json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20250101.00.00",
                "hl": "es",
                "gl": "ES"
            }
        },
        "query": trimmed
    });

    let resp = client
        .post(INNERTUBE_SEARCH_URL)
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Error buscando en YouTube: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("YouTube respondió con error {}", resp.status()));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo resultados de YouTube: {e}"))?;

    let mut tracks = Vec::new();
    extract_video_renderers(&json, &mut tracks, limit);
    if tracks.is_empty() {
        Err("No se encontraron canciones para esa búsqueda.".to_string())
    } else {
        Ok(tracks)
    }
}

fn pick_best_audio_from_innertube_player(json: &serde_json::Value) -> Option<String> {
    let adaptive = json
        .pointer("/streamingData/adaptiveFormats")
        .and_then(|v| v.as_array());
    let formats = json
        .pointer("/streamingData/formats")
        .and_then(|v| v.as_array());

    // 1. Prefer highest-bitrate direct audio/mp4 (AAC-LC M4A works natively on iOS, Android, macOS & Windows)
    if let Some(arr) = adaptive {
        let best_mp4a = arr
            .iter()
            .filter_map(|f| {
                let mime = f.get("mimeType").and_then(|m| m.as_str())?;
                if !mime.starts_with("audio/mp4") {
                    return None;
                }
                let url = f.get("url").and_then(|u| u.as_str())?;
                if !url.starts_with("http") {
                    return None;
                }
                let bitrate = f.get("bitrate").and_then(|b| b.as_u64()).unwrap_or(0);
                Some((bitrate, url.to_string()))
            })
            .max_by_key(|(b, _)| *b);
        if let Some((_, url)) = best_mp4a {
            return Some(url);
        }
    }

    // 2. Fallback to muxed mp4 stream (H.264/AAC — natively supported everywhere)
    if let Some(arr) = formats {
        for f in arr {
            let mime = f.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
            if mime.starts_with("video/mp4") || mime.starts_with("audio/mp4") {
                if let Some(url) = f.get("url").and_then(|u| u.as_str()) {
                    if url.starts_with("http") {
                        return Some(url.to_string());
                    }
                }
            }
        }
    }

    // 3. On iOS/mobile prefer HLS manifest over WebM/Opus (WKWebView throws NotSupportedError on WebM)
    #[cfg(not(desktop))]
    if let Some(hls) = json
        .pointer("/streamingData/hlsManifestUrl")
        .and_then(|v| v.as_str())
        .filter(|s| s.starts_with("http"))
    {
        return Some(hls.to_string());
    }

    // 4. Last resort: any audio/* stream (WebM/Opus works on desktop/Android)
    #[cfg(desktop)]
    if let Some(arr) = adaptive {
        let best_any_audio = arr
            .iter()
            .filter_map(|f| {
                let mime = f.get("mimeType").and_then(|m| m.as_str())?;
                if !mime.starts_with("audio/") {
                    return None;
                }
                let url = f.get("url").and_then(|u| u.as_str())?;
                if !url.starts_with("http") {
                    return None;
                }
                let bitrate = f.get("bitrate").and_then(|b| b.as_u64()).unwrap_or(0);
                Some((bitrate, url.to_string()))
            })
            .max_by_key(|(b, _)| *b);
        if let Some((_, url)) = best_any_audio {
            return Some(url);
        }
    }

    None
}

/// Direct YouTube InnerTube audio stream resolver (ANDROID_VR & IOS clients return direct HTTPS URLs).
pub async fn resolve_stream_url_innertube(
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

    // Try IOS_PRODUCER first (returns unrestricted full-file audio/mp4 + HLS without PO token 1MB cutoff),
    // then IOS and ANDROID_VR as fallbacks.
    let client_configs = [
        (
            "com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
            serde_json::json!({
                "clientName": "IOS_PRODUCER",
                "clientVersion": "0.147.945",
                "deviceMake": "Apple",
                "deviceModel": "iPhone16,2",
                "osName": "iPhone",
                "osVersion": "18.3.2.22D82",
                "hl": "es",
                "gl": "ES"
            }),
        ),
        (
            "com.google.ios.youtube/20.03.02 (iPhone16,2; U; CPU iOS 18_2 like Mac OS X;)",
            serde_json::json!({
                "clientName": "IOS",
                "clientVersion": "20.03.02",
                "deviceMake": "Apple",
                "deviceModel": "iPhone16,2",
                "osName": "iPhone",
                "osVersion": "18.2.0.22C152",
                "hl": "es",
                "gl": "ES"
            }),
        ),
        (
            "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
            serde_json::json!({
                "clientName": "ANDROID_VR",
                "clientVersion": "1.65.10",
                "deviceMake": "Oculus",
                "deviceModel": "Quest 3",
                "osName": "Android",
                "osVersion": "12L",
                "androidSdkVersion": 32,
                "hl": "es",
                "gl": "ES"
            }),
        ),
    ];

    for (ua, client_ctx) in client_configs {
        let body = serde_json::json!({
            "videoId": video_id,
            "context": { "client": client_ctx },
            "contentCheckOk": true,
            "racyCheckOk": true
        });

        let Ok(resp) = client
            .post(INNERTUBE_PLAYER_URL)
            .header("User-Agent", ua)
            .header("Content-Type", "application/json")
            .json(&body)
            .send()
            .await
        else {
            continue;
        };

        if !resp.status().is_success() {
            continue;
        }
        let Ok(json) = resp.json::<serde_json::Value>().await else {
            continue;
        };

        if let Some(stream_url) = pick_best_audio_from_innertube_player(&json) {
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

    Err("No se pudo obtener el audio directo desde YouTube.".to_string())
}

/// Secondary Piped HTTP search fallback.
pub async fn search_tracks_piped(query: &str) -> Result<Vec<Track>, String> {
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

/// Secondary Piped HTTP stream resolver fallback.
pub async fn resolve_stream_url_piped(
    video_id: &str,
    cache: &Arc<RwLock<HashMap<String, CachedStream>>>,
) -> Result<String, String> {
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

pub async fn search_tracks_http(query: &str, limit: usize) -> Result<Vec<Track>, String> {
    match search_tracks_innertube(query, limit).await {
        Ok(tracks) if !tracks.is_empty() => Ok(tracks),
        _ => {
            let mut piped = search_tracks_piped(query).await?;
            piped.truncate(limit);
            Ok(piped)
        }
    }
}

pub async fn resolve_stream_url_http(
    video_id: &str,
    cache: &Arc<RwLock<HashMap<String, CachedStream>>>,
) -> Result<String, String> {
    match resolve_stream_url_innertube(video_id, cache).await {
        Ok(url) => Ok(url),
        Err(_) => resolve_stream_url_piped(video_id, cache).await,
    }
}

/// Unified MusicProvider search: uses `yt-dlp` on desktop with direct InnerTube fallback,
/// and direct InnerTube (with Piped fallback) on mobile (Android/iOS).
pub async fn provider_search_tracks(query: &str) -> Result<Vec<Track>, String> {
    #[cfg(desktop)]
    {
        match search_tracks_ytdlp(query).await {
            Ok(tracks) => Ok(tracks),
            Err(_) => search_tracks_http(query, 15).await,
        }
    }
    #[cfg(not(desktop))]
    {
        search_tracks_http(query, 15).await
    }
}

/// Unified MusicProvider limited search used by Recommendations and Radio Autoplay.
pub async fn provider_search_limit(query: &str, limit: usize) -> Result<Vec<Track>, String> {
    #[cfg(desktop)]
    {
        match crate::ytdlp::search_ytdlp_limit(query, limit).await {
            Ok(tracks) if !tracks.is_empty() => Ok(tracks),
            _ => search_tracks_http(query, limit).await,
        }
    }
    #[cfg(not(desktop))]
    {
        search_tracks_http(query, limit).await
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

    let query = format!("{artist} - {title} official audio");
    let results = search_tracks_http(&query, 3).await?;
    results
        .into_iter()
        .next()
        .ok_or_else(|| format!("No se encontró \"{title}\" para reproducir"))
}

/// Preloads a track's stream URL in the background via the active MusicProvider (desktop or mobile).
pub fn spawn_provider_preload(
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

        let _ = provider_resolve_stream_url(&video_id, &cache).await;

        let mut set = inflight.lock().await;
        set.remove(&video_id);
    });
}

/// Extracts a YouTube playlist ID (`list=...`) from a YouTube or YouTube Music URL (or raw ID).
fn extract_youtube_playlist_id(input: &str) -> Option<String> {
    let trimmed = input.trim();
    if let Some(idx) = trimmed.find("list=") {
        let rest = &trimmed[idx + 5..];
        let id = rest.split(['&', '#', '/', ' ']).next().unwrap_or("").trim();
        if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
            return Some(id.to_string());
        }
    }
    if (trimmed.starts_with("PL") || trimmed.starts_with("OLAK5uy_") || trimmed.starts_with("RD"))
        && trimmed.len() >= 10
        && trimmed.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Some(trimmed.to_string());
    }
    None
}

fn collect_playlist_video_renderers(
    val: &serde_json::Value,
    out: &mut Vec<Track>,
    seen: &mut HashSet<String>,
    cont_token: &mut Option<String>,
    max_tracks: usize,
) {
    if out.len() >= max_tracks {
        return;
    }
    match val {
        serde_json::Value::Object(map) => {
            if let Some(pvr) = map.get("playlistVideoRenderer") {
                if let Some(id) = pvr.get("videoId").and_then(|v| v.as_str()) {
                    if is_valid_video_id(id) && seen.insert(id.to_string()) {
                        let title = pvr
                            .pointer("/title/runs/0/text")
                            .or_else(|| pvr.pointer("/title/simpleText"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("Sin título")
                            .to_string();
                        let artist = pvr
                            .pointer("/shortBylineText/runs/0/text")
                            .or_else(|| pvr.pointer("/longBylineText/runs/0/text"))
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.trim().is_empty())
                            .unwrap_or("Artista desconocido")
                            .to_string();
                        let (duration, duration_secs) = pvr
                            .get("lengthSeconds")
                            .and_then(|v| v.as_str())
                            .and_then(|s| s.parse::<f64>().ok())
                            .map(|s| format_duration_mm_ss(Some(s)))
                            .unwrap_or_else(|| {
                                let txt = pvr
                                    .pointer("/lengthText/simpleText")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("");
                                parse_duration_text(txt)
                            });
                        let thumbnail = format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg");
                        out.push(Track {
                            id: id.to_string(),
                            title,
                            artist,
                            duration,
                            duration_secs,
                            thumbnail,
                        });
                    }
                }
            }
            if let Some(ppvr) = map.get("playlistPanelVideoRenderer") {
                if let Some(id) = ppvr.get("videoId").and_then(|v| v.as_str()) {
                    if is_valid_video_id(id) && seen.insert(id.to_string()) {
                        let title = ppvr
                            .pointer("/title/simpleText")
                            .or_else(|| ppvr.pointer("/title/runs/0/text"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("Sin título")
                            .to_string();
                        let artist = ppvr
                            .pointer("/shortBylineText/runs/0/text")
                            .or_else(|| ppvr.pointer("/longBylineText/runs/0/text"))
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.trim().is_empty())
                            .unwrap_or("Artista desconocido")
                            .to_string();
                        let dur_txt = ppvr
                            .pointer("/lengthText/simpleText")
                            .or_else(|| ppvr.pointer("/lengthText/runs/0/text"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        let (duration, duration_secs) = parse_duration_text(dur_txt);
                        let thumbnail = format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg");
                        out.push(Track {
                            id: id.to_string(),
                            title,
                            artist,
                            duration,
                            duration_secs,
                            thumbnail,
                        });
                    }
                }
            }
            if cont_token.is_none() {
                if let Some(tok) = map
                    .get("continuationCommand")
                    .and_then(|c| c.get("token"))
                    .and_then(|v| v.as_str())
                {
                    if !tok.is_empty() {
                        *cont_token = Some(tok.to_string());
                    }
                } else if let Some(tok) = map
                    .get("nextContinuationData")
                    .and_then(|c| c.get("continuation"))
                    .and_then(|v| v.as_str())
                {
                    if !tok.is_empty() {
                        *cont_token = Some(tok.to_string());
                    }
                }
            }
            for child in map.values() {
                if out.len() >= max_tracks {
                    break;
                }
                collect_playlist_video_renderers(child, out, seen, cont_token, max_tracks);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                if out.len() >= max_tracks {
                    break;
                }
                collect_playlist_video_renderers(item, out, seen, cont_token, max_tracks);
            }
        }
        _ => {}
    }
}

/// Pure-HTTP YouTube / YouTube Music playlist importer (works on iPhone, Android, macOS, Windows with zero binaries).
pub async fn import_youtube_playlist_http(url: &str) -> Result<ImportedPlaylist, String> {
    let list_id = extract_youtube_playlist_id(url).ok_or_else(|| {
        "Enlace de lista de YouTube no válido. Copia el enlace completo de la playlist (debe incluir \"list=\").".to_string()
    })?;

    let client = build_http_client()?;
    let mut name = String::new();
    let mut tracks: Vec<Track> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let max_tracks = 500usize;

    // 1. Primary: InnerTube browse (ANDROID) returns playlist metadata + playlistVideoRenderer + continuations
    let browse_url = "https://www.youtube.com/youtubei/v1/browse?prettyPrint=false";
    let android_ctx = serde_json::json!({
        "client": {
            "clientName": "ANDROID",
            "clientVersion": "20.10.38",
            "androidSdkVersion": 34,
            "hl": "es",
            "gl": "ES"
        }
    });

    if let Ok(resp) = client
        .post(browse_url)
        .header(
            "User-Agent",
            "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
        )
        .header("Content-Type", "application/json")
        .json(&serde_json::json!({
            "context": android_ctx,
            "browseId": format!("VL{list_id}")
        }))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                if let Some(t) = json
                    .pointer("/metadata/playlistMetadataRenderer/title")
                    .or_else(|| json.pointer("/header/playlistHeaderRenderer/title/simpleText"))
                    .or_else(|| json.pointer("/header/pageHeaderRenderer/pageTitle"))
                    .and_then(|v| v.as_str())
                {
                    name = t.trim().to_string();
                }

                let mut next_tok: Option<String> = None;
                collect_playlist_video_renderers(&json, &mut tracks, &mut seen, &mut next_tok, max_tracks);

                // Follow up to 4 continuation pages (~500 tracks max)
                for _ in 0..4 {
                    if tracks.len() >= max_tracks {
                        break;
                    }
                    let Some(tok) = next_tok.take() else {
                        break;
                    };
                    let Ok(c_resp) = client
                        .post(browse_url)
                        .header(
                            "User-Agent",
                            "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
                        )
                        .header("Content-Type", "application/json")
                        .json(&serde_json::json!({
                            "context": android_ctx,
                            "continuation": tok
                        }))
                        .send()
                        .await
                    else {
                        break;
                    };
                    if !c_resp.status().is_success() {
                        break;
                    }
                    let Ok(c_json) = c_resp.json::<serde_json::Value>().await else {
                        break;
                    };
                    let prev_len = tracks.len();
                    collect_playlist_video_renderers(&c_json, &mut tracks, &mut seen, &mut next_tok, max_tracks);
                    if tracks.len() == prev_len {
                        break;
                    }
                }
            }
        }
    }

    // 2. Fallback: InnerTube next (WEB) handles Mixes/RD... and playlists where browse returns no items
    if tracks.is_empty() {
        let next_url = "https://www.youtube.com/youtubei/v1/next?prettyPrint=false";
        if let Ok(resp) = client
            .post(next_url)
            .header("User-Agent", "Mozilla/5.0")
            .header("Content-Type", "application/json")
            .json(&serde_json::json!({
                "context": {
                    "client": {
                        "clientName": "WEB",
                        "clientVersion": "2.20260708.00.00",
                        "hl": "es",
                        "gl": "ES"
                    }
                },
                "playlistId": list_id
            }))
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(json) = resp.json::<serde_json::Value>().await {
                    if name.is_empty() {
                        if let Some(t) = json
                            .pointer("/contents/twoColumnWatchNextResults/playlist/playlist/title")
                            .and_then(|v| v.as_str())
                        {
                            name = t.trim().to_string();
                        }
                    }
                    let mut dummy: Option<String> = None;
                    collect_playlist_video_renderers(&json, &mut tracks, &mut seen, &mut dummy, max_tracks);
                }
            }
        }
    }

    if tracks.is_empty() {
        return Err(
            "No se encontraron canciones en esa lista de YouTube. Comprueba que la playlist sea pública o no listada.".to_string(),
        );
    }

    let cover = tracks
        .first()
        .map(|t| t.thumbnail.clone())
        .unwrap_or_default();
    if name.is_empty() {
        name = "Playlist de YouTube".to_string();
    }

    Ok(ImportedPlaylist {
        name,
        cover,
        tracks,
        source: "youtube".to_string(),
        warning: None,
    })
}

/// Unified MusicProvider stream resolver: uses `yt-dlp` on desktop with direct InnerTube fallback,
/// and direct InnerTube (with Piped fallback) on mobile (Android/iOS).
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
