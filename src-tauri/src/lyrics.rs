use std::time::Duration;

use crate::models::LyricsResult;

fn build_lyrics_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("VelvetBeat/1.0.2 (https://github.com/An1Enrique/SpotiRust)")
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("No se pudo preparar la búsqueda de letras: {e}"))
}

/// Cleans common YouTube video tags like `(Official Video)`, `[Lyrics]`, `(Audio)`, etc.
pub fn clean_track_title(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    let lower_patterns = [
        "(official video)",
        "(official music video)",
        "(official audio)",
        "(official lyric video)",
        "(lyric video)",
        "(lyrics)",
        "(audio)",
        "(video oficial)",
        "(audio oficial)",
        "(letra)",
        "(hd)",
        "(hq)",
        "[official video]",
        "[official audio]",
        "[lyrics]",
        "[lyric video]",
        "[video oficial]",
        "[audio oficial]",
        "| official video",
        "| official audio",
    ];

    for pat in lower_patterns {
        loop {
            let lower = s.to_lowercase();
            if let Some(pos) = lower.find(pat) {
                let end = pos + pat.len();
                if end <= s.len() && s.is_char_boundary(pos) && s.is_char_boundary(end) {
                    s.replace_range(pos..end, "");
                } else {
                    break;
                }
            } else {
                break;
            }
        }
    }

    // If title has "Artist - Song", take the song part when helpful
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn clean_artist_name(raw: &str) -> String {
    let trimmed = raw.trim();
    let without_topic = trimmed
        .strip_suffix(" - Topic")
        .or_else(|| trimmed.strip_suffix(" - topic"))
        .unwrap_or(trimmed);
    let without_vevo = without_topic
        .strip_suffix("VEVO")
        .unwrap_or(without_topic)
        .trim();
    // Take primary artist if comma-separated
    without_vevo
        .split(',')
        .next()
        .unwrap_or(without_vevo)
        .trim()
        .to_string()
}

fn parse_lrclib_entry(v: &serde_json::Value) -> Option<LyricsResult> {
    let synced = v
        .get("syncedLyrics")
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let plain = v
        .get("plainLyrics")
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);

    if synced.is_none() && plain.is_none() {
        return None;
    }

    Some(LyricsResult {
        found: true,
        synced_lyrics: synced,
        plain_lyrics: plain,
        track_name: v.get("trackName").and_then(|x| x.as_str()).map(String::from),
        artist_name: v.get("artistName").and_then(|x| x.as_str()).map(String::from),
    })
}

/// Fetches synchronized (or plain) lyrics for a song from LRCLIB.
pub async fn fetch_lyrics(
    title: &str,
    artist: &str,
    duration_secs: Option<u64>,
) -> Result<LyricsResult, String> {
    let client = build_lyrics_client()?;
    let mut cleaned_title = clean_track_title(title);
    let mut cleaned_artist = clean_artist_name(artist);

    // If YouTube title is formatted "Artist - Song" and artist is a channel name, split it
    if let Some((left, right)) = cleaned_title.split_once(" - ") {
        if !left.trim().is_empty() && !right.trim().is_empty() {
            if cleaned_artist.is_empty() || cleaned_artist == "Artista desconocido" {
                cleaned_artist = left.trim().to_string();
            }
            cleaned_title = right.trim().to_string();
        }
    }

    // 1. Exact lookup via /api/get
    let mut params: Vec<(&str, String)> = vec![
        ("track_name", cleaned_title.clone()),
        ("artist_name", cleaned_artist.clone()),
    ];
    if let Some(d) = duration_secs {
        if d > 0 {
            params.push(("duration", d.to_string()));
        }
    }

    if let Ok(resp) = client
        .get("https://lrclib.net/api/get")
        .query(&params)
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(val) = resp.json::<serde_json::Value>().await {
                if let Some(found) = parse_lrclib_entry(&val) {
                    return Ok(found);
                }
            }
        }
    }

    // 2. Fallback search via /api/search
    let q = if cleaned_artist.is_empty() || cleaned_artist == "Artista desconocido" {
        cleaned_title.clone()
    } else {
        format!("{cleaned_artist} {cleaned_title}")
    };

    if let Ok(resp) = client
        .get("https://lrclib.net/api/search")
        .query(&[("q", q)])
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(arr) = resp.json::<Vec<serde_json::Value>>().await {
                // Prefer an entry with syncedLyrics
                for item in &arr {
                    if item
                        .get("syncedLyrics")
                        .and_then(|x| x.as_str())
                        .map(|s| !s.trim().is_empty())
                        .unwrap_or(false)
                    {
                        if let Some(found) = parse_lrclib_entry(item) {
                            return Ok(found);
                        }
                    }
                }
                for item in &arr {
                    if let Some(found) = parse_lrclib_entry(item) {
                        return Ok(found);
                    }
                }
            }
        }
    }

    Ok(LyricsResult {
        found: false,
        synced_lyrics: None,
        plain_lyrics: None,
        track_name: None,
        artist_name: None,
    })
}

/// Checks if the lyrics service is reachable (used by the Repair assistant).
pub async fn check_lyrics_connectivity() -> Result<String, String> {
    let client = build_lyrics_client()?;
    let resp = client
        .get("https://lrclib.net/api/search")
        .query(&[("q", "Daft Punk Instant Crush")])
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con el servicio de letras: {e}"))?;

    if resp.status().is_success() {
        Ok("Servicio de letras sincronizadas disponible.".to_string())
    } else {
        Err(format!("El servicio de letras respondió con error ({})", resp.status()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_youtube_titles_for_lyrics() {
        assert_eq!(
            clean_track_title("Instant Crush (Official Video) [HD]"),
            "Instant Crush [HD]"
        );
        assert_eq!(
            clean_track_title("Blinding Lights (Official Audio)"),
            "Blinding Lights"
        );
    }
}
