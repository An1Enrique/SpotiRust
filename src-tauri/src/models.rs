use serde::{Deserialize, Serialize};
use std::collections::HashMap;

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

/// A discoverable remote playlist returned in Search results.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchPlaylist {
    pub id: String,
    pub title: String,
    pub author: String,
    pub subtitle: String,
    pub thumbnail: String,
}

/// Result returned when importing a playlist from Spotify, YouTube, or a local file (CSV/M3U).
#[derive(Debug, Clone, Serialize)]
pub struct ImportedPlaylist {
    pub name: String,
    pub cover: String,
    pub tracks: Vec<Track>,
    pub source: String,
    pub warning: Option<String>,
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

/// Saved playback session so VelvetBeat resumes right where you left off.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct PlaybackSession {
    pub queue: Vec<Track>,
    pub queue_index: i32,
    pub position_secs: f64,
    pub shuffle: bool,
    pub repeat_mode: String,
}

/// Accumulated listening statistics for a single track (used by Velvet Wrapped).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackPlayStat {
    pub count: u64,
    #[serde(default)]
    pub seconds: u64,
    pub track: Track,
}

/// Persistent listening stats stored in `library.json` to power Velvet Wrapped & smart recommendations.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct ListeningStats {
    pub total_plays: u64,
    pub total_seconds: u64,
    pub tracks: HashMap<String, TrackPlayStat>,
    pub artists: HashMap<String, u64>,
    pub hour_buckets: Vec<u64>,
}

/// Root structure persisted to `library.json` next to the executable.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct LibraryData {
    #[serde(default)]
    pub playlists: Vec<Playlist>,
    #[serde(default)]
    pub history: Vec<Track>,
    #[serde(default)]
    pub recent_searches: Vec<String>,
    #[serde(default)]
    pub recommendations_cache: Option<RecommendationsCache>,
    #[serde(default)]
    pub playback_session: Option<PlaybackSession>,
    #[serde(default)]
    pub listening_stats: ListeningStats,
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

/// Visual, profile, audio, and playback configuration persisted to `config.json` next to the executable.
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
    pub minimize_to_tray: bool,
    pub volume_normalization: bool,
    pub crossfade_secs: u8,
    pub eq_preset: String,
    pub eq_gains: [f32; 5],
    pub discord_rpc_enabled: bool,
    pub discord_client_id: String,
    pub profile: UserProfile,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            theme_preset: "persona5".to_string(),
            accent_color: "#E60012".to_string(),
            bg_image: String::new(),
            bg_opacity: 0.35,
            bg_blur: 14,
            volume: 0.8,
            muted: false,
            autoplay_radio: true,
            minimize_to_tray: true,
            volume_normalization: true,
            crossfade_secs: 0,
            eq_preset: "flat".to_string(),
            eq_gains: [0.0, 0.0, 0.0, 0.0, 0.0],
            discord_rpc_enabled: true,
            discord_client_id: String::new(),
            profile: UserProfile::default(),
        }
    }
}

/// Portable 1-click backup file structure.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FullBackupData {
    pub version: String,
    pub exported_at: u64,
    pub config: AppConfig,
    pub library: LibraryData,
}

/// Diagnostic paths exposed to the UI so portability is transparent.
#[derive(Debug, Clone, Serialize)]
pub struct AppPathsInfo {
    pub version: String,
    pub exe_dir: String,
    pub ytdlp_path: String,
    pub config_path: String,
    pub library_path: String,
}

/// Synchronized and plain lyrics result fetched from LRCLIB.
#[derive(Debug, Clone, Serialize)]
pub struct LyricsResult {
    pub found: bool,
    pub synced_lyrics: Option<String>,
    pub plain_lyrics: Option<String>,
    pub track_name: Option<String>,
    pub artist_name: Option<String>,
}

/// Information about available GitHub Release updates.
#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_notes: String,
    pub download_url: Option<String>,
    pub release_page_url: String,
}

/// Result of a single step inside the Repair & Diagnostics flow.
#[derive(Debug, Clone, Serialize)]
pub struct RepairStepResult {
    pub id: String,
    pub title: String,
    pub ok: bool,
    pub detail: String,
}

/// Full report returned by the Repair & Diagnostics assistant.
#[derive(Debug, Clone, Serialize)]
pub struct RepairReport {
    pub overall_ok: bool,
    pub summary: String,
    pub steps: Vec<RepairStepResult>,
}

/// Current signed-in cloud account status.
#[derive(Debug, Clone, Serialize)]
pub struct CloudAccountStatus {
    pub signed_in: bool,
    pub email: Option<String>,
    pub user_id: Option<String>,
}

/// Result of a sign-in or sign-up operation.
#[derive(Debug, Clone, Serialize)]
pub struct CloudAuthResult {
    pub signed_in: bool,
    pub needs_email_confirmation: bool,
    pub email: Option<String>,
    pub message: String,
}

/// Synced config & library payload downloaded from the cloud.
#[derive(Debug, Clone, Serialize)]
pub struct CloudSyncData {
    pub config: Option<AppConfig>,
    pub library: Option<LibraryData>,
    pub updated_at: Option<String>,
}
