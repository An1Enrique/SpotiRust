use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::{Mutex, RwLock};

use crate::models::{
    LibraryData, RecommendationSection, RecommendationsCache, Track, UserProfile,
};
use crate::music_provider::provider_search_limit as search_ytdlp_limit;
use crate::storage::{load_or_init_library, save_library_file};

pub const RECOMMENDATIONS_TTL_SECS: u64 = 6 * 3600;
const MIN_SINGLE_TRACK_SECS: u64 = 60;
const MAX_SINGLE_TRACK_SECS: u64 = 600; // 10 min max so compilations/mixes are excluded

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn pseudo_random_index(len: usize, salt: usize) -> usize {
    if len <= 1 {
        return 0;
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos() as usize)
        .unwrap_or(0);
    let secs = now_unix_secs() as usize;
    (nanos.wrapping_add(secs).wrapping_add(salt.wrapping_mul(31))) % len
}

pub fn build_profile_signature(profile: &UserProfile) -> String {
    let mut genres: Vec<String> = profile
        .favorite_genres
        .iter()
        .map(|g| g.trim().to_lowercase())
        .filter(|g| !g.is_empty())
        .collect();
    genres.sort();
    genres.dedup();

    let mut artists: Vec<String> = profile
        .favorite_artists
        .iter()
        .map(|a| a.trim().to_lowercase())
        .filter(|a| !a.is_empty())
        .collect();
    artists.sort();
    artists.dedup();

    format!(
        "v2|{}|{}|{}",
        profile.name.trim().to_lowercase(),
        genres.join(","),
        artists.join(",")
    )
}

fn pick_seed_artist(profile: &UserProfile, library: &LibraryData) -> String {
    let mut candidates: Vec<String> = profile
        .favorite_artists
        .iter()
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty())
        .collect();

    if candidates.is_empty() {
        let mut counts: HashMap<String, usize> = HashMap::new();
        for t in library.history.iter().take(30) {
            let artist = t.artist.trim();
            if !artist.is_empty() && artist != "Artista desconocido" {
                *counts.entry(artist.to_string()).or_insert(0) += 1;
            }
        }
        let mut ranked: Vec<(String, usize)> = counts.into_iter().collect();
        ranked.sort_by(|a, b| b.1.cmp(&a.1));
        candidates = ranked.into_iter().take(5).map(|(a, _)| a).collect();
    }

    if candidates.is_empty() {
        return "Daft Punk".to_string();
    }
    let idx = pseudo_random_index(candidates.len(), 7);
    candidates[idx].clone()
}

fn pick_seed_genre(profile: &UserProfile) -> String {
    let candidates: Vec<String> = profile
        .favorite_genres
        .iter()
        .map(|g| g.trim().to_string())
        .filter(|g| !g.is_empty())
        .collect();

    if candidates.is_empty() {
        return "Electrónica".to_string();
    }
    let idx = pseudo_random_index(candidates.len(), 13);
    candidates[idx].clone()
}

fn is_cache_valid(cache: &RecommendationsCache, signature: &str, now: u64) -> bool {
    cache.profile_signature == signature
        && !cache.sections.is_empty()
        && now.saturating_sub(cache.cached_at_secs) < RECOMMENDATIONS_TTL_SECS
}

fn looks_like_compilation_or_mix(title: &str) -> bool {
    let lower = title.to_lowercase();
    const BLOCKED_PHRASES: &[&str] = &[
        "full album",
        "1 hour",
        "2 hour",
        "3 hour",
        "hours of",
        "compilation",
        "nonstop",
        "non-stop",
        "megamix",
        "playlist",
        "lofi mix",
        "lo-fi mix",
        "study mix",
        "chill mix",
        "beats to ",
        "mix |",
        " mix)",
        " mix]",
    ];
    BLOCKED_PHRASES.iter().any(|p| lower.contains(p))
}

fn is_single_song_candidate(track: &Track) -> bool {
    if let Some(secs) = track.duration_secs {
        if !(MIN_SINGLE_TRACK_SECS..=MAX_SINGLE_TRACK_SECS).contains(&secs) {
            return false;
        }
    } else {
        // Skip livestreams / unknown-duration broadcasts
        return false;
    }
    !looks_like_compilation_or_mix(&track.title)
}

fn filter_and_dedupe_tracks(
    tracks: Vec<Track>,
    seen: &mut HashSet<String>,
    max_count: usize,
) -> Vec<Track> {
    let mut out = Vec::new();
    let mut fallback = Vec::new();

    for t in tracks {
        if is_single_song_candidate(&t) {
            if seen.insert(t.id.clone()) {
                out.push(t);
                if out.len() >= max_count {
                    return out;
                }
            }
        } else if let Some(secs) = t.duration_secs {
            if (45..=720).contains(&secs) {
                fallback.push(t);
            }
        }
    }

    // Only use relaxed fallback if fewer than 4 strict single tracks were found
    if out.len() < 4 {
        for t in fallback {
            if seen.insert(t.id.clone()) {
                out.push(t);
                if out.len() >= max_count {
                    break;
                }
            }
        }
    }

    out
}

/// Returns personalized Home recommendations using a 6-hour RAM + disk (`library.json`) cache.
pub async fn get_or_refresh_recommendations(
    profile: &UserProfile,
    force_refresh: bool,
    ram_cache: &Arc<RwLock<Option<RecommendationsCache>>>,
    io_lock: &Mutex<()>,
) -> Result<RecommendationsCache, String> {
    let signature = build_profile_signature(profile);
    let now = now_unix_secs();

    if !force_refresh {
        // 1. Check RAM cache first
        {
            let guard = ram_cache.read().await;
            if let Some(cached) = guard.as_ref() {
                if is_cache_valid(cached, &signature, now) {
                    return Ok(cached.clone());
                }
            }
        }

        // 2. Check disk cache inside library.json
        if let Ok(lib) = load_or_init_library(io_lock).await {
            if let Some(disk_cache) = lib.recommendations_cache {
                if is_cache_valid(&disk_cache, &signature, now) {
                    let mut w = ram_cache.write().await;
                    *w = Some(disk_cache.clone());
                    return Ok(disk_cache);
                }
            }
        }
    }

    let library = load_or_init_library(io_lock).await.unwrap_or_default();
    let display_name = if profile.name.trim().is_empty() {
        "ti".to_string()
    } else {
        profile.name.trim().to_string()
    };

    let seed_artist = pick_seed_artist(profile, &library);
    let seed_genre = pick_seed_genre(profile);

    // Build personalized mix query combining favorite artists + genres
    let mut mix_terms: Vec<String> = Vec::new();
    for a in profile.favorite_artists.iter().take(2) {
        if !a.trim().is_empty() {
            mix_terms.push(a.trim().to_string());
        }
    }
    for g in profile.favorite_genres.iter().take(2) {
        if !g.trim().is_empty() {
            mix_terms.push(g.trim().to_string());
        }
    }
    let mix_query = if mix_terms.is_empty() {
        format!("{seed_artist} {seed_genre} official audio")
    } else {
        format!("{} official audio", mix_terms.join(" "))
    };

    let artist_query = format!("{seed_artist} official audio");
    let genre_query = format!("{seed_genre} song official audio");

    // Fetch all 3 shelves concurrently via yt-dlp (CREATE_NO_WINDOW), fetching 20 so duration filtering leaves 8 crisp songs
    let (mix_res, artist_res, genre_res) = tokio::join!(
        search_ytdlp_limit(&mix_query, 20),
        search_ytdlp_limit(&artist_query, 20),
        search_ytdlp_limit(&genre_query, 20)
    );

    let mut seen_ids = HashSet::new();
    let mut sections = Vec::new();

    if let Ok(tracks) = mix_res {
        let clean = filter_and_dedupe_tracks(tracks, &mut seen_ids, 8);
        if !clean.is_empty() {
            sections.push(RecommendationSection {
                id: "made_for_you".to_string(),
                title: format!("Hecho para {display_name}"),
                subtitle: "Mezcla automática según tus artistas y géneros favoritos".to_string(),
                tracks: clean,
            });
        }
    }

    if let Ok(tracks) = artist_res {
        let clean = filter_and_dedupe_tracks(tracks, &mut seen_ids, 8);
        if !clean.is_empty() {
            sections.push(RecommendationSection {
                id: "because_artist".to_string(),
                title: format!("Porque escuchas a {seed_artist}"),
                subtitle: "Temas relacionados con tus artistas favoritos".to_string(),
                tracks: clean,
            });
        }
    }

    if let Ok(tracks) = genre_res {
        let clean = filter_and_dedupe_tracks(tracks, &mut seen_ids, 8);
        if !clean.is_empty() {
            sections.push(RecommendationSection {
                id: "explore_genre".to_string(),
                title: format!("Explora tu vibra ({seed_genre})"),
                subtitle: "Selección de canciones individuales para tu estado de ánimo".to_string(),
                tracks: clean,
            });
        }
    }

    if sections.is_empty() {
        return Err("No se pudieron cargar recomendaciones en este momento".to_string());
    }

    let new_cache = RecommendationsCache {
        cached_at_secs: now_unix_secs(),
        profile_signature: signature,
        sections,
    };

    // Update RAM cache
    {
        let mut w = ram_cache.write().await;
        *w = Some(new_cache.clone());
    }

    // Persist cache inside library.json for instant startup within 6h
    if let Ok(mut latest_lib) = load_or_init_library(io_lock).await {
        latest_lib.recommendations_cache = Some(new_cache.clone());
        let _ = save_library_file(&latest_lib, io_lock).await;
    }

    Ok(new_cache)
}

/// Fetches similar tracks for Autoplay Radio mode when the playback queue reaches the end.
pub async fn fetch_radio_tracks(
    seed_title: &str,
    seed_artist: &str,
    profile: &UserProfile,
    exclude_ids: &[String],
) -> Result<Vec<Track>, String> {
    let excluded: HashSet<&str> = exclude_ids.iter().map(|s| s.as_str()).collect();

    let query = if !seed_artist.trim().is_empty() && seed_artist.trim() != "Artista desconocido" {
        if !seed_title.trim().is_empty() {
            format!("{} {} official audio", seed_artist.trim(), seed_title.trim())
        } else {
            format!("{} official audio", seed_artist.trim())
        }
    } else if !profile.favorite_artists.is_empty() {
        let idx = pseudo_random_index(profile.favorite_artists.len(), 19);
        format!("{} official audio", profile.favorite_artists[idx])
    } else if !profile.favorite_genres.is_empty() {
        let idx = pseudo_random_index(profile.favorite_genres.len(), 23);
        format!("{} song official audio", profile.favorite_genres[idx])
    } else {
        "top hits official audio".to_string()
    };

    let raw = search_ytdlp_limit(&query, 18).await?;
    let mut seen: HashSet<String> = excluded.into_iter().map(|s| s.to_string()).collect();
    let fresh = filter_and_dedupe_tracks(raw, &mut seen, 6);

    Ok(fresh)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profile_signature_is_order_independent() {
        let p1 = UserProfile {
            configured: true,
            name: "Anri".to_string(),
            avatar: "".to_string(),
            favorite_genres: vec!["Rock".to_string(), "Synthwave".to_string()],
            favorite_artists: vec!["Daft Punk".to_string(), "Justice".to_string()],
        };
        let p2 = UserProfile {
            configured: true,
            name: " anri ".to_string(),
            avatar: "http://img".to_string(),
            favorite_genres: vec!["synthwave".to_string(), "rock".to_string()],
            favorite_artists: vec!["justice".to_string(), "daft punk".to_string()],
        };
        assert_eq!(build_profile_signature(&p1), build_profile_signature(&p2));
    }

    #[test]
    fn cache_ttl_expires_after_6_hours() {
        let cache = RecommendationsCache {
            cached_at_secs: 1000,
            profile_signature: "sig".to_string(),
            sections: vec![RecommendationSection {
                id: "s1".to_string(),
                title: "Test".to_string(),
                subtitle: "Sub".to_string(),
                tracks: vec![],
            }],
        };
        assert!(is_cache_valid(&cache, "sig", 1000 + 3600));
        assert!(!is_cache_valid(&cache, "sig", 1000 + RECOMMENDATIONS_TTL_SECS));
        assert!(!is_cache_valid(&cache, "other", 1000 + 60));
    }

    #[test]
    fn filters_out_long_mixes_and_compilations() {
        let long_mix = Track {
            id: "mix1".to_string(),
            title: "Lo-Fi Rock Playlist | Chill Mix".to_string(),
            artist: "VisualLore".to_string(),
            duration: "62:28".to_string(),
            duration_secs: Some(3748),
            thumbnail: "https://example.com/1.jpg".to_string(),
        };
        let short_clip = Track {
            id: "short1".to_string(),
            title: "Intro".to_string(),
            artist: "Artist".to_string(),
            duration: "00:20".to_string(),
            duration_secs: Some(20),
            thumbnail: "https://example.com/2.jpg".to_string(),
        };
        let single = Track {
            id: "song1".to_string(),
            title: "Instant Crush (Official Audio)".to_string(),
            artist: "Daft Punk".to_string(),
            duration: "05:37".to_string(),
            duration_secs: Some(337),
            thumbnail: "https://example.com/3.jpg".to_string(),
        };
        assert!(!is_single_song_candidate(&long_mix));
        assert!(!is_single_song_candidate(&short_clip));
        assert!(is_single_song_candidate(&single));
    }

    #[tokio::test]
    async fn live_recommendations_and_radio_tracks() {
        let profile = UserProfile {
            configured: true,
            name: "Anri".to_string(),
            avatar: String::new(),
            favorite_genres: vec!["Synthwave".to_string()],
            favorite_artists: vec!["Daft Punk".to_string()],
        };
        let ram_cache = Arc::new(RwLock::new(None));
        let io_lock = Mutex::new(());

        let first = get_or_refresh_recommendations(&profile, true, &ram_cache, &io_lock)
            .await
            .expect("Debe generar recomendaciones con yt-dlp");
        assert_eq!(first.sections.len(), 3);
        assert!(first.sections[0].title.contains("Hecho para Anri"));
        assert!(first.sections[1].title.contains("Porque escuchas a Daft Punk"));
        assert!(first.sections[2].title.contains("Explora tu vibra (Synthwave)"));

        // Second call must hit RAM cache instantaneously
        let t0 = std::time::Instant::now();
        let second = get_or_refresh_recommendations(&profile, false, &ram_cache, &io_lock)
            .await
            .expect("Cache de recomendaciones debe responder");
        assert_eq!(second.sections.len(), 3);
        assert!(t0.elapsed().as_millis() < 30, "Cache tardó {:?}", t0.elapsed());

        let exclude = vec![first.sections[0].tracks[0].id.clone()];
        let radio = fetch_radio_tracks("Instant Crush", "Daft Punk", &profile, &exclude)
            .await
            .expect("Radio debe devolver temas similares");
        assert!(!radio.is_empty());
        assert!(radio.iter().all(|t| t.id != exclude[0]));
    }
}
