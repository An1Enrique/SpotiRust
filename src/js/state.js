export const { invoke, convertFileSrc } = window.__TAURI__.core;

export const LIKED_PLAYLIST_ID = "liked_songs";

export const THEME_PRESETS = [
  {
    id: "spotify",
    name: "Spotify Clásico",
    swatch: "#1DB954",
    accent: "#1DB954",
    bgBase: "#000000",
    bgPanel: "#121212",
    bgCard: "#181818",
    bgElevated: "#242424",
  },
  {
    id: "rust",
    name: "Rust Cobrizo",
    swatch: "#E43B26",
    accent: "#E43B26",
    bgBase: "#090606",
    bgPanel: "#140f0f",
    bgCard: "#1d1616",
    bgElevated: "#2a1f1f",
  },
  {
    id: "amoled",
    name: "AMOLED Negro",
    swatch: "#000000",
    accent: "#FFFFFF",
    bgBase: "#000000",
    bgPanel: "#000000",
    bgCard: "#090909",
    bgElevated: "#141414",
  },
  {
    id: "cyberpunk",
    name: "Cyberpunk Morado",
    swatch: "#A855F7",
    accent: "#A855F7",
    bgBase: "#07040e",
    bgPanel: "#100a1c",
    bgCard: "#181029",
    bgElevated: "#24183d",
  },
  {
    id: "cyan",
    name: "Minimalista Cian",
    swatch: "#06B6D4",
    accent: "#06B6D4",
    bgBase: "#050a0d",
    bgPanel: "#0c1419",
    bgCard: "#121f26",
    bgElevated: "#1b2d38",
  },
];

export const PRESET_GENRES = [
  "Pop",
  "Rock",
  "Electrónica",
  "Hip-Hop",
  "Indie",
  "Reggaetón",
  "Lo-Fi",
  "Synthwave",
  "R&B",
  "Metal",
  "Jazz",
  "Clásica",
  "K-Pop",
  "Flamenco",
];

export const EQ_BANDS = [
  { freq: 60, label: "Graves" },
  { freq: 230, label: "Cuerpo" },
  { freq: 910, label: "Medios" },
  { freq: 3600, label: "Voz" },
  { freq: 14000, label: "Agudos" },
];

export const EQ_PRESETS = [
  { id: "flat", name: "Equilibrado", gains: [0, 0, 0, 0, 0] },
  { id: "bass", name: "Más graves", gains: [6, 4, 0, -1, 1] },
  { id: "vocal", name: "Voces claras", gains: [-2, 0, 3, 5, 2] },
  { id: "rock", name: "Rock / Energía", gains: [4, 2, -1, 3, 4] },
  { id: "electronic", name: "Electrónica", gains: [5, 2, 0, 2, 5] },
  { id: "soft", name: "Suave / Noche", gains: [-2, 1, 2, 0, -3] },
];

export const state = {
  config: {
    theme_preset: "spotify",
    accent_color: "#1DB954",
    bg_image: "",
    bg_opacity: 0.35,
    bg_blur: 14,
    volume: 0.8,
    muted: false,
    autoplay_radio: true,
    minimize_to_tray: true,
    volume_normalization: true,
    crossfade_secs: 0,
    eq_preset: "flat",
    eq_gains: [0, 0, 0, 0, 0],
    discord_rpc_enabled: true,
    discord_client_id: "",
    profile: {
      configured: false,
      name: "",
      avatar: "",
      favorite_genres: [],
      favorite_artists: [],
    },
  },
  library: {
    playlists: [],
    history: [],
    recent_searches: [],
    recommendations_cache: null,
    playback_session: null,
  },
  recommendations: [],
  isLoadingRecs: false,
  isFetchingRadio: false,
  immersiveOpen: false,
  immersiveShowLyrics: false,
  visualizerMode: "bars", // "bars" | "wave" | "orbital"
  vizRafId: null,
  vizBars: new Float32Array(64),
  vizPeaks: new Float32Array(64),
  profileDraft: null,
  isOnboardingModal: false,
  currentView: "home",
  activePlaylistId: null,
  playlistFilterQuery: "",
  playlistRenderLimit: 80,
  searchResults: [],
  searchQuery: "",
  isSearching: false,
  queue: [],
  queueIndex: -1,
  shuffle: false,
  shuffleBag: [],
  playHistoryStack: [],
  repeatMode: "off", // "off" | "all" | "one"
  isPlaying: false,
  isResolvingStream: false,
  isSeeking: false,
  preloadedForTrackKey: null,
  crossfadeTriggeredKey: null,
  playRequestToken: 0,
  retriedTrackId: null,
  consecutiveErrors: 0,
  pendingRestorePosition: 0,
  contextTrack: null,
  pendingTrackForPlaylist: null,
  playlistModalMode: "create", // "create" | "rename" | "create_and_add"
  confirmCallback: null,
  rightDrawerMode: "none", // "none" | "queue" | "lyrics"
  lyricsTrackId: null,
  lyricsLoading: false,
  lyricsSynced: [], // [{ time: number, text: string }]
  lyricsPlain: "",
  lyricsLastActiveIdx: -1,
  importTab: "spotify", // "spotify" | "youtube" | "file"
  updateInfo: null,
  isCheckingUpdate: false,
  isInstallingUpdate: false,
  isRunningRepair: false,
  cloud: {
    signedIn: false,
    email: "",
    isSyncing: false,
    lastSyncedLabel: "",
    modalTab: "signin",
  },
};

export const dom = {};

export function cacheDom() {
  const ids = [
    "custom-bg-layer",
    "audio-player",
    "nav-home",
    "nav-search",
    "nav-customize",
    "nav-update-dot",
    "btn-new-playlist",
    "btn-import-playlist",
    "sidebar-playlists",
    "view-title-badge",
    "topbar-search-wrap",
    "search-input",
    "search-clear-btn",
    "topbar-account-btn",
    "topbar-account-label",
    "topbar-update-btn",
    "topbar-customize-btn",
    "topbar-profile-btn",
    "topbar-profile-avatar",
    "topbar-profile-initial",
    "topbar-profile-name",
    "view-home",
    "home-greeting",
    "btn-refresh-recs",
    "refresh-recs-icon",
    "home-playlists-grid",
    "home-recommendations-container",
    "home-go-search",
    "home-history-grid",
    "view-search",
    "search-status-title",
    "search-count-badge",
    "search-recent-wrap",
    "search-recent-chips",
    "search-results-grid",
    "view-playlist",
    "playlist-hero",
    "playlist-cover-box",
    "playlist-title-heading",
    "playlist-meta-text",
    "playlist-play-btn",
    "playlist-shuffle-btn",
    "playlist-filter-input",
    "playlist-rename-btn",
    "playlist-delete-btn",
    "playlist-tracks-tbody",
    "playlist-load-more-wrap",
    "playlist-load-more-btn",
    "view-customize",
    "theme-presets-grid",
    "accent-hex-label",
    "accent-color-picker",
    "bg-clear-btn",
    "bg-image-input",
    "bg-pick-file-btn",
    "bg-opacity-label",
    "bg-opacity-slider",
    "bg-blur-label",
    "bg-blur-slider",
    "eq-presets-grid",
    "eq-sliders-grid",
    "eq-reset-btn",
    "tray-minimize-toggle",
    "discord-rpc-toggle",
    "discord-rpc-test-btn",
    "discord-rpc-status",
    "app-version-label",
    "update-status-text",
    "update-notes-box",
    "btn-check-update",
    "btn-install-update",
    "repair-nightly-toggle",
    "btn-run-repair",
    "repair-btn-text",
    "repair-spinner",
    "repair-report-box",
    "portable-paths-info",
    "queue-drawer",
    "queue-clear-btn",
    "queue-close-btn",
    "queue-now-playing",
    "queue-upcoming-list",
    "lyrics-drawer",
    "lyrics-close-btn",
    "lyrics-track-header",
    "lyrics-content",
    "player-cover",
    "player-cover-placeholder",
    "player-title",
    "player-artist",
    "player-like-btn",
    "player-like-icon",
    "player-add-playlist-btn",
    "btn-shuffle",
    "btn-prev",
    "btn-play-pause",
    "icon-play",
    "icon-pause",
    "icon-loading",
    "btn-next",
    "btn-repeat",
    "repeat-one-badge",
    "time-current",
    "seek-slider",
    "time-total",
    "btn-toggle-radio",
    "btn-toggle-lyrics",
    "btn-toggle-immersive",
    "btn-toggle-queue",
    "player-cover-wrap",
    "immersive-overlay",
    "immersive-bg-img",
    "immersive-canvas",
    "immersive-lyrics-toggle",
    "immersive-fullscreen-btn",
    "immersive-close-btn",
    "immersive-art-panel",
    "immersive-lyrics-panel",
    "immersive-lyrics-content",
    "immersive-cover-shell",
    "immersive-cover",
    "immersive-cover-placeholder",
    "immersive-title",
    "immersive-artist",
    "immersive-time-current",
    "immersive-seek-slider",
    "immersive-time-total",
    "immersive-like-btn",
    "immersive-like-icon",
    "immersive-prev-btn",
    "immersive-play-pause",
    "immersive-icon-play",
    "immersive-icon-pause",
    "immersive-next-btn",
    "btn-mute",
    "icon-vol-high",
    "icon-vol-mute",
    "volume-slider",
    "modal-profile",
    "modal-profile-title",
    "modal-profile-subtitle",
    "modal-profile-close",
    "profile-avatar-preview",
    "profile-avatar-initial",
    "profile-name-input",
    "profile-avatar-input",
    "profile-pick-avatar-btn",
    "profile-clear-avatar-btn",
    "profile-genres-count",
    "profile-genres-chips",
    "profile-custom-genre-input",
    "profile-add-genre-btn",
    "profile-artists-count",
    "profile-artists-chips",
    "profile-artist-input",
    "profile-add-artist-btn",
    "profile-cancel-btn",
    "profile-save-btn",
    "modal-playlist",
    "modal-playlist-title",
    "modal-playlist-input",
    "modal-playlist-cancel",
    "modal-playlist-confirm",
    "modal-import-playlist",
    "import-tab-spotify",
    "import-tab-youtube",
    "import-tab-file",
    "import-panel-spotify",
    "import-panel-youtube",
    "import-panel-file",
    "modal-spotify-url-input",
    "modal-youtube-url-input",
    "modal-import-file-btn",
    "modal-import-cancel",
    "modal-import-confirm",
    "modal-import-btn-text",
    "modal-import-spinner",
    "modal-add-to-playlist",
    "modal-add-close",
    "modal-add-track-preview",
    "modal-add-playlist-list",
    "modal-add-create-new",
    "modal-confirm",
    "modal-confirm-title",
    "modal-confirm-message",
    "modal-confirm-cancel",
    "modal-confirm-ok",
    "cloud-signed-out-box",
    "cloud-signed-in-box",
    "cloud-account-email",
    "cloud-last-sync-text",
    "btn-cloud-open-login",
    "btn-cloud-open-signup",
    "btn-cloud-sync-now",
    "btn-cloud-signout",
    "modal-account",
    "modal-account-close",
    "account-auth-form",
    "account-tab-signin",
    "account-tab-signup",
    "account-email-input",
    "account-password-input",
    "account-password-hint",
    "account-error-msg",
    "account-forgot-btn",
    "account-submit-btn",
    "account-submit-text",
    "account-submit-spinner",
    "account-signedin-panel",
    "account-modal-email",
    "account-modal-sync-btn",
    "account-modal-signout-btn",
    "norm-volume-toggle",
    "crossfade-select",
    "btn-backup-export",
    "btn-backup-import",
    "track-context-menu",
    "ctx-play",
    "ctx-play-next",
    "ctx-add-queue",
    "ctx-like",
    "ctx-add-playlist",
    "ctx-lyrics",
    "ctx-artist",
    "sidebar-shell",
    "mobile-sidebar-backdrop",
    "mobile-bottom-nav",
    "mobile-nav-home",
    "mobile-nav-search",
    "mobile-nav-library",
    "mobile-nav-customize",
    "toast-container",
  ];
  for (const id of ids) {
    dom[id] = document.getElementById(id);
  }
}

/* ---------------- UTILITIES ---------------- */

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatSeconds(secs) {
  if (!Number.isFinite(secs) || secs < 0) return "00:00";
  const total = Math.floor(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function hexToRgb(hex) {
  const clean = (hex || "").replace("#", "").trim();
  if (clean.length !== 6) return { r: 29, g: 185, b: 84 };
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return { r: 29, g: 185, b: 84 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function lightenHex(hex, amount = 22) {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const nr = clamp(r + amount);
  const ng = clamp(g + amount);
  const nb = clamp(b + amount);
  return `#${[nr, ng, nb].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

export function getContrastColor(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58 ? "#000000" : "#ffffff";
}

export function showToast(message, isError = false, durationMs = 3200) {
  const container = dom["toast-container"];
  if (!container) return;
  const el = document.createElement("div");
  el.className = `px-4 py-2.5 rounded-lg text-sm font-medium shadow-xl border backdrop-blur-md transition-all duration-300 max-w-md ${
    isError
      ? "bg-red-950/90 border-red-500/40 text-red-100"
      : "bg-zinc-900/95 border-white/15 text-white"
  }`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
    setTimeout(() => el.remove(), 260);
  }, durationMs);
}

export function debounce(fn, delayMs) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

export function updateSliderFill(slider, pct) {
  if (!slider) return;
  const safePct = Math.max(0, Math.min(100, pct));
  slider.style.background = `linear-gradient(to right, var(--accent) ${safePct}%, rgba(255,255,255,0.22) ${safePct}%)`;
}

export function resolveBackgroundUrl(raw) {
  const trimmed = (raw || "").trim().replace(/^"(.*)"$/, "$1");
  if (!trimmed) return "";
  if (/^(https?:|data:|blob:|asset:)/i.test(trimmed)) {
    return trimmed;
  }
  return convertFileSrc(trimmed);
}

let onLocalDataSaved = null;

export function registerLocalSaveHook(fn) {
  onLocalDataSaved = fn;
}

export const persistConfigDebounced = debounce(async () => {
  try {
    await invoke("save_config", { config: state.config });
    if (typeof onLocalDataSaved === "function") onLocalDataSaved();
  } catch (err) {
    showToast(`No se pudo guardar tu configuración: ${err}`, true);
  }
}, 250);

export async function saveLibraryNow({ skipCloudPush = false } = {}) {
  try {
    await invoke("save_library", { library: state.library });
    if (!skipCloudPush && typeof onLocalDataSaved === "function") onLocalDataSaved();
  } catch (err) {
    showToast(`No se pudo guardar tu biblioteca: ${err}`, true);
  }
}

export function openConfirmModal({ title, message, confirmLabel = "Eliminar", onConfirm }) {
  dom["modal-confirm-title"].textContent = title;
  dom["modal-confirm-message"].textContent = message;
  dom["modal-confirm-ok"].textContent = confirmLabel;
  state.confirmCallback = onConfirm;
  dom["modal-confirm"].classList.remove("hidden");
}

export function closeConfirmModal() {
  dom["modal-confirm"].classList.add("hidden");
  state.confirmCallback = null;
}
