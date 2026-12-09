use serde::{Deserialize, Serialize};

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
}

/// Root structure persisted to `library.json` next to the executable.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct LibraryData {
    #[serde(default)]
    pub playlists: Vec<Playlist>,
    #[serde(default)]
    pub history: Vec<Track>,
}

/// Visual and playback configuration persisted to `config.json` next to the executable.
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
