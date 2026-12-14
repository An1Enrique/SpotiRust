use std::path::Path;
use std::time::Duration;
use tokio::fs;

use crate::models::{ImportedPlaylist, Track};
use crate::ytdlp::format_duration_mm_ss;

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("No se pudo preparar la conexión con Spotify: {e}"))
}

/// Resolves `spotify.link` / `spoti.fi` short links via reqwest redirect following.
async fn resolve_short_link(client: &reqwest::Client, url: &str) -> Result<String, String> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("No se pudo abrir el enlace corto de Spotify: {e}"))?;
    Ok(resp.url().to_string())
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
pub fn parse_embed_html(html: &str) -> Result<ImportedPlaylist, String> {
    let marker_idx = html
        .find("id=\"__NEXT_DATA__\"")
        .ok_or_else(|| "Spotify no devolvió los datos de la lista. Asegúrate de que sea pública.".to_string())?;

    let after_marker = &html[marker_idx..];
    let gt_idx = after_marker
        .find('>')
        .ok_or_else(|| "La página de Spotify tiene un formato inesperado.".to_string())?;
    let json_start = &after_marker[gt_idx + 1..];
    let end_idx = json_start
        .find("</script>")
        .ok_or_else(|| "No se pudieron leer los datos de la lista de Spotify.".to_string())?;

    let json_str = json_start[..end_idx].trim();
    let root: serde_json::Value = serde_json::from_str(json_str)
        .map_err(|e| format!("Error leyendo la información de Spotify: {e}"))?;

    let entity = root
        .pointer("/props/pageProps/state/data/entity")
        .ok_or_else(|| "No se encontró la playlist en la respuesta de Spotify.".to_string())?;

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
        .ok_or_else(|| "La playlist no contiene canciones visibles.".to_string())?;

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
        return Err("La playlist de Spotify está vacía o no es pública.".to_string());
    }

    Ok(ImportedPlaylist {
        name,
        cover,
        tracks,
        source: "spotify".to_string(),
        warning: None,
    })
}

/// Attempts to fetch all tracks (>100) of a public Spotify playlist using an anonymous web token.
async fn try_fetch_full_spotify_playlist(
    client: &reqwest::Client,
    playlist_id: &str,
    fallback_cover: &str,
) -> Option<Vec<Track>> {
    let token_resp = client
        .get("https://open.spotify.com/get_access_token?reason=transport&productType=web_player")
        .send()
        .await
        .ok()?;
    if !token_resp.status().is_success() {
        return None;
    }
    let token_json: serde_json::Value = token_resp.json().await.ok()?;
    let token = token_json.get("accessToken").and_then(|v| v.as_str())?;
    if token.is_empty() {
        return None;
    }

    let mut all_tracks = Vec::new();
    let mut offset = 0usize;
    let limit = 100usize;
    let max_pages = 50usize; // Up to 5,000 tracks

    for _ in 0..max_pages {
        let api_url = format!(
            "https://api.spotify.com/v1/playlists/{playlist_id}/tracks?limit={limit}&offset={offset}"
        );
        let resp = client
            .get(&api_url)
            .bearer_auth(token)
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            break;
        }
        let body: serde_json::Value = resp.json().await.ok()?;
        let items = body.get("items").and_then(|v| v.as_array())?;
        if items.is_empty() {
            break;
        }

        for (i, entry) in items.iter().enumerate() {
            let Some(t) = entry.get("track") else {
                continue;
            };
            if t.is_null() {
                continue;
            }
            let title = t
                .get("name")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Sin título")
                .to_string();

            let artist = t
                .get("artists")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                        .collect::<Vec<_>>()
                        .join(", ")
                })
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Artista desconocido".to_string());

            let dur_ms = t.get("duration_ms").and_then(|v| v.as_f64());
            let (duration, duration_secs) = format_duration_mm_ss(dur_ms.map(|ms| ms / 1000.0));

            let sp_id = t
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let id = if sp_id.is_empty() {
                format!("sp:idx_{}", offset + i)
            } else {
                format!("sp:{sp_id}")
            };

            let thumb = t
                .pointer("/album/images/0/url")
                .and_then(|v| v.as_str())
                .unwrap_or(fallback_cover)
                .to_string();

            all_tracks.push(Track {
                id,
                title,
                artist,
                duration,
                duration_secs,
                thumbnail: thumb,
            });
        }

        let has_next = body.get("next").and_then(|v| v.as_str()).is_some();
        if !has_next || items.len() < limit {
            break;
        }
        offset += limit;
    }

    if all_tracks.is_empty() {
        None
    } else {
        Some(all_tracks)
    }
}

/// Fetches a public Spotify playlist or album URL and returns its metadata and tracks.
pub async fn import_spotify_url(raw_url: &str) -> Result<ImportedPlaylist, String> {
    let client = build_http_client()?;
    let mut url = raw_url.trim().to_string();
    if url.contains("spotify.link") || url.contains("spoti.fi") {
        url = resolve_short_link(&client, &url).await?;
    }

    let (kind, id) = parse_spotify_resource(&url).ok_or_else(|| {
        "El enlace de Spotify no es válido. Pega una dirección como https://open.spotify.com/playlist/..."
            .to_string()
    })?;

    let embed_url = format!("https://open.spotify.com/embed/{kind}/{id}");
    let resp = client
        .get(&embed_url)
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con Spotify: {e}"))?;

    if !resp.status().is_success() {
        return Err("Spotify no permitió leer esa playlist. Comprueba que sea pública.".to_string());
    }

    let html = resp
        .text()
        .await
        .map_err(|e| format!("Error leyendo la respuesta de Spotify: {e}"))?;

    let mut imported = parse_embed_html(&html)?;

    // Spotify Embed caps playlists at 100 tracks; try paginated web API when 100 tracks are returned
    if kind == "playlist" && imported.tracks.len() >= 100 {
        if let Some(full_tracks) =
            try_fetch_full_spotify_playlist(&client, &id, &imported.cover).await
        {
            if full_tracks.len() > imported.tracks.len() {
                imported.tracks = full_tracks;
                imported.warning = None;
                return Ok(imported);
            }
        }
        imported.warning = Some(
            "Spotify limita los enlaces directos a 100 canciones. Si tu lista tiene más, impórtala desde un archivo CSV/M3U o desde un enlace de YouTube sin límite."
                .to_string(),
        );
    }

    Ok(imported)
}

/// Checks if Spotify Embed endpoint is reachable (used by the Repair assistant).
pub async fn check_spotify_connectivity() -> Result<String, String> {
    let client = build_http_client()?;
    let resp = client
        .get("https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M")
        .send()
        .await
        .map_err(|e| format!("Sin conexión con Spotify: {e}"))?;

    if resp.status().is_success() {
        Ok("Conexión con Spotify funcionando correctamente.".to_string())
    } else {
        Err(format!("Spotify respondió con estado {}", resp.status()))
    }
}

/// Parses a single RFC-4180 CSV line supporting quoted commas and escaped quotes.
fn parse_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();

    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    current.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                current.push(c);
            }
        } else if c == '"' {
            in_quotes = true;
        } else if c == ',' || c == ';' {
            fields.push(current.trim().to_string());
            current.clear();
        } else {
            current.push(c);
        }
    }
    fields.push(current.trim().to_string());
    fields
}

/// Imports a local playlist file (CSV from Exportify/Spotify, M3U/M3U8, or plain TXT) with NO track limit.
pub async fn import_playlist_file(path_str: &str) -> Result<ImportedPlaylist, String> {
    let path = Path::new(path_str);
    let content = fs::read_to_string(path)
        .await
        .map_err(|e| format!("No se pudo leer el archivo seleccionado: {e}"))?;

    let default_name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.replace('_', " ").trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Lista importada".to_string());

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    let tracks = if ext == "csv" {
        parse_csv_tracks(&content)
    } else if ext == "m3u" || ext == "m3u8" {
        parse_m3u_tracks(&content)
    } else {
        parse_plain_text_tracks(&content)
    };

    if tracks.is_empty() {
        return Err(
            "No se encontraron canciones válidas en el archivo. Usa un archivo CSV (de Exportify/Spotify), M3U o TXT con líneas tipo 'Artista - Canción'."
                .to_string(),
        );
    }

    Ok(ImportedPlaylist {
        name: default_name,
        cover: String::new(),
        tracks,
        source: "file".to_string(),
        warning: None,
    })
}

fn parse_csv_tracks(content: &str) -> Vec<Track> {
    let mut lines = content.lines().filter(|l| !l.trim().is_empty());
    let Some(header_line) = lines.next() else {
        return Vec::new();
    };
    let clean_header = header_line.trim_start_matches('\u{feff}');
    let headers: Vec<String> = parse_csv_line(clean_header)
        .into_iter()
        .map(|h| h.to_lowercase())
        .collect();

    let title_idx = headers
        .iter()
        .position(|h| h.contains("track name") || h == "title" || h == "name" || h.contains("canción") || h.contains("titulo"))
        .unwrap_or(0);
    let artist_idx = headers
        .iter()
        .position(|h| h.contains("artist") || h.contains("artista"))
        .unwrap_or(if headers.len() > 1 { 1 } else { 0 });
    let dur_idx = headers
        .iter()
        .position(|h| h.contains("duration") || h.contains("duración"));

    let mut tracks = Vec::new();
    for (idx, line) in lines.enumerate() {
        let cols = parse_csv_line(line);
        let title = cols
            .get(title_idx)
            .map(|s| s.trim())
            .filter(|s| !s.is_empty());
        let Some(title) = title else {
            continue;
        };
        let artist = cols
            .get(artist_idx)
            .map(|s| s.trim())
            .filter(|s| !s.is_empty() && artist_idx != title_idx)
            .unwrap_or("Artista desconocido");

        let (duration, duration_secs) = dur_idx
            .and_then(|i| cols.get(i))
            .and_then(|raw| raw.parse::<f64>().ok())
            .map(|n| {
                // Exportify stores duration in milliseconds (e.g. 214000)
                let secs = if n > 10_000.0 { n / 1000.0 } else { n };
                format_duration_mm_ss(Some(secs))
            })
            .unwrap_or_else(|| ("00:00".to_string(), None));

        tracks.push(Track {
            id: format!("sp:csv_{idx}_{}", title.len()),
            title: title.to_string(),
            artist: artist.to_string(),
            duration,
            duration_secs,
            thumbnail: String::new(),
        });
    }

    tracks
}

fn parse_m3u_tracks(content: &str) -> Vec<Track> {
    let mut tracks = Vec::new();
    for (idx, raw_line) in content.lines().enumerate() {
        let line = raw_line.trim();
        if let Some(rest) = line.strip_prefix("#EXTINF:") {
            let mut parts = rest.splitn(2, ',');
            let secs_opt = parts.next().and_then(|s| s.trim().parse::<f64>().ok());
            let label = parts.next().unwrap_or("").trim();
            if label.is_empty() {
                continue;
            }
            let (artist, title) = split_artist_title(label);
            let (duration, duration_secs) = format_duration_mm_ss(secs_opt.filter(|&s| s > 0.0));
            tracks.push(Track {
                id: format!("sp:m3u_{idx}"),
                title,
                artist,
                duration,
                duration_secs,
                thumbnail: String::new(),
            });
        }
    }
    tracks
}

fn parse_plain_text_tracks(content: &str) -> Vec<Track> {
    let mut tracks = Vec::new();
    for (idx, raw_line) in content.lines().enumerate() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (artist, title) = split_artist_title(line);
        tracks.push(Track {
            id: format!("sp:txt_{idx}"),
            title,
            artist,
            duration: "00:00".to_string(),
            duration_secs: None,
            thumbnail: String::new(),
        });
    }
    tracks
}

fn split_artist_title(label: &str) -> (String, String) {
    if let Some((a, t)) = label.split_once(" - ") {
        let artist = a.trim();
        let title = t.trim();
        if !artist.is_empty() && !title.is_empty() {
            return (artist.to_string(), title.to_string());
        }
    }
    ("Artista desconocido".to_string(), label.trim().to_string())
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

    #[test]
    fn parses_exportify_csv_without_limit() {
        let csv = "Track URI,Track Name,Artist Name(s),Duration (ms)\nspotify:track:1,\"Instant Crush\",\"Daft Punk, Julian Casablancas\",337000\nspotify:track:2,Around the World,Daft Punk,429000\n";
        let tracks = parse_csv_tracks(csv);
        assert_eq!(tracks.len(), 2);
        assert_eq!(tracks[0].title, "Instant Crush");
        assert_eq!(tracks[0].artist, "Daft Punk, Julian Casablancas");
        assert_eq!(tracks[0].duration, "05:37");
    }
}
