use serde::Serialize;
use std::path::Path;

use crate::models::Track;
use crate::ytdlp::{format_duration_mm_ss, hidden_command};

#[derive(Debug, Clone, Serialize)]
pub struct ImportedSpotifyPlaylist {
    pub name: String,
    pub cover: String,
    pub tracks: Vec<Track>,
}

/// Resolves `spotify.link` short links via `curl.exe` without showing a console window.
async fn resolve_short_link(url: &str) -> Result<String, String> {
    let output = hidden_command(Path::new("curl.exe"))
        .args([
            "-sL",
            "-o",
            "NUL",
            "-w",
            "%{url_effective}",
            "-A",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
            url,
        ])
        .output()
        .await
        .map_err(|e| format!("No se pudo resolver el enlace corto de Spotify: {e}"))?;

    let effective = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if effective.is_empty() {
        Err("No se pudo expandir el enlace corto de Spotify".to_string())
    } else {
        Ok(effective)
    }
}

/// Extracts `(kind, id)` where `kind` is `"playlist"` or `"album"`.
pub fn parse_spotify_resource(input: &str) -> Option<(String, String)> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Handle URI format: spotify:playlist:<id> or spotify:album:<id>
    if let Some(rest) = trimmed.strip_prefix("spotify:") {
        let mut parts = rest.split(':');
        let kind = parts.next()?;
        let id = parts.next()?;
        if (kind == "playlist" || kind == "album") && is_spotify_id(id) {
            return Some((kind.to_string(), id.to_string()));
        }
    }

    // Handle URLs: https://open.spotify.com/[intl-xx/][embed/]playlist/<id>?...
    let no_query = trimmed.split(['?', '#']).next().unwrap_or(trimmed);
    let segments: Vec<&str> = no_query.split('/').filter(|s| !s.is_empty()).collect();
    for window in segments.windows(2) {
        let kind = window[0];
        let id = window[1];
        if (kind == "playlist" || kind == "album") && is_spotify_id(id) {
            return Some((kind.to_string(), id.to_string()));
        }
    }

    None
}

fn is_spotify_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric())
}

/// Extracts and parses `__NEXT_DATA__` JSON from Spotify embed HTML.
pub fn parse_embed_html(html: &str) -> Result<ImportedSpotifyPlaylist, String> {
    let marker_idx = html
        .find("id=\"__NEXT_DATA__\"")
        .ok_or_else(|| "Spotify no devolvió datos embebidos (¿la playlist es privada?)".to_string())?;

    let after_marker = &html[marker_idx..];
    let gt_idx = after_marker
        .find('>')
        .ok_or_else(|| "HTML de Spotify malformado".to_string())?;
    let json_start = &after_marker[gt_idx + 1..];
    let end_idx = json_start
        .find("</script>")
        .ok_or_else(|| "No se encontró el cierre de __NEXT_DATA__".to_string())?;

    let json_str = json_start[..end_idx].trim();
    let root: serde_json::Value = serde_json::from_str(json_str)
        .map_err(|e| format!("Error leyendo metadatos de Spotify: {e}"))?;

    let entity = root
        .pointer("/props/pageProps/state/data/entity")
        .ok_or_else(|| "No se encontró la playlist en la respuesta de Spotify".to_string())?;

    let name = entity
        .get("name")
        .or_else(|| entity.get("title"))
        .and_then(|v| v.as_str())
        .map(|s| s.replace('\u{00a0}', " ").trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Playlist de Spotify".to_string());

    let cover = entity
        .pointer("/coverArt/sources")
        .and_then(|s| s.as_array())
        .and_then(|arr| {
            arr.iter()
                .filter_map(|item| item.get("url").and_then(|u| u.as_str()))
                .find(|u| !u.is_empty())
        })
        .unwrap_or("")
        .to_string();

    let track_list = entity
        .get("trackList")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "La playlist no contiene canciones visibles".to_string())?;

    let mut tracks = Vec::with_capacity(track_list.len());
    for (idx, item) in track_list.iter().enumerate() {
        let title = item
            .get("title")
            .and_then(|v| v.as_str())
            .map(|s| s.replace('\u{00a0}', " ").trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Pista {}", idx + 1));

        let artist = item
            .get("subtitle")
            .and_then(|v| v.as_str())
            .map(|s| s.replace('\u{00a0}', " ").trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Artista desconocido".to_string());

        let dur_ms = item.get("duration").and_then(|v| v.as_f64());
        let (duration, duration_secs) = format_duration_mm_ss(dur_ms.map(|ms| ms / 1000.0));

        let sp_uid = item
            .get("uri")
            .and_then(|v| v.as_str())
            .and_then(|u| u.rsplit(':').next())
            .or_else(|| item.get("uid").and_then(|v| v.as_str()))
            .unwrap_or("");

        let id = if sp_uid.is_empty() {
            format!("sp:idx_{idx}")
        } else {
            format!("sp:{sp_uid}")
        };

        tracks.push(Track {
            id,
            title,
            artist,
            duration,
            duration_secs,
            thumbnail: cover.clone(),
        });
    }

    if tracks.is_empty() {
        return Err("La playlist de Spotify está vacía o no es pública".to_string());
    }

    Ok(ImportedSpotifyPlaylist {
        name,
        cover,
        tracks,
    })
}

/// Fetches a public Spotify playlist or album URL and returns its metadata and tracks.
pub async fn import_spotify_url(raw_url: &str) -> Result<ImportedSpotifyPlaylist, String> {
    let mut url = raw_url.trim().to_string();
    if url.contains("spotify.link") || url.contains("spoti.fi") {
        url = resolve_short_link(&url).await?;
    }

    let (kind, id) = parse_spotify_resource(&url).ok_or_else(|| {
        "Enlace de Spotify no válido. Pega una URL como https://open.spotify.com/playlist/..."
            .to_string()
    })?;

    let embed_url = format!("https://open.spotify.com/embed/{kind}/{id}");
    let output = hidden_command(Path::new("curl.exe"))
        .args([
            "-sL",
            "-A",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
            &embed_url,
        ])
        .output()
        .await
        .map_err(|e| format!("No se pudo consultar Spotify: {e}"))?;

    if !output.status.success() || output.stdout.is_empty() {
        return Err("No se pudo conectar con Spotify para importar la playlist".to_string());
    }

    let html = String::from_utf8_lossy(&output.stdout);
    parse_embed_html(&html)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_various_spotify_urls() {
        assert_eq!(
            parse_spotify_resource("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=123"),
            Some(("playlist".to_string(), "37i9dQZF1DXcBWIGoYBM5M".to_string()))
        );
        assert_eq!(
            parse_spotify_resource("https://open.spotify.com/intl-es/album/4aawyAB9vmqN3uQ7FjRGTy"),
            Some(("album".to_string(), "4aawyAB9vmqN3uQ7FjRGTy".to_string()))
        );
        assert_eq!(
            parse_spotify_resource("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"),
            Some(("playlist".to_string(), "37i9dQZF1DXcBWIGoYBM5M".to_string()))
        );
        assert_eq!(parse_spotify_resource("https://example.com/nope"), None);
    }

    #[test]
    fn parses_embed_next_data_html() {
        let sample = r#"<html><head></head><body><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"state":{"data":{"entity":{"name":"Mi Lista","coverArt":{"sources":[{"url":"https://i.scdn.co/image/abc"}]},"trackList":[{"uri":"spotify:track:123xyz","title":"Instant Crush","subtitle":"Daft Punk,\u00a0Julian Casablancas","duration":340000}]}}}}}}</script></body></html>"#;
        let parsed = parse_embed_html(sample).unwrap();
        assert_eq!(parsed.name, "Mi Lista");
        assert_eq!(parsed.cover, "https://i.scdn.co/image/abc");
        assert_eq!(parsed.tracks.len(), 1);
        assert_eq!(parsed.tracks[0].id, "sp:123xyz");
        assert_eq!(parsed.tracks[0].artist, "Daft Punk, Julian Casablancas");
        assert_eq!(parsed.tracks[0].duration, "05:40");
    }

    #[tokio::test]
    async fn live_import_spotify_and_match_first_track() {
        let imported = import_spotify_url("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M")
            .await
            .expect("Debe importar playlist pública de Spotify");
        assert!(!imported.name.is_empty());
        assert!(!imported.tracks.is_empty());

        let first = &imported.tracks[0];
        let matched = crate::ytdlp::match_spotify_track_on_youtube(&first.title, &first.artist)
            .await
            .expect("Debe emparejar la primera canción en YouTube");
        assert!(!matched.id.is_empty());
        assert!(!matched.id.starts_with("sp:"));
    }
}
