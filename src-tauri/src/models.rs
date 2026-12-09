use serde::{Deserialize, Serialize};

pub const LIKED_PLAYLIST_ID: &str = "liked_songs";
pub const LIKED_PLAYLIST_NAME: &str = "Tus Me Gusta";

/// Represents a single streamable audio track returned by search or stored in playlists/history.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration: String,
    #[serde(default)]
    pub duration_secs: Option<u64>,
    pub thumbnail: String,
}

/// A local user playlist stored in library.json.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Playlist {
    pub id: String,
    pub name: String,
    pub created_at: u64,
    #[serde(default)]
    pub tracks: Vec<Track>,
    #[serde(default)]
    pub is_system: bool,
}

/// A single dynamic recommendation shelf shown on the Home feed.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecommendationSection {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub tracks: Vec<Track>,
}

/// Cached recommendations persisted inside `library.json` (valid for 6 hours).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecommendationsCache {
    pub cached_at_secs: u64,
    pub profile_signature: String,
    pub sections: Vec<RecommendationSection>,
}

/// Root structure persisted to `library.json` next to the executable.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct LibraryData {
    #[serde(default)]
    pub playlists: Vec<Playlist>,
    #[serde(default)]
    pub history: Vec<Track>,
    #[serde(default)]
    pub recommendations_cache: Option<RecommendationsCache>,
}

/// Local user profile and musical tastes stored in `config.json`.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct UserProfile {
    pub configured: bool,
    pub name: String,
    pub avatar: String,
    pub favorite_genres: Vec<String>,
    pub favorite_artists: Vec<String>,
}

/// Visual, profile, and playback configuration persisted to `config.json` next to the executable.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfig {
    pub theme_preset: String,
    pub accent_color: String,
    pub bg_image: String,
    pub bg_opacity: f32,
    pub bg_blur: u32,
    pub volume: f32,
    pub muted: bool,
    pub autoplay_radio: bool,
    pub discord_rpc_enabled: bool,
    pub discord_client_id: String,
    pub profile: UserProfile,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            theme_preset: "spotify".to_string(),
            accent_color: "#1DB954".to_string(),
            bg_image: String::new(),
            bg_opacity: 0.35,
            bg_blur: 14,
            volume: 0.8,
            muted: false,
            autoplay_radio: true,
            discord_rpc_enabled: true,
            discord_client_id: String::new(),
            profile: UserProfile::default(),
        }
    }
}

/// Diagnostic paths exposed to the UI so portability is transparent.
#[derive(Debug, Clone, Serialize)]
pub struct AppPathsInfo {
    pub exe_dir: String,
    pub ytdlp_path: String,
    pub config_path: String,
    pub library_path: String,
}
