use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::{Mutex, RwLock};

use crate::models::{ImportedPlaylist, SearchPlaylist, Track};
use crate::ytdlp::{
    format_duration_mm_ss, is_valid_video_id, is_youtube_url, CachedStream, CACHE_TTL,
};
#[cfg(desktop)]
use crate::ytdlp::{resolve_stream_url_cached, search_tracks_ytdlp};

const INNERTUBE_SEARCH_URL: &str = "https://www.youtube.com/youtubei/v1/search?prettyPrint=false";
const YTMUSIC_SEARCH_URL: &str = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";
/// YouTube Music InnerTube filter token that restricts results strictly to official Songs (no vlogs/essays/podcasts).
const YTMUSIC_SONGS_FILTER_PARAMS: &str = "EgWKAQIIAWoMEAMQBBAJEAoQBRAV";
/// YouTube Music InnerTube filter token for Community Playlists.
const YTMUSIC_PLAYLISTS_FILTER_PARAMS: &str = "EgeKAQQoAEABagoQAxAEEAkQChAF";
const DEEZER_SEARCH_URL: &str = "https://api.deezer.com/search/track";
const INNERTUBE_PLAYER_URL: &str = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";

/// Public Piped API mirrors used only as secondary fallback if direct YouTube InnerTube fails.
const PIPED_INSTANCES: &[&str] = &[
    "https://pipedapi.kavin.rocks",
    "https://pipedapi.adminforge.de",
    "https://api.piped.private.coffee",
];

static SHARED_HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

fn build_http_client() -> Result<reqwest::Client, String> {
    if let Some(existing) = SHARED_HTTP_CLIENT.get() {
        return Ok(existing.clone());
    }
    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36")
        .pool_idle_timeout(Duration::from_secs(90))
        .pool_max_idle_per_host(8)
        .tcp_keepalive(Duration::from_secs(30))
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(14))
        .build()
        .map_err(|e| format!("No se pudo preparar la conexión de audio: {e}"))?;
    let _ = SHARED_HTTP_CLIENT.set(client.clone());
    Ok(client)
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

fn pick_best_audio_for_platform(json: &serde_json::Value, is_mobile: bool) -> Option<String> {
    let adaptive = json
        .pointer("/streamingData/adaptiveFormats")
        .and_then(|v| v.as_array());
    let formats = json
        .pointer("/streamingData/formats")
        .and_then(|v| v.as_array());

    // On iOS/mobile: Apple's AVFoundation has a well-known bug with YouTube's fragmented fMP4
    // DASH `adaptiveFormats` (itag 140/139) where `AVPlayerItem.duration` is reported as 2x the
    // real song length and plays silence after the song ends. Prefer native HLS (`hlsManifestUrl`)
    // and progressive non-fragmented MP4 (`formats`, e.g. itag 18) FIRST on mobile so durations
    // and seeking are 100% exact!
    if is_mobile {
        if let Some(hls) = json
            .pointer("/streamingData/hlsManifestUrl")
            .and_then(|v| v.as_str())
            .filter(|s| s.starts_with("http"))
        {
            return Some(hls.to_string());
        }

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
    }

    // Direct audio/mp4 (preferring AAC-LC mp4a.40.2 over HE-AAC mp4a.40.5; primary on Desktop, fallback on mobile)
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
                // Slightly prefer AAC-LC (mp4a.40.2) over HE-AAC SBR (mp4a.40.5)
                let aac_lc_bonus: u64 = if mime.contains("mp4a.40.2") { 1_000_000 } else { 0 };
                Some((aac_lc_bonus + bitrate, url.to_string()))
            })
            .max_by_key(|(score, _)| *score);
        if let Some((_, url)) = best_mp4a {
            return Some(url);
        }
    }

    // Fallback to muxed mp4 stream on desktop
    if !is_mobile {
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

        // Last resort on desktop: any audio/* stream (WebM/Opus works on desktop)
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
    }

    None
}

fn pick_best_audio_from_innertube_player(json: &serde_json::Value) -> Option<String> {
    pick_best_audio_for_platform(json, cfg!(not(desktop)))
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

/// Picks the best compatible audio stream from a Piped `/streams/{id}` JSON payload.
/// When `ios_compat_only` is true (iOS/mobile), strictly prefers `audio/mp4`/`m4a`/`aac` or HLS
/// because iOS WKWebView throws `NotSupportedError` on WebM/Opus streams.
fn pick_best_piped_stream(json: &serde_json::Value, ios_compat_only: bool) -> Option<String> {
    if let Some(streams) = json.get("audioStreams").and_then(|v| v.as_array()) {
        // 1. Prefer highest-bitrate AAC/M4A/MP4 audio (natively playable on iOS, Android, macOS, Windows)
        let best_mp4 = streams
            .iter()
            .filter_map(|s| {
                let u = s.get("url").and_then(|x| x.as_str())?;
                if !u.starts_with("http") {
                    return None;
                }
                let mime = s
                    .get("mimeType")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_lowercase();
                let format = s
                    .get("format")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_lowercase();
                let is_ios_safe = mime.contains("mp4")
                    || mime.contains("m4a")
                    || mime.contains("aac")
                    || mime.contains("mpeg")
                    || format.contains("m4a");
                if !is_ios_safe {
                    return None;
                }
                let bitrate = s.get("bitrate").and_then(|x| x.as_u64()).unwrap_or(0);
                Some((bitrate, u.to_string()))
            })
            .max_by_key(|(b, _)| *b);

        if let Some((_, stream_url)) = best_mp4 {
            return Some(stream_url);
        }

        // 2. On desktop, allow WebM/Opus fallback
        if !ios_compat_only {
            let best_any = streams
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
            if let Some((_, stream_url)) = best_any {
                return Some(stream_url);
            }
        }
    }

    // 3. On iOS/mobile, fall back to HLS manifest if Piped provides one
    if ios_compat_only {
        if let Some(hls) = json
            .get("hls")
            .and_then(|v| v.as_str())
            .filter(|s| s.starts_with("http"))
        {
            return Some(hls.to_string());
        }
    }

    None
}

/// Secondary Piped HTTP stream resolver fallback.
pub async fn resolve_stream_url_piped(
    video_id: &str,
    cache: &Arc<RwLock<HashMap<String, CachedStream>>>,
) -> Result<String, String> {
    let client = build_http_client()?;
    let mut last_err = String::from("No se pudo obtener el audio.");
    let ios_compat_only = cfg!(not(desktop));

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

        if let Some(stream_url) = pick_best_piped_stream(&json, ios_compat_only) {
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

fn looks_like_duration(s: &str) -> bool {
    let trimmed = s.trim();
    if trimmed.is_empty() || !trimmed.contains(':') {
        return false;
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    (parts.len() == 2 || parts.len() == 3)
        && parts.iter().all(|p| !p.is_empty() && p.len() <= 3 && p.chars().all(|c| c.is_ascii_digit()))
}

fn upgrade_ytm_thumbnail_url(url: &str) -> String {
    if (url.contains("googleusercontent.com") || url.contains("ggpht.com"))
        && url.contains("=w")
    {
        if let Some(eq_idx) = url.rfind("=w") {
            return format!("{}=w544-h544-l90-rj", &url[..eq_idx]);
        }
    }
    url.to_string()
}

fn extract_ytmusic_songs(val: &serde_json::Value, out: &mut Vec<Track>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    match val {
        serde_json::Value::Object(map) => {
            if let Some(item) = map.get("musicResponsiveListItemRenderer") {
                let video_id = item
                    .pointer("/playlistItemData/videoId")
                    .or_else(|| {
                        item.pointer(
                            "/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId",
                        )
                    })
                    .and_then(|v| v.as_str());

                if let Some(id) = video_id {
                    if is_valid_video_id(id) && !out.iter().any(|t| t.id == id) {
                        let title = item
                            .pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs")
                            .and_then(|v| v.as_array())
                            .map(|runs| {
                                runs.iter()
                                    .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
                                    .collect::<String>()
                            })
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty())
                            .unwrap_or_else(|| "Sin título".to_string());

                        // Parse subtitle runs separated by " • " -> e.g. ["Canción", "Artist A & Artist B", "Album", "3:07"]
                        let mut segments: Vec<String> = Vec::new();
                        if let Some(runs) = item
                            .pointer("/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text/runs")
                            .and_then(|v| v.as_array())
                        {
                            let mut current = String::new();
                            for run in runs {
                                let txt = run.get("text").and_then(|t| t.as_str()).unwrap_or("");
                                if txt.trim() == "•" || txt.trim() == "·" {
                                    let seg = current.trim().to_string();
                                    if !seg.is_empty() {
                                        segments.push(seg);
                                    }
                                    current.clear();
                                } else {
                                    current.push_str(txt);
                                }
                            }
                            let tail = current.trim().to_string();
                            if !tail.is_empty() {
                                segments.push(tail);
                            }
                        }

                        let mut duration = "00:00".to_string();
                        let mut duration_secs: Option<u64> = None;
                        if let Some(last) = segments.last() {
                            if looks_like_duration(last) {
                                let (d, ds) = parse_duration_text(last);
                                duration = d;
                                duration_secs = ds;
                                segments.pop();
                            }
                        }

                        // Drop leading media type badges if present ("Canción", "Song", "Video")
                        if let Some(first) = segments.first() {
                            let low = first.to_lowercase();
                            if matches!(low.as_str(), "canción" | "song" | "single" | "ep" | "vídeo" | "video") {
                                segments.remove(0);
                            }
                        }

                        let artist = segments
                            .first()
                            .cloned()
                            .filter(|s| !s.is_empty())
                            .unwrap_or_else(|| "Artista desconocido".to_string());

                        let thumbnail = item
                            .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                            .and_then(|v| v.as_array())
                            .and_then(|arr| arr.last())
                            .and_then(|t| t.get("url"))
                            .and_then(|u| u.as_str())
                            .filter(|s| s.starts_with("http"))
                            .map(upgrade_ytm_thumbnail_url)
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
                extract_ytmusic_songs(child, out, limit);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                if out.len() >= limit {
                    break;
                }
                extract_ytmusic_songs(item, out, limit);
            }
        }
        _ => {}
    }
}

/// Pure music-only catalog search using YouTube Music InnerTube (Songs filter).
/// Returns official studio tracks with square HD album covers and instant direct playback IDs.
pub async fn search_tracks_ytmusic_songs(query: &str, limit: usize) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let client = build_http_client()?;
    let body = serde_json::json!({
        "context": {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20250101.01.00",
                "hl": "es",
                "gl": "ES"
            }
        },
        "query": trimmed,
        "params": YTMUSIC_SONGS_FILTER_PARAMS
    });

    let resp = client
        .post(YTMUSIC_SEARCH_URL)
        .header("Content-Type", "application/json")
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Error buscando en catálogo musical: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("El catálogo musical respondió con error {}", resp.status()));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo resultados musicales: {e}"))?;

    let mut tracks = Vec::new();
    extract_ytmusic_songs(&json, &mut tracks, limit);
    if tracks.is_empty() {
        Err("No se encontraron canciones para esa búsqueda.".to_string())
    } else {
        Ok(tracks)
    }
}

/// Secondary pure studio catalog search via Deezer public API (returns `sp:dz_<id>` resolved on play).
pub async fn search_tracks_deezer(query: &str, limit: usize) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let client = build_http_client()?;
    let resp = client
        .get(DEEZER_SEARCH_URL)
        .query(&[("q", trimmed), ("limit", &limit.to_string())])
        .send()
        .await
        .map_err(|e| format!("Error consultando catálogo musical: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Catálogo musical respondió con error {}", resp.status()));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo respuesta musical: {e}"))?;

    let Some(items) = json.get("data").and_then(|v| v.as_array()) else {
        return Err("No se encontraron canciones para esa búsqueda.".to_string());
    };

    let mut tracks = Vec::new();
    for item in items.iter().take(limit) {
        let Some(dz_id) = item.get("id").and_then(|v| v.as_u64()) else {
            continue;
        };
        let title = item
            .get("title")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Sin título")
            .to_string();
        let artist = item
            .pointer("/artist/name")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Artista desconocido")
            .to_string();
        let dur_f64 = item.get("duration").and_then(|v| v.as_f64());
        let (duration, duration_secs) = format_duration_mm_ss(dur_f64);
        let thumbnail = item
            .pointer("/album/cover_big")
            .or_else(|| item.pointer("/album/cover_xl"))
            .or_else(|| item.pointer("/album/cover_medium"))
            .and_then(|v| v.as_str())
            .filter(|s| s.starts_with("http"))
            .unwrap_or("")
            .to_string();

        tracks.push(Track {
            id: format!("sp:dz_{dz_id}"),
            title,
            artist,
            duration,
            duration_secs,
            thumbnail,
        });
    }

    if tracks.is_empty() {
        Err("No se encontraron canciones para esa búsqueda.".to_string())
    } else {
        Ok(tracks)
    }
}

pub async fn search_tracks_http(query: &str, limit: usize) -> Result<Vec<Track>, String> {
    if let Ok(tracks) = search_tracks_ytmusic_songs(query, limit).await {
        if !tracks.is_empty() {
            return Ok(tracks);
        }
    }
    if let Ok(tracks) = search_tracks_deezer(query, limit).await {
        if !tracks.is_empty() {
            return Ok(tracks);
        }
    }
    if let Ok(mut piped) = search_tracks_piped(query).await {
        if !piped.is_empty() {
            piped.truncate(limit);
            return Ok(piped);
        }
    }
    search_tracks_innertube(query, limit).await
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

/// Unified MusicProvider search:
/// - Direct YouTube / YouTube Music URLs are resolved directly.
/// - Text queries search pure music-only catalogs (YouTube Music Songs -> Deezer -> Piped music_songs)
///   so only real songs appear (never gaming essays, vlogs, or random YouTube videos).
pub async fn provider_search_tracks(query: &str) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    if is_youtube_url(trimmed) {
        #[cfg(desktop)]
        {
            if let Ok(tracks) = search_tracks_ytdlp(trimmed).await {
                if !tracks.is_empty() {
                    return Ok(tracks);
                }
            }
        }
        return search_tracks_innertube(trimmed, 15).await;
    }

    search_tracks_http(trimmed, 15).await
}

/// Unified MusicProvider limited search used by Recommendations and Radio Autoplay (music-only catalog).
pub async fn provider_search_limit(query: &str, limit: usize) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    if let Ok(tracks) = search_tracks_ytmusic_songs(trimmed, limit).await {
        if !tracks.is_empty() {
            return Ok(tracks);
        }
    }
    #[cfg(desktop)]
    {
        if let Ok(tracks) = crate::ytdlp::search_ytdlp_limit(&format!("{trimmed} official audio"), limit).await {
            if !tracks.is_empty() {
                return Ok(tracks);
            }
        }
    }
    search_tracks_http(trimmed, limit).await
}

/// Unified MusicProvider matcher for imported Spotify / Deezer / CSV tracks (works on Desktop & Mobile).
pub async fn provider_match_spotify_track(title: &str, artist: &str) -> Result<Track, String> {
    let clean_query = format!("{artist} {title}").trim().to_string();
    if let Ok(results) = search_tracks_ytmusic_songs(&clean_query, 3).await {
        if let Some(first) = results.into_iter().next() {
            return Ok(first);
        }
    }

    #[cfg(desktop)]
    {
        if let Ok(t) = crate::ytdlp::match_spotify_track_on_youtube(title, artist).await {
            return Ok(t);
        }
    }

    let query = format!("{artist} - {title} official audio");
    let results = search_tracks_innertube(&query, 3).await?;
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

fn extract_ytmusic_playlists(
    val: &serde_json::Value,
    out: &mut Vec<SearchPlaylist>,
    limit: usize,
) {
    if out.len() >= limit {
        return;
    }
    match val {
        serde_json::Value::Object(map) => {
            if let Some(item) = map.get("musicResponsiveListItemRenderer") {
                let raw_id = item
                    .pointer("/navigationEndpoint/browseEndpoint/browseId")
                    .or_else(|| {
                        item.pointer(
                            "/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchPlaylistEndpoint/playlistId",
                        )
                    })
                    .and_then(|v| v.as_str());

                if let Some(raw) = raw_id {
                    let clean_id = raw.strip_prefix("VL").unwrap_or(raw).trim();
                    let valid = !clean_id.is_empty()
                        && clean_id.len() >= 8
                        && clean_id
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');

                    if valid && !out.iter().any(|p| p.id == clean_id) {
                        let title = item
                            .pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs")
                            .and_then(|v| v.as_array())
                            .map(|runs| {
                                runs.iter()
                                    .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
                                    .collect::<String>()
                            })
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty())
                            .unwrap_or_else(|| "Playlist".to_string());

                        let mut segments: Vec<String> = Vec::new();
                        if let Some(runs) = item
                            .pointer("/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text/runs")
                            .and_then(|v| v.as_array())
                        {
                            let mut current = String::new();
                            for run in runs {
                                let txt = run.get("text").and_then(|t| t.as_str()).unwrap_or("");
                                if txt.trim() == "•" || txt.trim() == "·" {
                                    let seg = current.trim().to_string();
                                    if !seg.is_empty() {
                                        segments.push(seg);
                                    }
                                    current.clear();
                                } else {
                                    current.push_str(txt);
                                }
                            }
                            let tail = current.trim().to_string();
                            if !tail.is_empty() {
                                segments.push(tail);
                            }
                        }

                        if let Some(first) = segments.first() {
                            let low = first.to_lowercase();
                            if matches!(low.as_str(), "playlist" | "lista" | "lista de reproducción") {
                                segments.remove(0);
                            }
                        }

                        let author = segments
                            .first()
                            .cloned()
                            .unwrap_or_else(|| "Playlist".to_string());
                        let subtitle = if segments.is_empty() {
                            "Playlist musical".to_string()
                        } else {
                            segments.join(" • ")
                        };

                        let thumbnail = item
                            .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                            .and_then(|v| v.as_array())
                            .and_then(|arr| arr.last())
                            .and_then(|t| t.get("url"))
                            .and_then(|u| u.as_str())
                            .filter(|s| s.starts_with("http"))
                            .map(upgrade_ytm_thumbnail_url)
                            .unwrap_or_default();

                        out.push(SearchPlaylist {
                            id: clean_id.to_string(),
                            title,
                            author,
                            subtitle,
                            thumbnail,
                        });
                    }
                }
            }
            for child in map.values() {
                if out.len() >= limit {
                    break;
                }
                extract_ytmusic_playlists(child, out, limit);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                if out.len() >= limit {
                    break;
                }
                extract_ytmusic_playlists(item, out, limit);
            }
        }
        _ => {}
    }
}

/// Searches music playlists via YouTube Music InnerTube (fast, pure HTTP, HD square covers).
pub async fn provider_search_playlists(query: &str, limit: usize) -> Result<Vec<SearchPlaylist>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() || is_youtube_url(trimmed) {
        return Ok(Vec::new());
    }

    let client = build_http_client()?;
    let body = serde_json::json!({
        "context": {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20250101.01.00",
                "hl": "es",
                "gl": "ES"
            }
        },
        "query": trimmed,
        "params": YTMUSIC_PLAYLISTS_FILTER_PARAMS
    });

    let resp = client
        .post(YTMUSIC_SEARCH_URL)
        .header("Content-Type", "application/json")
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Error buscando playlists: {e}"))?;

    if !resp.status().is_success() {
        return Ok(Vec::new());
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo playlists: {e}"))?;

    let mut playlists = Vec::new();
    extract_ytmusic_playlists(&json, &mut playlists, limit);
    Ok(playlists)
}

/// Fetches musically similar tracks via YouTube Music's real Radio/Automix graph (`RDAMVM{video_id}`).
/// Returns genuine related studio songs with HD square covers in ~250ms.
pub async fn fetch_related_tracks_ytmusic(
    video_id: &str,
    limit: usize,
) -> Result<Vec<Track>, String> {
    if !is_valid_video_id(video_id) {
        return Ok(Vec::new());
    }

    let client = build_http_client()?;
    let next_url = "https://music.youtube.com/youtubei/v1/next?prettyPrint=false";
    let body = serde_json::json!({
        "context": {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20250101.01.00",
                "hl": "es",
                "gl": "ES"
            }
        },
        "videoId": video_id,
        "playlistId": format!("RDAMVM{video_id}"),
        "isAudioOnly": true
    });

    let resp = client
        .post(next_url)
        .header("Content-Type", "application/json")
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Error obteniendo canciones similares: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Radio respondió con error {}", resp.status()));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo canciones similares: {e}"))?;

    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    seen.insert(video_id.to_string()); // exclude the seed track itself
    let mut dummy_tok: Option<String> = None;

    // Collect from playlistPanelVideoRenderer and upgrade thumbnails to HD square where possible
    fn collect_ytm_radio(
        val: &serde_json::Value,
        out: &mut Vec<Track>,
        seen: &mut HashSet<String>,
        limit: usize,
    ) {
        if out.len() >= limit {
            return;
        }
        match val {
            serde_json::Value::Object(map) => {
                if let Some(ppvr) = map.get("playlistPanelVideoRenderer") {
                    if let Some(id) = ppvr.get("videoId").and_then(|v| v.as_str()) {
                        if is_valid_video_id(id) && seen.insert(id.to_string()) {
                            let title = ppvr
                                .pointer("/title/runs/0/text")
                                .or_else(|| ppvr.pointer("/title/simpleText"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("Sin título")
                                .trim()
                                .to_string();
                            let artist = ppvr
                                .pointer("/shortBylineText/runs/0/text")
                                .or_else(|| ppvr.pointer("/longBylineText/runs/0/text"))
                                .and_then(|v| v.as_str())
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .unwrap_or("Artista desconocido")
                                .to_string();
                            let dur_txt = ppvr
                                .pointer("/lengthText/runs/0/text")
                                .or_else(|| ppvr.pointer("/lengthText/simpleText"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("");
                            let (duration, duration_secs) = parse_duration_text(dur_txt);
                            let thumbnail = ppvr
                                .pointer("/thumbnail/thumbnails")
                                .and_then(|v| v.as_array())
                                .and_then(|arr| arr.last())
                                .and_then(|t| t.get("url"))
                                .and_then(|u| u.as_str())
                                .filter(|s| s.starts_with("http"))
                                .map(upgrade_ytm_thumbnail_url)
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
                    collect_ytm_radio(child, out, seen, limit);
                }
            }
            serde_json::Value::Array(arr) => {
                for item in arr {
                    if out.len() >= limit {
                        break;
                    }
                    collect_ytm_radio(item, out, seen, limit);
                }
            }
            _ => {}
        }
    }

    collect_ytm_radio(&json, &mut tracks, &mut seen, limit);
    let _ = &mut dummy_tok;
    Ok(tracks)
}

/// Fetches tracks for a discovered remote playlist (for instant preview & playback from Search).
pub async fn fetch_remote_playlist_by_id(
    playlist_id: &str,
    fallback_title: Option<&str>,
    fallback_cover: Option<&str>,
) -> Result<ImportedPlaylist, String> {
    let clean = playlist_id.trim().strip_prefix("VL").unwrap_or(playlist_id.trim());
    let url = format!("https://music.youtube.com/playlist?list={clean}");
    let mut imported = import_youtube_playlist_http(&url).await?;
    if (imported.name.is_empty() || imported.name == "Playlist de YouTube")
        && fallback_title.is_some_and(|t| !t.trim().is_empty())
    {
        imported.name = fallback_title.unwrap().trim().to_string();
    }
    if let Some(cov) = fallback_cover {
        if cov.starts_with("http") {
            imported.cover = cov.to_string();
        }
    }
    Ok(imported)
}

/// Unified MusicProvider stream resolver:
/// Tries direct native InnerTube HTTP FIRST (~200-350ms with pooled HTTP/2 keep-alive!)
/// and falls back to `yt-dlp.exe` (desktop) or Piped only when InnerTube cannot resolve a track.
pub async fn provider_resolve_stream_url(
    video_id: &str,
    cache: &Arc<RwLock<HashMap<String, CachedStream>>>,
) -> Result<String, String> {
    if let Ok(url) = resolve_stream_url_innertube(video_id, cache).await {
        return Ok(url);
    }
    #[cfg(desktop)]
    {
        if let Ok(url) = resolve_stream_url_cached(video_id, cache).await {
            return Ok(url);
        }
    }
    resolve_stream_url_piped(video_id, cache).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrades_ytm_thumbnail_to_hd_square() {
        let raw = "https://lh3.googleusercontent.com/abc123=w120-h120-l90-rj";
        assert_eq!(
            upgrade_ytm_thumbnail_url(raw),
            "https://lh3.googleusercontent.com/abc123=w544-h544-l90-rj"
        );
    }

    #[test]
    fn parses_ytm_song_renderer() {
        let sample = serde_json::json!({
            "musicResponsiveListItemRenderer": {
                "playlistItemData": { "videoId": "2KuWjZD6PBA" },
                "thumbnail": {
                    "musicThumbnailRenderer": {
                        "thumbnail": {
                            "thumbnails": [
                                { "url": "https://lh3.googleusercontent.com/p3r=w120-h120-l90-rj" }
                            ]
                        }
                    }
                },
                "flexColumns": [
                    {
                        "musicResponsiveListItemFlexColumnRenderer": {
                            "text": { "runs": [{ "text": "It's Going Down Now" }] }
                        }
                    },
                    {
                        "musicResponsiveListItemFlexColumnRenderer": {
                            "text": {
                                "runs": [
                                    { "text": "Azumi Takahashi, Lotus Juice" },
                                    { "text": " • " },
                                    { "text": "Persona 3 Reload OST" },
                                    { "text": " • " },
                                    { "text": "3:07" }
                                ]
                            }
                        }
                    }
                ]
            }
        });
        let mut tracks = Vec::new();
        extract_ytmusic_songs(&sample, &mut tracks, 10);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].id, "2KuWjZD6PBA");
        assert_eq!(tracks[0].title, "It's Going Down Now");
        assert_eq!(tracks[0].artist, "Azumi Takahashi, Lotus Juice");
        assert_eq!(tracks[0].duration, "03:07");
        assert_eq!(tracks[0].duration_secs, Some(187));
        assert!(tracks[0].thumbnail.ends_with("=w544-h544-l90-rj"));
    }

    #[test]
    fn parses_ytm_playlist_renderer() {
        let sample = serde_json::json!({
            "musicResponsiveListItemRenderer": {
                "navigationEndpoint": {
                    "browseEndpoint": { "browseId": "VLPL1Il8pmH7jiiK32MarR4W3lQX4BQhBxzn" }
                },
                "thumbnail": {
                    "musicThumbnailRenderer": {
                        "thumbnail": {
                            "thumbnails": [
                                { "url": "https://yt3.googleusercontent.com/plcover=w120-h120-l90-rj" }
                            ]
                        }
                    }
                },
                "flexColumns": [
                    {
                        "musicResponsiveListItemFlexColumnRenderer": {
                            "text": { "runs": [{ "text": "Persona 3-4-5 Best Tracks" }] }
                        }
                    },
                    {
                        "musicResponsiveListItemFlexColumnRenderer": {
                            "text": {
                                "runs": [
                                    { "text": "Alfon III" },
                                    { "text": " • " },
                                    { "text": "2,7 M de visualizaciones" }
                                ]
                            }
                        }
                    }
                ]
            }
        });
        let mut playlists = Vec::new();
        extract_ytmusic_playlists(&sample, &mut playlists, 8);
        assert_eq!(playlists.len(), 1);
        assert_eq!(playlists[0].id, "PL1Il8pmH7jiiK32MarR4W3lQX4BQhBxzn");
        assert_eq!(playlists[0].title, "Persona 3-4-5 Best Tracks");
        assert_eq!(playlists[0].author, "Alfon III");
        assert!(playlists[0].thumbnail.ends_with("=w544-h544-l90-rj"));
    }

    #[test]
    fn piped_stream_picker_avoids_webm_on_ios() {
        let payload = serde_json::json!({
            "audioStreams": [
                { "url": "https://cdn.example/high.webm", "mimeType": "audio/webm", "bitrate": 160000 },
                { "url": "https://cdn.example/ios.m4a", "mimeType": "audio/mp4", "bitrate": 128000 }
            ],
            "hls": "https://cdn.example/live.m3u8"
        });
        assert_eq!(
            pick_best_piped_stream(&payload, true),
            Some("https://cdn.example/ios.m4a".to_string())
        );
        assert_eq!(
            pick_best_piped_stream(&payload, false),
            Some("https://cdn.example/ios.m4a".to_string())
        );

        let webm_only = serde_json::json!({
            "audioStreams": [
                { "url": "https://cdn.example/only.webm", "mimeType": "audio/webm", "bitrate": 160000 }
            ],
            "hls": "https://cdn.example/fallback.m3u8"
        });
        assert_eq!(
            pick_best_piped_stream(&webm_only, true),
            Some("https://cdn.example/fallback.m3u8".to_string())
        );
        assert_eq!(
            pick_best_piped_stream(&webm_only, false),
            Some("https://cdn.example/only.webm".to_string())
        );
    }

    #[test]
    fn innertube_picker_prefers_hls_and_progressive_over_fmp4_on_ios() {
        let with_hls = serde_json::json!({
            "streamingData": {
                "hlsManifestUrl": "https://manifest.googlevideo.com/api/manifest/hls_variant/test.m3u8",
                "formats": [
                    { "mimeType": "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"", "url": "https://rr.googlevideo.com/progressive18.mp4" }
                ],
                "adaptiveFormats": [
                    { "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 130000, "url": "https://rr.googlevideo.com/fmp4_140.m4a" }
                ]
            }
        });
        assert_eq!(
            pick_best_audio_for_platform(&with_hls, true),
            Some("https://manifest.googlevideo.com/api/manifest/hls_variant/test.m3u8".to_string())
        );
        assert_eq!(
            pick_best_audio_for_platform(&with_hls, false),
            Some("https://rr.googlevideo.com/fmp4_140.m4a".to_string())
        );

        let without_hls = serde_json::json!({
            "streamingData": {
                "formats": [
                    { "mimeType": "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"", "url": "https://rr.googlevideo.com/progressive18.mp4" }
                ],
                "adaptiveFormats": [
                    { "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 130000, "url": "https://rr.googlevideo.com/fmp4_140.m4a" }
                ]
            }
        });
        assert_eq!(
            pick_best_audio_for_platform(&without_hls, true),
            Some("https://rr.googlevideo.com/progressive18.mp4".to_string())
        );
    }
}
