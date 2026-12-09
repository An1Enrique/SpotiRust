const { invoke, convertFileSrc } = window.__TAURI__.core;

const THEME_PRESETS = [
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

const LIKED_PLAYLIST_ID = "liked_songs";

const PRESET_GENRES = [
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

const state = {
  config: {
    theme_preset: "spotify",
    accent_color: "#1DB954",
    bg_image: "",
    bg_opacity: 0.35,
    bg_blur: 14,
    volume: 0.8,
    muted: false,
    autoplay_radio: true,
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
    recommendations_cache: null,
  },
  recommendations: [],
  isLoadingRecs: false,
  isFetchingRadio: false,
  immersiveOpen: false,
  visualizerMode: "bars", // "bars" | "wave" | "orbital"
  vizRafId: null,
  vizBars: new Float32Array(64),
  vizPeaks: new Float32Array(64),
  profileDraft: null,
  isOnboardingModal: false,
  currentView: "home",
  activePlaylistId: null,
  searchResults: [],
  searchQuery: "",
  isSearching: false,
  queue: [],
  queueIndex: -1,
  shuffle: false,
  repeatMode: "off", // "off" | "all" | "one"
  isPlaying: false,
  isResolvingStream: false,
  isSeeking: false,
  preloadedForTrackKey: null,
  playRequestToken: 0,
  pendingTrackForPlaylist: null,
  playlistModalMode: "create", // "create" | "rename" | "create_and_add"
};

const dom = {};

function cacheDom() {
  const ids = [
    "custom-bg-layer",
    "audio-player",
    "nav-home",
    "nav-search",
    "nav-customize",
    "btn-new-playlist",
    "btn-import-spotify",
    "sidebar-playlists",
    "view-title-badge",
    "topbar-search-wrap",
    "search-input",
    "search-clear-btn",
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
    "search-results-grid",
    "view-playlist",
    "playlist-hero",
    "playlist-cover-box",
    "playlist-title-heading",
    "playlist-meta-text",
    "playlist-play-btn",
    "playlist-shuffle-btn",
    "playlist-rename-btn",
    "playlist-delete-btn",
    "playlist-tracks-tbody",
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
    "discord-rpc-toggle",
    "discord-client-id-input",
    "discord-rpc-test-btn",
    "discord-rpc-status",
    "portable-paths-info",
    "queue-drawer",
    "queue-clear-btn",
    "queue-close-btn",
    "queue-now-playing",
    "queue-upcoming-list",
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
    "btn-toggle-immersive",
    "btn-toggle-queue",
    "player-cover-wrap",
    "immersive-overlay",
    "immersive-bg-img",
    "immersive-canvas",
    "immersive-fullscreen-btn",
    "immersive-close-btn",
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
    "modal-import-spotify",
    "modal-spotify-url-input",
    "modal-spotify-cancel",
    "modal-spotify-confirm",
    "modal-spotify-btn-text",
    "modal-spotify-spinner",
    "modal-add-to-playlist",
    "modal-add-close",
    "modal-add-track-preview",
    "modal-add-playlist-list",
    "modal-add-create-new",
    "toast-container",
  ];
  for (const id of ids) {
    dom[id] = document.getElementById(id);
  }
}

/* ---------------- UTILITIES ---------------- */

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatSeconds(secs) {
  if (!Number.isFinite(secs) || secs < 0) return "00:00";
  const total = Math.floor(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function hexToRgb(hex) {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return { r: 29, g: 185, b: 84 };
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return { r: 29, g: 185, b: 84 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function lightenHex(hex, amount = 22) {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const nr = clamp(r + amount);
  const ng = clamp(g + amount);
  const nb = clamp(b + amount);
  return `#${[nr, ng, nb].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

function getContrastColor(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58 ? "#000000" : "#ffffff";
}

function showToast(message, isError = false) {
  const el = document.createElement("div");
  el.className = `px-4 py-2.5 rounded-lg text-sm font-medium shadow-xl border backdrop-blur-md transition-all duration-300 ${
    isError
      ? "bg-red-950/90 border-red-500/40 text-red-100"
      : "bg-zinc-900/95 border-white/15 text-white"
  }`;
  el.textContent = message;
  dom["toast-container"].appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
    setTimeout(() => el.remove(), 260);
  }, 2800);
}

function debounce(fn, delayMs) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

function updateSliderFill(slider, pct) {
  const safePct = Math.max(0, Math.min(100, pct));
  slider.style.background = `linear-gradient(to right, var(--accent) ${safePct}%, rgba(255,255,255,0.22) ${safePct}%)`;
}

/* ---------------- THEME & CONFIG ---------------- */

function resolveBackgroundUrl(raw) {
  const trimmed = (raw || "").trim().replace(/^"(.*)"$/, "$1");
  if (!trimmed) return "";
  if (/^(https?:|data:|blob:|asset:)/i.test(trimmed)) {
    return trimmed;
  }
  return convertFileSrc(trimmed);
}

function applyThemeConfig(cfg) {
  const root = document.documentElement;
  const preset = THEME_PRESETS.find((p) => p.id === cfg.theme_preset) || THEME_PRESETS[0];

  const isCustom = cfg.theme_preset === "custom";
  const surface = isCustom ? THEME_PRESETS[0] : preset;
  const accent = isCustom ? cfg.accent_color || "#1DB954" : preset.accent;

  const { r, g, b } = hexToRgb(accent);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-hover", lightenHex(accent, accent.toLowerCase() === "#ffffff" ? -28 : 22));
  root.style.setProperty("--accent-contrast", getContrastColor(accent));
  root.style.setProperty("--accent-rgb", `${r}, ${g}, ${b}`);

  root.style.setProperty("--bg-base", surface.bgBase);
  root.style.setProperty("--bg-panel", surface.bgPanel);
  root.style.setProperty("--bg-card", surface.bgCard);
  root.style.setProperty("--bg-elevated", surface.bgElevated);

  const bgUrl = resolveBackgroundUrl(cfg.bg_image);
  const bgLayer = dom["custom-bg-layer"];
  if (bgUrl) {
    bgLayer.style.backgroundImage = `url("${bgUrl.replace(/"/g, '\\"')}")`;
    document.body.classList.add("has-custom-bg");
  } else {
    bgLayer.style.backgroundImage = "";
    document.body.classList.remove("has-custom-bg");
  }

  const opacity = Math.max(0, Math.min(1, Number(cfg.bg_opacity ?? 0.35)));
  const blurPx = Math.max(0, Math.min(40, Number(cfg.bg_blur ?? 14)));
  root.style.setProperty("--bg-opacity", String(opacity));
  root.style.setProperty("--bg-blur", `${blurPx}px`);

  // Sync UI controls
  dom["accent-color-picker"].value = /^#[0-9a-f]{6}$/i.test(accent) ? accent : "#1DB954";
  dom["accent-hex-label"].textContent = accent.toUpperCase();
  dom["bg-image-input"].value = cfg.bg_image || "";
  dom["bg-opacity-slider"].value = Math.round(opacity * 100);
  dom["bg-opacity-label"].textContent = `${Math.round(opacity * 100)}%`;
  dom["bg-blur-slider"].value = blurPx;
  dom["bg-blur-label"].textContent = `${blurPx}px`;

  if (dom["discord-rpc-toggle"]) {
    dom["discord-rpc-toggle"].checked = Boolean(cfg.discord_rpc_enabled);
  }
  if (dom["discord-client-id-input"] && document.activeElement !== dom["discord-client-id-input"]) {
    dom["discord-client-id-input"].value = cfg.discord_client_id || "";
  }

  renderThemePresets();

  // Refresh progress & volume slider accent gradients
  const audio = dom["audio-player"];
  const seekPct = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
  updateSliderFill(dom["seek-slider"], seekPct);
  updateSliderFill(dom["volume-slider"], (cfg.muted ? 0 : cfg.volume) * 100);
}

const persistConfigDebounced = debounce(async () => {
  try {
    await invoke("save_config", { config: state.config });
  } catch (err) {
    showToast(`Error guardando config.json: ${err}`, true);
  }
}, 250);

async function saveLibraryNow() {
  try {
    await invoke("save_library", { library: state.library });
  } catch (err) {
    showToast(`Error guardando library.json: ${err}`, true);
  }
}

function renderThemePresets() {
  const container = dom["theme-presets-grid"];
  if (!container) return;
  container.innerHTML = THEME_PRESETS.map((p) => {
    const active = state.config.theme_preset === p.id;
    return `
      <button
        data-preset-id="${p.id}"
        class="preset-card flex flex-col items-start gap-2.5 p-3 rounded-xl border transition cursor-pointer text-left ${
          active
            ? "border-[var(--accent)] bg-white/10 ring-1 ring-[var(--accent)]"
            : "border-white/10 bg-black/30 hover:bg-white/5"
        }"
      >
        <div class="flex items-center justify-between w-full">
          <span class="w-7 h-7 rounded-full border border-white/25 shadow-inner" style="background:${p.swatch}"></span>
          ${active ? '<span class="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded accent-bg">Activo</span>' : ""}
        </div>
        <div>
          <div class="text-xs font-bold text-white leading-tight">${escapeHtml(p.name)}</div>
          <div class="text-[10px] font-mono text-zinc-400 mt-0.5">${p.swatch}</div>
        </div>
      </button>
    `;
  }).join("");

  container.querySelectorAll(".preset-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.presetId;
      const preset = THEME_PRESETS.find((x) => x.id === id);
      if (!preset) return;
      state.config.theme_preset = preset.id;
      state.config.accent_color = preset.accent;
      applyThemeConfig(state.config);
      persistConfigDebounced();
    });
  });
}

/* ---------------- NAVIGATION ---------------- */

function switchView(viewName, playlistId = null) {
  state.currentView = viewName;
  if (playlistId !== null) {
    state.activePlaylistId = playlistId;
  }

  dom["view-home"].classList.toggle("hidden", viewName !== "home");
  dom["view-search"].classList.toggle("hidden", viewName !== "search");
  dom["view-playlist"].classList.toggle("hidden", viewName !== "playlist");
  dom["view-customize"].classList.toggle("hidden", viewName !== "customize");

  dom["topbar-search-wrap"].classList.toggle("hidden", viewName !== "search");
  dom["view-title-badge"].classList.toggle("hidden", viewName === "search");

  const titles = {
    home: "Inicio",
    search: "Buscar",
    playlist: "Playlist",
    customize: "Personalizar Tema",
  };
  dom["view-title-badge"].textContent = titles[viewName] || "SpotiRust";

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const isActive = btn.dataset.nav === viewName;
    btn.classList.toggle("bg-white/15", isActive);
    btn.classList.toggle("text-white", isActive);
    btn.classList.toggle("text-zinc-300", !isActive);
  });

  renderSidebarPlaylists();

  if (viewName === "home") {
    renderHomeView();
  } else if (viewName === "search") {
    setTimeout(() => dom["search-input"].focus(), 20);
  } else if (viewName === "playlist") {
    renderPlaylistView();
  } else if (viewName === "customize") {
    loadPortablePaths();
  }
}

async function loadPortablePaths() {
  try {
    const info = await invoke("get_app_paths");
    dom["portable-paths-info"].innerHTML = `
      <div><span class="text-zinc-500">Carpeta ejecutable:</span> ${escapeHtml(info.exe_dir)}</div>
      <div><span class="text-zinc-500">Motor streaming:</span> ${escapeHtml(info.ytdlp_path)}</div>
      <div><span class="text-zinc-500">Configuración:</span> ${escapeHtml(info.config_path)}</div>
      <div><span class="text-zinc-500">Biblioteca:</span> ${escapeHtml(info.library_path)}</div>
    `;
  } catch (err) {
    dom["portable-paths-info"].textContent = String(err);
  }
}

/* ---------------- LIKED SONGS ("TUS ME GUSTA") ---------------- */

function getLikedPlaylist() {
  return state.library.playlists.find((p) => p.id === LIKED_PLAYLIST_ID) || null;
}

function isTrackLiked(trackId) {
  if (!trackId) return false;
  const liked = getLikedPlaylist();
  return Boolean(liked && liked.tracks.some((t) => t.id === trackId));
}

async function toggleLikeTrack(track) {
  if (!track || !track.id) return;
  let liked = getLikedPlaylist();
  if (!liked) {
    liked = {
      id: LIKED_PLAYLIST_ID,
      name: "Tus Me Gusta",
      created_at: 0,
      tracks: [],
      is_system: true,
    };
    state.library.playlists.unshift(liked);
  }

  const existingIdx = liked.tracks.findIndex((t) => t.id === track.id);
  if (existingIdx >= 0) {
    liked.tracks.splice(existingIdx, 1);
    showToast(`Quitada de Tus Me Gusta: ${track.title}`);
  } else {
    liked.tracks.unshift({ ...track });
    showToast(`Guardada en Tus Me Gusta: ${track.title}`);
  }

  await saveLibraryNow();
  renderSidebarPlaylists();
  updatePlayerBarUI();
}

/* ---------------- COVER MOSAIC & COLOR EXTRACTION ---------------- */

function renderPlaylistCoverHtml(pl, sizeClasses = "w-full h-full") {
  if (pl && pl.id === LIKED_PLAYLIST_ID) {
    return `
      <div class="${sizeClasses} bg-gradient-to-br from-indigo-600 via-purple-600 to-emerald-400 flex items-center justify-center text-white">
        <svg class="w-1/2 h-1/2 drop-shadow" viewBox="0 0 24 24" fill="currentColor">
          <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>
        </svg>
      </div>
    `;
  }
  return renderCoverHtml(pl?.tracks, sizeClasses);
}

function renderCoverHtml(tracks, sizeClasses = "w-full h-full") {
  if (!tracks || tracks.length === 0) {
    return `
      <div class="${sizeClasses} bg-zinc-800/90 flex items-center justify-center text-zinc-500">
        <svg class="w-1/2 h-1/2" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6Z"/>
        </svg>
      </div>
    `;
  }
  if (tracks.length < 4) {
    return `<img src="${escapeHtml(tracks[0].thumbnail)}" alt="" class="${sizeClasses} object-cover" loading="lazy" />`;
  }
  return `
    <div class="${sizeClasses} grid grid-cols-2 grid-rows-2">
      ${tracks
        .slice(0, 4)
        .map((t) => `<img src="${escapeHtml(t.thumbnail)}" alt="" class="w-full h-full object-cover" loading="lazy" />`)
        .join("")}
    </div>
  `;
}

function updatePlaylistGradientFromTrack(track) {
  const root = document.documentElement;
  const fallback = hexToRgb(state.config.accent_color || "#1DB954");
  const setRgb = ({ r, g, b }) => {
    root.style.setProperty("--playlist-header-rgb", `${r}, ${g}, ${b}`);
  };

  if (!track || !track.thumbnail) {
    setRgb(fallback);
    return;
  }

  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, 16, 16);
      const data = ctx.getImageData(0, 0, 16, 16).data;
      let r = 0, g = 0, b = 0, count = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        count++;
      }
      if (count > 0) {
        setRgb({
          r: Math.round(r / count),
          g: Math.round(g / count),
          b: Math.round(b / count),
        });
      }
    } catch {
      setRgb(fallback);
    }
  };
  img.onerror = () => setRgb(fallback);
  img.src = track.thumbnail;
}

/* ---------------- RENDERING: SIDEBAR, HOME, SEARCH, PLAYLIST ---------------- */

function renderSidebarPlaylists() {
  const container = dom["sidebar-playlists"];
  if (state.library.playlists.length === 0) {
    container.innerHTML = `
      <div class="px-3 py-6 text-center text-xs text-zinc-500">
        Aún no tienes playlists.<br/>Pulsa <strong>+ Crear Playlist</strong> para empezar.
      </div>
    `;
    return;
  }

  container.innerHTML = state.library.playlists
    .map((pl) => {
      const active = state.currentView === "playlist" && state.activePlaylistId === pl.id;
      return `
        <button
          data-pl-id="${escapeHtml(pl.id)}"
          class="sidebar-pl-btn w-full flex items-center gap-3 p-2 rounded-lg text-left transition cursor-pointer ${
            active ? "bg-white/15 text-white" : "hover:bg-white/10 text-zinc-300"
          }"
        >
          <div class="w-11 h-11 rounded-md overflow-hidden shrink-0 bg-zinc-800">
            ${renderPlaylistCoverHtml(pl)}
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-sm font-semibold truncate">${escapeHtml(pl.name)}</div>
            <div class="text-xs text-zinc-400 truncate">${pl.id === LIKED_PLAYLIST_ID ? "Fijada" : "Playlist"} • ${pl.tracks.length} ${pl.tracks.length === 1 ? "canción" : "canciones"}</div>
          </div>
        </button>
      `;
    })
    .join("");

  container.querySelectorAll(".sidebar-pl-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchView("playlist", btn.dataset.plId);
    });
  });
}

function getGreeting() {
  const h = new Date().getHours();
  let base = "Buenas noches";
  if (h >= 6 && h < 12) base = "Buenos días";
  else if (h >= 12 && h < 20) base = "Buenas tardes";

  const name = (state.config.profile?.name || "").trim();
  return name ? `${base}, ${name}` : base;
}

function renderTrackCardHtml(track, sourceListKey, idx) {
  const isCurrent = getCurrentTrack()?.id === track.id;
  const liked = isTrackLiked(track.id);
  return `
    <div class="theme-card group rounded-xl p-3 flex flex-col gap-2.5 border border-white/5 relative">
      <div class="relative aspect-square w-full rounded-lg overflow-hidden bg-zinc-900 shadow-lg">
        <img src="${escapeHtml(track.thumbnail)}" alt="${escapeHtml(track.title)}" class="w-full h-full object-cover group-hover:scale-105 transition duration-300" loading="lazy" />

        <!-- Top-right action buttons: Heart (Like) + Add to Playlist -->
        <div class="absolute top-2 right-2 flex items-center gap-1.5">
          <button
            data-action="toggle-like"
            data-source="${sourceListKey}"
            data-idx="${idx}"
            title="${liked ? "Quitar de Tus Me Gusta" : "Guardar en Tus Me Gusta"}"
            class="w-8 h-8 rounded-full bg-black/75 hover:bg-black flex items-center justify-center transition shadow-md cursor-pointer ${
              liked ? "opacity-100 accent-text" : "text-white opacity-0 group-hover:opacity-100"
            }"
          >
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="${liked ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2.1">
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" stroke-linejoin="round"/>
            </svg>
          </button>

          <button
            data-action="add-playlist"
            data-source="${sourceListKey}"
            data-idx="${idx}"
            title="Añadir a playlist"
            class="w-8 h-8 rounded-full bg-black/75 hover:bg-black text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition shadow-md cursor-pointer"
          >
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
              <path d="M12 5v14M5 12h14" stroke-linecap="round"/>
            </svg>
          </button>
        </div>

        <!-- Top-left Add to Queue button -->
        <button
          data-action="add-queue"
          data-source="${sourceListKey}"
          data-idx="${idx}"
          title="Añadir a la cola"
          class="absolute top-2 left-2 px-2 py-1 rounded-full bg-black/75 hover:bg-black text-[10px] font-semibold text-white opacity-0 group-hover:opacity-100 transition shadow-md cursor-pointer"
        >
          + Cola
        </button>

        <!-- Floating circular Play button -->
        <button
          data-action="play-card"
          data-source="${sourceListKey}"
          data-idx="${idx}"
          title="Reproducir"
          class="absolute bottom-2 right-2 w-11 h-11 rounded-full accent-bg flex items-center justify-center shadow-2xl translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 ${
            isCurrent ? "!opacity-100 !translate-y-0" : ""
          } transition duration-200 hover:scale-105 cursor-pointer"
        >
          <svg class="w-5 h-5 ml-0.5" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5.14v14l11-7-11-7Z"/>
          </svg>
        </button>
      </div>

      <div class="min-w-0">
        <div class="text-sm font-semibold truncate ${isCurrent ? "accent-text" : "text-white"}" title="${escapeHtml(track.title)}">
          ${escapeHtml(track.title)}
        </div>
        <div class="flex items-center justify-between gap-2 mt-0.5 text-xs text-zinc-400">
          <span class="truncate">${escapeHtml(track.artist)}</span>
          <span class="font-mono text-[11px] shrink-0">${escapeHtml(track.duration)}</span>
        </div>
      </div>
    </div>
  `;
}

function bindTrackCardEvents(container, tracks, sourceName) {
  container.querySelectorAll("[data-action='play-card']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      playListFromIndex(tracks, idx);
    });
  });

  container.querySelectorAll("[data-action='toggle-like']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      toggleLikeTrack(tracks[idx]);
    });
  });

  container.querySelectorAll("[data-action='add-playlist']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      openAddToPlaylistModal(tracks[idx]);
    });
  });

  container.querySelectorAll("[data-action='add-queue']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      enqueueTrack(tracks[idx]);
    });
  });
}

function renderRecommendationsShelves() {
  const container = dom["home-recommendations-container"];
  if (!container) return;

  dom["refresh-recs-icon"]?.classList.toggle("animate-spin", state.isLoadingRecs);
  if (dom["btn-refresh-recs"]) {
    dom["btn-refresh-recs"].disabled = state.isLoadingRecs;
  }

  if (state.isLoadingRecs && state.recommendations.length === 0) {
    container.innerHTML = Array.from({ length: 2 })
      .map(
        () => `
          <div class="space-y-3">
            <div class="h-6 w-56 rounded bg-white/10 animate-pulse"></div>
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4">
              ${Array.from({ length: 5 })
                .map(
                  () => `
                    <div class="theme-card rounded-xl p-3 space-y-3 animate-pulse border border-white/5">
                      <div class="aspect-square w-full rounded-lg bg-white/10"></div>
                      <div class="h-3.5 bg-white/10 rounded w-4/5"></div>
                      <div class="h-3 bg-white/10 rounded w-1/2"></div>
                    </div>
                  `
                )
                .join("")}
            </div>
          </div>
        `
      )
      .join("");
    return;
  }

  if (state.recommendations.length === 0) {
    container.innerHTML = `
      <div class="theme-card rounded-xl p-6 border border-white/10 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="text-sm font-bold">Personaliza tus gustos para recibir recomendaciones</div>
          <div class="text-xs text-zinc-400 mt-0.5">Elige tus géneros y artistas favoritos en Mi Perfil y SpotiRust generará mezclas locales para ti.</div>
        </div>
        <button id="home-open-profile-cta" class="px-4 py-2 rounded-full accent-bg text-xs font-bold cursor-pointer">Configurar gustos</button>
      </div>
    `;
    document.getElementById("home-open-profile-cta")?.addEventListener("click", () => openProfileModal(false));
    return;
  }

  container.innerHTML = state.recommendations
    .map(
      (section, sIdx) => `
        <div class="space-y-3.5" data-rec-section="${sIdx}">
          <div>
            <h2 class="text-xl font-bold tracking-tight">${escapeHtml(section.title)}</h2>
            <p class="text-xs text-zinc-400 mt-0.5">${escapeHtml(section.subtitle)}</p>
          </div>
          <div class="rec-shelf-grid grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4">
            ${section.tracks.map((t, i) => renderTrackCardHtml(t, `rec_${sIdx}`, i)).join("")}
          </div>
        </div>
      `
    )
    .join("");

  container.querySelectorAll("[data-rec-section]").forEach((el) => {
    const sIdx = Number(el.dataset.recSection);
    const section = state.recommendations[sIdx];
    const grid = el.querySelector(".rec-shelf-grid");
    if (section && grid) {
      bindTrackCardEvents(grid, section.tracks, `rec_${sIdx}`);
    }
  });
}

async function loadRecommendations(forceRefresh = false) {
  if (state.isLoadingRecs) return;
  state.isLoadingRecs = true;
  if (state.currentView === "home") renderRecommendationsShelves();

  try {
    const res = await invoke("get_recommendations", {
      profile: state.config.profile,
      forceRefresh,
    });
    state.recommendations = Array.isArray(res?.sections) ? res.sections : [];
    state.library.recommendations_cache = res || null;
    if (forceRefresh) {
      showToast("Recomendaciones actualizadas");
    }
  } catch (err) {
    if (forceRefresh) {
      showToast(`No se pudieron actualizar recomendaciones: ${err}`, true);
    }
  } finally {
    state.isLoadingRecs = false;
    if (state.currentView === "home") renderRecommendationsShelves();
  }
}

function renderHomeView() {
  dom["home-greeting"].textContent = getGreeting();

  // Quick access playlists
  const plGrid = dom["home-playlists-grid"];
  if (state.library.playlists.length === 0) {
    plGrid.innerHTML = `
      <div class="col-span-full theme-card rounded-xl p-5 border border-white/10 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="font-bold text-sm">Crea o importa tu primera playlist portable</div>
          <div class="text-xs text-zinc-400 mt-0.5">Guarda tus canciones favoritas en <code>library.json</code> junto al ejecutable.</div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button id="home-empty-import-sp" class="px-4 py-2 rounded-full bg-[#1DB954]/20 hover:bg-[#1DB954]/30 text-[#1DB954] text-xs font-bold cursor-pointer">Importar de Spotify</button>
          <button id="home-empty-create-pl" class="px-4 py-2 rounded-full accent-bg text-xs font-bold cursor-pointer">+ Crear Playlist</button>
        </div>
      </div>
    `;
    const createBtn = document.getElementById("home-empty-create-pl");
    if (createBtn) createBtn.addEventListener("click", () => openPlaylistModal("create"));
    const importBtn = document.getElementById("home-empty-import-sp");
    if (importBtn) importBtn.addEventListener("click", openImportSpotifyModal);
  } else {
    plGrid.innerHTML = state.library.playlists
      .slice(0, 6)
      .map(
        (pl) => `
          <div data-pl-id="${escapeHtml(pl.id)}" class="home-pl-pill theme-card group flex items-center gap-3 rounded-lg overflow-hidden border border-white/5 cursor-pointer pr-3">
            <div class="w-16 h-16 shrink-0 bg-zinc-800">${renderPlaylistCoverHtml(pl)}</div>
            <div class="min-w-0 flex-1">
              <div class="font-bold text-sm truncate">${escapeHtml(pl.name)}</div>
              <div class="text-xs text-zinc-400">${pl.tracks.length} canciones</div>
            </div>
            <button data-pl-play="${escapeHtml(pl.id)}" title="Reproducir" class="w-10 h-10 rounded-full accent-bg flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition hover:scale-105 shrink-0 cursor-pointer">
              <svg class="w-4 h-4 ml-0.5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5.14v14l11-7-11-7Z"/>
              </svg>
            </button>
          </div>
        `
      )
      .join("");

    plGrid.querySelectorAll(".home-pl-pill").forEach((card) => {
      card.addEventListener("click", () => switchView("playlist", card.dataset.plId));
    });
    plGrid.querySelectorAll("[data-pl-play]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pl = state.library.playlists.find((x) => x.id === btn.dataset.plPlay);
        if (pl && pl.tracks.length > 0) {
          playListFromIndex(pl.tracks, 0);
        } else {
          showToast("Esta playlist está vacía");
        }
      });
    });
  }

  renderRecommendationsShelves();

  // Recently played history
  const histGrid = dom["home-history-grid"];
  if (state.library.history.length === 0) {
    histGrid.innerHTML = `
      <div class="col-span-full theme-card rounded-xl p-8 text-center border border-white/10 space-y-2">
        <div class="text-sm font-semibold text-zinc-200">Tu historial de streaming está vacío</div>
        <div class="text-xs text-zinc-400">Busca cualquier canción y reprodúcela al instante sin descargar archivos.</div>
      </div>
    `;
  } else {
    const recent = state.library.history.slice(0, 15);
    histGrid.innerHTML = recent.map((t, i) => renderTrackCardHtml(t, "history", i)).join("");
    bindTrackCardEvents(histGrid, recent, "history");
  }
}

function renderSearchView() {
  const grid = dom["search-results-grid"];
  if (state.isSearching) {
    dom["search-status-title"].textContent = `Buscando "${state.searchQuery}"...`;
    dom["search-count-badge"].textContent = "";
    grid.innerHTML = Array.from({ length: 10 })
      .map(
        () => `
          <div class="theme-card rounded-xl p-3 space-y-3 animate-pulse border border-white/5">
            <div class="aspect-square w-full rounded-lg bg-white/10"></div>
            <div class="h-3.5 bg-white/10 rounded w-4/5"></div>
            <div class="h-3 bg-white/10 rounded w-1/2"></div>
          </div>
        `
      )
      .join("");
    return;
  }

  if (!state.searchQuery) {
    dom["search-status-title"].textContent = "Buscar música en streaming";
    dom["search-count-badge"].textContent = "";
    grid.innerHTML = `
      <div class="col-span-full theme-card rounded-xl p-10 text-center border border-white/10 space-y-2">
        <div class="text-base font-bold">Escribe arriba para buscar en YouTube Audio</div>
        <div class="text-xs text-zinc-400">Streaming directo en RAM mediante yt-dlp.exe — cero descargas en disco.</div>
      </div>
    `;
    return;
  }

  if (state.searchResults.length === 0) {
    dom["search-status-title"].textContent = `Sin resultados para "${state.searchQuery}"`;
    dom["search-count-badge"].textContent = "0 canciones";
    grid.innerHTML = `
      <div class="col-span-full theme-card rounded-xl p-8 text-center text-sm text-zinc-400">
        No se encontraron pistas. Prueba con otro término de búsqueda.
      </div>
    `;
    return;
  }

  dom["search-status-title"].textContent = `Resultados para "${state.searchQuery}"`;
  dom["search-count-badge"].textContent = `${state.searchResults.length} pistas`;
  grid.innerHTML = state.searchResults.map((t, i) => renderTrackCardHtml(t, "search", i)).join("");
  bindTrackCardEvents(grid, state.searchResults, "search");
}

function renderPlaylistView() {
  const pl = state.library.playlists.find((p) => p.id === state.activePlaylistId);
  if (!pl) {
    switchView("home");
    return;
  }

  const isLikedPl = pl.id === LIKED_PLAYLIST_ID || Boolean(pl.is_system);
  dom["playlist-cover-box"].innerHTML = renderPlaylistCoverHtml(pl);
  dom["playlist-title-heading"].textContent = pl.name;
  dom["playlist-rename-btn"].classList.toggle("hidden", isLikedPl);
  dom["playlist-delete-btn"].classList.toggle("hidden", isLikedPl);

  const totalSecs = pl.tracks.reduce((acc, t) => acc + (t.duration_secs || 0), 0);
  const minsTotal = Math.floor(totalSecs / 60);
  dom["playlist-meta-text"].textContent = `${pl.tracks.length} ${pl.tracks.length === 1 ? "canción" : "canciones"}${
    totalSecs > 0 ? ` • ${minsTotal} min aprox.` : ""
  }`;

  if (isLikedPl) {
    document.documentElement.style.setProperty("--playlist-header-rgb", "99, 102, 241");
  } else {
    updatePlaylistGradientFromTrack(pl.tracks[0]);
  }

  const tbody = dom["playlist-tracks-tbody"];
  if (pl.tracks.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="py-12 text-center text-zinc-400 text-sm">
          Esta playlist está vacía. Busca canciones y pulsa el botón <strong>+</strong> para añadirlas aquí.
        </td>
      </tr>
    `;
    return;
  }

  const currentId = getCurrentTrack()?.id;
  tbody.innerHTML = pl.tracks
    .map((t, i) => {
      const isCurrent = currentId === t.id;
      const eqHtml = isCurrent
        ? `<div class="flex items-end justify-center gap-0.5 h-4 ${state.isPlaying ? "" : "paused"}">
             <span class="eq-bar"></span><span class="eq-bar"></span><span class="eq-bar"></span>
           </div>`
        : `<span class="group-hover:hidden text-zinc-400 font-mono text-xs">${i + 1}</span>
           <svg class="hidden group-hover:inline-block w-4 h-4 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z"/></svg>`;

      return `
        <tr data-row-idx="${i}" class="playlist-row group hover:bg-white/10 transition cursor-pointer ${isCurrent ? "bg-white/5" : ""}">
          <td class="py-2.5 pl-3 pr-2 w-10 text-center">${eqHtml}</td>
          <td class="py-2.5 px-2 w-14">
            <img src="${escapeHtml(t.thumbnail)}" alt="" class="w-10 h-10 rounded object-cover bg-zinc-800" loading="lazy" />
          </td>
          <td class="py-2.5 px-2 min-w-0 max-w-xs">
            <div class="font-semibold truncate ${isCurrent ? "accent-text" : "text-white"}">${escapeHtml(t.title)}</div>
            <div class="text-xs text-zinc-400 truncate md:hidden">${escapeHtml(t.artist)}</div>
          </td>
          <td class="py-2.5 px-2 text-zinc-300 truncate max-w-[200px] hidden md:table-cell">${escapeHtml(t.artist)}</td>
          <td class="py-2.5 px-2 w-20 text-right font-mono text-xs text-zinc-400">${escapeHtml(t.duration)}</td>
          <td class="py-2.5 pl-2 pr-3 w-12 text-right">
            <button data-remove-idx="${i}" title="Eliminar de la playlist" class="p-1.5 rounded-full text-zinc-400 hover:text-red-400 hover:bg-white/10 opacity-0 group-hover:opacity-100 transition cursor-pointer">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".playlist-row").forEach((row) => {
    row.addEventListener("click", () => {
      const idx = Number(row.dataset.rowIdx);
      playListFromIndex(pl.tracks, idx);
    });
  });

  tbody.querySelectorAll("[data-remove-idx]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.removeIdx);
      pl.tracks.splice(idx, 1);
      await saveLibraryNow();
      renderSidebarPlaylists();
      renderPlaylistView();
      showToast("Canción eliminada de la playlist");
    });
  });
}

/* ---------------- QUEUE & PLAYBACK ENGINE ---------------- */

function getCurrentTrack() {
  if (state.queueIndex >= 0 && state.queueIndex < state.queue.length) {
    return state.queue[state.queueIndex];
  }
  return null;
}

function getNextIndex(autoAdvance = false) {
  if (state.queue.length === 0) return -1;
  if (state.shuffle && state.queue.length > 1) {
    let next = Math.floor(Math.random() * state.queue.length);
    if (next === state.queueIndex) {
      next = (next + 1) % state.queue.length;
    }
    return next;
  }
  const next = state.queueIndex + 1;
  if (next < state.queue.length) return next;
  if (state.repeatMode === "all" || !autoAdvance) {
    return 0;
  }
  return -1;
}

function renderQueueDrawer() {
  const nowEl = dom["queue-now-playing"];
  const listEl = dom["queue-upcoming-list"];
  const current = getCurrentTrack();

  if (!current) {
    nowEl.innerHTML = `<div class="text-xs text-zinc-500 px-1">Ninguna canción activa</div>`;
  } else {
    nowEl.innerHTML = `
      <div class="flex items-center gap-2.5 p-2 rounded-lg bg-white/10 border border-white/10">
        <img src="${escapeHtml(current.thumbnail)}" alt="" class="w-10 h-10 rounded object-cover shrink-0" />
        <div class="min-w-0 flex-1">
          <div class="text-xs font-bold accent-text truncate">${escapeHtml(current.title)}</div>
          <div class="text-[11px] text-zinc-300 truncate">${escapeHtml(current.artist)}</div>
        </div>
      </div>
    `;
  }

  const upcoming = state.queue
    .map((track, idx) => ({ track, idx }))
    .filter((item) => item.idx > state.queueIndex);

  if (upcoming.length === 0) {
    listEl.innerHTML = `<div class="text-xs text-zinc-500 px-1 py-3">No hay más canciones en cola.</div>`;
    return;
  }

  listEl.innerHTML = upcoming
    .map(
      ({ track, idx }) => `
        <div data-q-idx="${idx}" class="queue-item group flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer">
          <img src="${escapeHtml(track.thumbnail)}" alt="" class="w-9 h-9 rounded object-cover shrink-0 bg-zinc-800" />
          <div class="min-w-0 flex-1">
            <div class="text-xs font-semibold text-white truncate">${escapeHtml(track.title)}</div>
            <div class="text-[11px] text-zinc-400 truncate">${escapeHtml(track.artist)}</div>
          </div>
          <button data-q-remove="${idx}" title="Quitar de la cola" class="p-1 text-zinc-500 hover:text-red-400 opacity-0 group-hover:opacity-100 cursor-pointer">
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 6 6 18M6 6l12 12" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
      `
    )
    .join("");

  listEl.querySelectorAll(".queue-item").forEach((el) => {
    el.addEventListener("click", () => {
      playQueueIndex(Number(el.dataset.qIdx));
    });
  });

  listEl.querySelectorAll("[data-q-remove]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.qRemove);
      state.queue.splice(idx, 1);
      renderQueueDrawer();
    });
  });
}

function updatePlayerBarUI() {
  const current = getCurrentTrack();
  if (current) {
    dom["player-cover"].src = current.thumbnail;
    dom["player-cover"].classList.remove("hidden");
    dom["player-cover-placeholder"].classList.add("hidden");
    dom["player-title"].textContent = current.title;
    dom["player-artist"].textContent = current.artist;
    dom["player-like-btn"].classList.remove("hidden");
    dom["player-add-playlist-btn"].classList.remove("hidden");

    const liked = isTrackLiked(current.id);
    dom["player-like-btn"].classList.toggle("accent-text", liked);
    dom["player-like-btn"].classList.toggle("text-zinc-400", !liked);
    dom["player-like-btn"].title = liked ? "Quitar de Tus Me Gusta" : "Guardar en Tus Me Gusta";
    dom["player-like-icon"].setAttribute("fill", liked ? "currentColor" : "none");
  } else {
    dom["player-cover"].classList.add("hidden");
    dom["player-cover-placeholder"].classList.remove("hidden");
    dom["player-title"].textContent = "Sin reproducción";
    dom["player-artist"].textContent = "Busca o elige una canción";
    dom["player-like-btn"].classList.add("hidden");
    dom["player-add-playlist-btn"].classList.add("hidden");
  }

  dom["icon-loading"].classList.toggle("hidden", !state.isResolvingStream);
  dom["icon-play"].classList.toggle("hidden", state.isResolvingStream || state.isPlaying);
  dom["icon-pause"].classList.toggle("hidden", state.isResolvingStream || !state.isPlaying);

  dom["btn-shuffle"].classList.toggle("accent-text", state.shuffle);
  dom["btn-shuffle"].classList.toggle("text-zinc-400", !state.shuffle);

  dom["btn-repeat"].classList.toggle("accent-text", state.repeatMode !== "off");
  dom["btn-repeat"].classList.toggle("text-zinc-400", state.repeatMode === "off");
  dom["repeat-one-badge"].classList.toggle("hidden", state.repeatMode !== "one");

  const radioOn = Boolean(state.config.autoplay_radio);
  dom["btn-toggle-radio"].classList.toggle("accent-text", radioOn);
  dom["btn-toggle-radio"].classList.toggle("accent-border", radioOn);
  dom["btn-toggle-radio"].classList.toggle("text-zinc-400", !radioOn);
  dom["btn-toggle-radio"].classList.toggle("border-white/10", !radioOn);
  dom["btn-toggle-radio"].title = radioOn
    ? "Radio automática: Activada (seguirá con temas similares)"
    : "Radio automática: Desactivada";

  const audio = dom["audio-player"];
  const vol = state.config.muted ? 0 : state.config.volume;
  audio.volume = vol;
  audio.muted = state.config.muted;
  dom["volume-slider"].value = Math.round(vol * 100);
  updateSliderFill(dom["volume-slider"], vol * 100);
  dom["icon-vol-high"].classList.toggle("hidden", state.config.muted || vol === 0);
  dom["icon-vol-mute"].classList.toggle("hidden", !state.config.muted && vol > 0);

  renderQueueDrawer();
  updateImmersiveUI();
  if (state.currentView === "playlist") renderPlaylistView();
  if (state.currentView === "search") renderSearchView();
  if (state.currentView === "home") renderHomeView();
}

async function recordTrackHistory(track) {
  state.library.history = [
    track,
    ...state.library.history.filter((t) => t.id !== track.id),
  ].slice(0, 50);
  await saveLibraryNow();
}

async function ensureTrackResolved(track) {
  if (!track || !track.id || !track.id.startsWith("sp:")) {
    return track?.id;
  }

  const spId = track.id;
  const matched = await invoke("resolve_spotify_track", {
    title: track.title,
    artist: track.artist,
  });

  const applyMatch = (t) => {
    if (t && t.id === spId) {
      t.id = matched.id;
      if (matched.thumbnail) t.thumbnail = matched.thumbnail;
      if ((!t.duration || t.duration === "00:00") && matched.duration) {
        t.duration = matched.duration;
        t.duration_secs = matched.duration_secs;
      }
    }
  };

  applyMatch(track);
  let libraryChanged = false;
  for (const pl of state.library.playlists) {
    for (const t of pl.tracks) {
      if (t.id === spId) {
        applyMatch(t);
        libraryChanged = true;
      }
    }
  }
  for (const q of state.queue) {
    applyMatch(q);
  }

  if (libraryChanged) {
    await saveLibraryNow();
  }
  return matched.id;
}

async function playQueueIndex(index) {
  if (index < 0 || index >= state.queue.length) return;
  state.queueIndex = index;
  const track = state.queue[index];
  const token = ++state.playRequestToken;

  state.isResolvingStream = true;
  state.preloadedForTrackKey = null;
  updatePlayerBarUI();

  try {
    const videoId = await ensureTrackResolved(track);
    if (token !== state.playRequestToken) return;

    const streamUrl = await invoke("get_stream_url", { videoId });
    if (token !== state.playRequestToken) return;

    const audio = dom["audio-player"];
    audio.src = streamUrl;
    audio.currentTime = 0;
    await audio.play();

    state.isResolvingStream = false;
    state.isPlaying = true;
    await recordTrackHistory(track);
    updatePlayerBarUI();
  } catch (err) {
    if (token !== state.playRequestToken) return;
    state.isResolvingStream = false;
    state.isPlaying = false;
    updatePlayerBarUI();
    showToast(`No se pudo reproducir "${track.title}": ${err}`, true);
  }
}

function playListFromIndex(tracks, startIndex = 0, forceShuffle = false) {
  if (!tracks || tracks.length === 0) return;
  state.queue = tracks.map((t) => ({ ...t }));
  if (forceShuffle) {
    state.shuffle = true;
    startIndex = Math.floor(Math.random() * state.queue.length);
  }
  playQueueIndex(startIndex);
}

function enqueueTrack(track) {
  state.queue.push({ ...track });
  renderQueueDrawer();
  showToast(`Añadida a la cola: ${track.title}`);
  if (state.queueIndex === -1) {
    playQueueIndex(0);
  }
}

function togglePlayPause() {
  const audio = dom["audio-player"];
  if (!getCurrentTrack()) {
    if (state.queue.length > 0) {
      playQueueIndex(0);
    } else if (state.library.history.length > 0) {
      playListFromIndex(state.library.history, 0);
    }
    return;
  }

  if (state.isResolvingStream) return;
  if (audio.paused) {
    audio.play().catch((err) => showToast(`Error al reanudar: ${err}`, true));
  } else {
    audio.pause();
  }
}

async function fetchAndAppendRadioTracks() {
  if (state.isFetchingRadio) return 0;
  state.isFetchingRadio = true;
  try {
    const seed = getCurrentTrack() || state.queue[state.queue.length - 1] || state.library.history[0];
    const excludeIds = Array.from(
      new Set([
        ...state.queue.map((t) => t.id),
        ...state.library.history.slice(0, 25).map((t) => t.id),
      ])
    );

    const tracks = await invoke("get_radio_tracks", {
      seedTitle: seed?.title || "",
      seedArtist: seed?.artist || "",
      profile: state.config.profile,
      excludeIds,
    });

    if (Array.isArray(tracks) && tracks.length > 0) {
      state.queue.push(...tracks);
      renderQueueDrawer();
      return tracks.length;
    }
    return 0;
  } catch {
    return 0;
  } finally {
    state.isFetchingRadio = false;
  }
}

async function playNext(autoAdvance = false) {
  let nextIdx = getNextIndex(autoAdvance);
  if (nextIdx === -1 && state.config.autoplay_radio) {
    showToast("Radio automática: buscando temas similares...");
    const added = await fetchAndAppendRadioTracks();
    if (added > 0) {
      nextIdx = state.queueIndex + 1;
    }
  }

  if (nextIdx === -1 || nextIdx >= state.queue.length) {
    state.isPlaying = false;
    updatePlayerBarUI();
    return;
  }
  playQueueIndex(nextIdx);
}

function playPrev() {
  const audio = dom["audio-player"];
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  if (state.queue.length === 0) return;
  const prevIdx = state.queueIndex > 0 ? state.queueIndex - 1 : state.queue.length - 1;
  playQueueIndex(prevIdx);
}

function maybePreloadNextTrack() {
  const current = getCurrentTrack();
  if (!current) return;
  const trackKey = `${state.queueIndex}:${current.id}`;
  if (state.preloadedForTrackKey === trackKey) return;

  const audio = dom["audio-player"];
  const threshold = audio.duration && audio.duration < 15 ? 3 : 10;
  if (audio.currentTime < threshold) return;

  state.preloadedForTrackKey = trackKey;
  const nextIdx = getNextIndex(true);
  if (nextIdx >= 0 && nextIdx < state.queue.length) {
    const nextTrack = state.queue[nextIdx];
    if (nextTrack && nextTrack.id !== current.id) {
      ensureTrackResolved(nextTrack)
        .then((videoId) => {
          if (videoId) return invoke("preload_track", { videoId });
        })
        .catch(() => {});
    }
  } else if (state.config.autoplay_radio && state.repeatMode === "off") {
    // End of queue reached: pre-fetch similar Radio tracks in background and preload the first one
    fetchAndAppendRadioTracks()
      .then((added) => {
        if (added > 0) {
          const upcoming = state.queue[state.queueIndex + 1];
          if (upcoming) {
            return ensureTrackResolved(upcoming).then((videoId) => {
              if (videoId) return invoke("preload_track", { videoId });
            });
          }
        }
      })
      .catch(() => {});
  }
}

/* ---------------- SEARCH ---------------- */

let activeSearchToken = 0;

async function performSearch(query) {
  const trimmed = query.trim();
  state.searchQuery = trimmed;
  dom["search-clear-btn"].classList.toggle("hidden", trimmed.length === 0);

  if (!trimmed) {
    state.isSearching = false;
    state.searchResults = [];
    renderSearchView();
    return;
  }

  const token = ++activeSearchToken;
  state.isSearching = true;
  renderSearchView();

  try {
    const results = await invoke("search_tracks", { query: trimmed });
    if (token !== activeSearchToken) return;
    state.searchResults = Array.isArray(results) ? results : [];
    state.isSearching = false;
    renderSearchView();
  } catch (err) {
    if (token !== activeSearchToken) return;
    state.isSearching = false;
    state.searchResults = [];
    renderSearchView();
    showToast(`Error buscando: ${err}`, true);
  }
}

const debouncedSearch = debounce((val) => {
  performSearch(val);
}, 450);

/* ---------------- DISCORD RICH PRESENCE ---------------- */

function setDiscordStatusBadge(status) {
  const el = dom["discord-rpc-status"];
  if (!el || !status) return;
  el.textContent = status.message || "Sin configurar";
  el.classList.toggle("text-emerald-300", Boolean(status.connected));
  el.classList.toggle("border-emerald-500/40", Boolean(status.connected));
  el.classList.toggle("bg-emerald-500/15", Boolean(status.connected));
  el.classList.toggle("text-zinc-300", !status.connected);
  el.classList.toggle("border-white/10", !status.connected);
  el.classList.toggle("bg-white/5", !status.connected);
}

async function syncDiscordPresence(showFeedback = false) {
  if (!state.config.discord_rpc_enabled) {
    try {
      const st = await invoke("clear_discord_presence");
      setDiscordStatusBadge(st);
    } catch {}
    return;
  }

  const clientId = (state.config.discord_client_id || "").trim();
  if (!clientId) {
    const st = {
      connected: false,
      message: "Añade tu Discord Application ID para activar",
    };
    setDiscordStatusBadge(st);
    if (showFeedback) showToast(st.message, true);
    return;
  }

  const current = getCurrentTrack();
  const audio = dom["audio-player"];
  const payload = current
    ? {
        client_id: clientId,
        title: current.title,
        artist: current.artist,
        thumbnail: current.thumbnail || "",
        duration_secs:
          Number.isFinite(audio.duration) && audio.duration > 0
            ? Math.floor(audio.duration)
            : current.duration_secs || null,
        elapsed_secs: Number.isFinite(audio.currentTime)
          ? Math.floor(audio.currentTime)
          : 0,
        is_playing: state.isPlaying,
      }
    : {
        client_id: clientId,
        title: "Explorando música",
        artist: "SpotiRust",
        thumbnail: "",
        duration_secs: null,
        elapsed_secs: null,
        is_playing: false,
      };

  try {
    const st = await invoke("update_discord_presence", { payload });
    setDiscordStatusBadge(st);
    if (showFeedback) {
      showToast(st.message, !st.connected);
    }
  } catch (err) {
    setDiscordStatusBadge({ connected: false, message: String(err) });
    if (showFeedback) showToast(String(err), true);
  }
}

/* ---------------- IMMERSIVE AUDIO VISUALIZER ---------------- */

function updateImmersiveUI() {
  const current = getCurrentTrack();
  if (current) {
    dom["immersive-cover"].src = current.thumbnail;
    dom["immersive-cover"].classList.remove("hidden");
    dom["immersive-cover-placeholder"].classList.add("hidden");
    dom["immersive-bg-img"].style.backgroundImage = `url("${current.thumbnail.replace(/"/g, '\\"')}")`;
    dom["immersive-title"].textContent = current.title;
    dom["immersive-artist"].textContent = current.artist;

    const liked = isTrackLiked(current.id);
    dom["immersive-like-btn"].classList.toggle("accent-text", liked);
    dom["immersive-like-btn"].classList.toggle("text-zinc-300", !liked);
    dom["immersive-like-icon"].setAttribute("fill", liked ? "currentColor" : "none");
  } else {
    dom["immersive-cover"].classList.add("hidden");
    dom["immersive-cover-placeholder"].classList.remove("hidden");
    dom["immersive-bg-img"].style.backgroundImage = "";
    dom["immersive-title"].textContent = "Sin reproducción";
    dom["immersive-artist"].textContent = "Elige una canción para iniciar el visualizador";
  }

  dom["immersive-icon-play"].classList.toggle("hidden", state.isPlaying);
  dom["immersive-icon-pause"].classList.toggle("hidden", !state.isPlaying);
  dom["btn-toggle-immersive"].classList.toggle("accent-text", state.immersiveOpen);
  dom["btn-toggle-immersive"].classList.toggle("text-zinc-400", !state.immersiveOpen);
}

function resizeImmersiveCanvas() {
  const canvas = dom["immersive-canvas"];
  if (!canvas || !state.immersiveOpen) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function setVisualizerMode(mode) {
  state.visualizerMode = mode;
  document.querySelectorAll(".viz-mode-btn").forEach((btn) => {
    const active = btn.dataset.vizMode === mode;
    btn.classList.toggle("bg-white/15", active);
    btn.classList.toggle("text-white", active);
    btn.classList.toggle("border-white/20", active);
    btn.classList.toggle("bg-white/5", !active);
    btn.classList.toggle("text-zinc-300", !active);
    btn.classList.toggle("border-white/10", !active);
  });
}

function drawVisualizerFrame(ts) {
  if (!state.immersiveOpen) {
    state.vizRafId = null;
    return;
  }

  const canvas = dom["immersive-canvas"];
  const ctx = canvas.getContext("2d");
  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);

  const audio = dom["audio-player"];
  const accentHex = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#1DB954";
  const { r, g, b } = hexToRgb(accentHex);
  const t = ts * 0.001;
  const trackPhase = (audio.currentTime || 0) * 2.4;
  const volFactor = state.config.muted ? 0.12 : Math.max(0.25, state.config.volume);
  const energy = state.isPlaying ? volFactor : 0.08;

  // Compute smooth multi-harmonic frequency bins (64 bars)
  const bars = state.vizBars;
  const peaks = state.vizPeaks;
  const count = bars.length;
  let bassAvg = 0;

  for (let i = 0; i < count; i++) {
    const norm = i / (count - 1);
    const mirror = 1 - Math.abs(norm * 2 - 1); // Higher energy in center/low-mids
    const beat = state.isPlaying
      ? Math.pow(0.5 + 0.5 * Math.sin(trackPhase * 2.1 + t * 2.4), 2.2) * (1 - norm * 0.45)
      : 0.05;
    const harmonic =
      0.42 * Math.sin(t * 3.1 + i * 0.34 + trackPhase) +
      0.33 * Math.cos(t * 5.3 - i * 0.52 + trackPhase * 1.3) +
      0.25 * Math.sin(t * 8.2 + i * 0.87);
    const target = Math.max(0.03, Math.min(1, (0.22 + mirror * 0.42 + beat * 0.45 + harmonic * 0.28) * energy));

    bars[i] += (target - bars[i]) * (state.isPlaying ? 0.24 : 0.08);
    if (bars[i] > peaks[i]) {
      peaks[i] = bars[i];
    } else {
      peaks[i] = Math.max(0, peaks[i] - 0.009);
    }
    if (i < 12) bassAvg += bars[i];
  }
  bassAvg /= 12;

  // Subtle album cover pulse synchronized with bass
  if (dom["immersive-cover-shell"]) {
    const scale = state.isPlaying ? 1 + bassAvg * 0.045 : 1;
    dom["immersive-cover-shell"].style.transform = `scale(${scale.toFixed(4)})`;
    dom["immersive-cover-shell"].style.boxShadow = `0 25px 70px rgba(${r}, ${g}, ${b}, ${(0.22 + bassAvg * 0.35).toFixed(2)})`;
  }

  if (state.visualizerMode === "bars") {
    const usableW = Math.min(w * 0.86, 1180);
    const startX = (w - usableW) / 2;
    const gap = 4;
    const barW = Math.max(3, usableW / count - gap);
    const maxBarH = h * 0.32;
    const baseY = h - 18;

    const grad = ctx.createLinearGradient(0, baseY - maxBarH, 0, baseY);
    grad.addColorStop(0, `rgba(255, 255, 255, 0.92)`);
    grad.addColorStop(0.35, `rgba(${r}, ${g}, ${b}, 0.92)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.12)`);

    ctx.save();
    ctx.shadowColor = `rgba(${r}, ${g}, ${b}, 0.55)`;
    ctx.shadowBlur = 14;

    for (let i = 0; i < count; i++) {
      const x = startX + i * (barW + gap);
      const barH = Math.max(4, bars[i] * maxBarH);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, baseY - barH, barW, barH, [4, 4, 0, 0]);
      ctx.fill();

      // Floating peak cap
      const peakY = baseY - Math.max(6, peaks[i] * maxBarH) - 4;
      ctx.fillStyle = `rgba(255, 255, 255, 0.78)`;
      ctx.fillRect(x, peakY, barW, 2.5);
    }
    ctx.restore();
  } else if (state.visualizerMode === "wave") {
    const centerY = h * 0.56;
    const layers = 4;
    for (let l = 0; l < layers; l++) {
      ctx.save();
      ctx.beginPath();
      const amp = (36 + l * 22) * (0.35 + energy * 0.95);
      const freq = 0.0045 + l * 0.0018;
      const speed = t * (1.8 + l * 0.55) + trackPhase * 0.4;
      ctx.moveTo(0, centerY);
      for (let x = 0; x <= w; x += 8) {
        const binIdx = Math.min(count - 1, Math.floor((x / w) * count));
        const mod = 0.55 + bars[binIdx] * 1.1;
        const y =
          centerY +
          Math.sin(x * freq + speed) * amp * mod +
          Math.cos(x * freq * 1.7 - speed * 0.8) * (amp * 0.35);
        ctx.lineTo(x, y);
      }
      ctx.strokeStyle =
        l === 0
          ? `rgba(255, 255, 255, 0.72)`
          : `rgba(${r}, ${g}, ${b}, ${(0.62 - l * 0.13).toFixed(2)})`;
      ctx.lineWidth = l === 0 ? 2.5 : 3.5;
      ctx.shadowColor = `rgba(${r}, ${g}, ${b}, 0.7)`;
      ctx.shadowBlur = 18;
      ctx.stroke();
      ctx.restore();
    }
  } else if (state.visualizerMode === "orbital") {
    const cx = w / 2;
    const cy = h * 0.43;
    const baseRadius = Math.min(w, h) * 0.195;
    const rays = 72;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.shadowColor = `rgba(${r}, ${g}, ${b}, 0.75)`;
    ctx.shadowBlur = 16;

    for (let i = 0; i < rays; i++) {
      const angle = (i / rays) * Math.PI * 2 + t * 0.25;
      const bin = bars[i % count];
      const len = 12 + bin * Math.min(w, h) * 0.16;
      const x1 = Math.cos(angle) * baseRadius;
      const y1 = Math.sin(angle) * baseRadius;
      const x2 = Math.cos(angle) * (baseRadius + len);
      const y2 = Math.sin(angle) * (baseRadius + len);

      ctx.strokeStyle = i % 3 === 0 ? `rgba(255, 255, 255, 0.85)` : `rgba(${r}, ${g}, ${b}, 0.88)`;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  state.vizRafId = requestAnimationFrame(drawVisualizerFrame);
}

function openImmersiveMode() {
  state.immersiveOpen = true;
  dom["immersive-overlay"].classList.remove("hidden");
  updateImmersiveUI();
  resizeImmersiveCanvas();
  if (!state.vizRafId) {
    state.vizRafId = requestAnimationFrame(drawVisualizerFrame);
  }
}

function closeImmersiveMode() {
  state.immersiveOpen = false;
  dom["immersive-overlay"].classList.add("hidden");
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  if (state.vizRafId) {
    cancelAnimationFrame(state.vizRafId);
    state.vizRafId = null;
  }
  updateImmersiveUI();
}

function toggleImmersiveMode() {
  if (state.immersiveOpen) {
    closeImmersiveMode();
  } else {
    openImmersiveMode();
  }
}

/* ---------------- USER PROFILE & ONBOARDING MODAL ---------------- */

function getProfileInitial(name) {
  const trimmed = (name || "").trim();
  return trimmed ? trimmed[0].toUpperCase() : "S";
}

function renderProfileBadge() {
  const profile = state.config.profile || {};
  const name = (profile.name || "").trim();
  const initial = getProfileInitial(name);
  const avatarUrl = resolveBackgroundUrl(profile.avatar || "");

  dom["topbar-profile-name"].textContent = name || "Mi Perfil";
  dom["topbar-profile-initial"].textContent = initial;

  if (avatarUrl) {
    dom["topbar-profile-avatar"].src = avatarUrl;
    dom["topbar-profile-avatar"].classList.remove("hidden");
    dom["topbar-profile-initial"].classList.add("hidden");
  } else {
    dom["topbar-profile-avatar"].classList.add("hidden");
    dom["topbar-profile-initial"].classList.remove("hidden");
  }
}

function updateProfileAvatarPreview() {
  const name = dom["profile-name-input"].value;
  const rawAvatar = dom["profile-avatar-input"].value;
  const avatarUrl = resolveBackgroundUrl(rawAvatar);

  dom["profile-avatar-initial"].textContent = getProfileInitial(name);
  if (avatarUrl) {
    dom["profile-avatar-preview"].src = avatarUrl;
    dom["profile-avatar-preview"].classList.remove("hidden");
    dom["profile-avatar-initial"].classList.add("hidden");
  } else {
    dom["profile-avatar-preview"].classList.add("hidden");
    dom["profile-avatar-initial"].classList.remove("hidden");
  }
}

function renderProfileModalChips() {
  if (!state.profileDraft) return;
  const { favorite_genres: selectedGenres, favorite_artists: selectedArtists } = state.profileDraft;

  const allGenres = Array.from(new Set([...PRESET_GENRES, ...selectedGenres]));
  dom["profile-genres-count"].textContent = `${selectedGenres.length} ${selectedGenres.length === 1 ? "seleccionado" : "seleccionados"}`;
  dom["profile-genres-chips"].innerHTML = allGenres
    .map((g) => {
      const active = selectedGenres.some((x) => x.toLowerCase() === g.toLowerCase());
      return `
        <button
          type="button"
          data-genre-chip="${escapeHtml(g)}"
          class="px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
            active
              ? "accent-bg border-transparent shadow"
              : "bg-white/5 hover:bg-white/15 border-white/15 text-zinc-200"
          }"
        >
          ${escapeHtml(g)}
        </button>
      `;
    })
    .join("");

  dom["profile-genres-chips"].querySelectorAll("[data-genre-chip]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const g = btn.dataset.genreChip;
      const idx = state.profileDraft.favorite_genres.findIndex(
        (x) => x.toLowerCase() === g.toLowerCase()
      );
      if (idx >= 0) {
        state.profileDraft.favorite_genres.splice(idx, 1);
      } else {
        state.profileDraft.favorite_genres.push(g);
      }
      renderProfileModalChips();
    });
  });

  dom["profile-artists-count"].textContent = `${selectedArtists.length} / 5`;
  if (selectedArtists.length === 0) {
    dom["profile-artists-chips"].innerHTML = `<span class="text-xs text-zinc-500">Añade hasta 5 artistas favoritos para afinar tus recomendaciones.</span>`;
  } else {
    dom["profile-artists-chips"].innerHTML = selectedArtists
      .map(
        (a, idx) => `
          <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/15 text-xs font-semibold text-white">
            <span>${escapeHtml(a)}</span>
            <button type="button" data-remove-artist="${idx}" class="text-zinc-300 hover:text-red-300 cursor-pointer">×</button>
          </span>
        `
      )
      .join("");

    dom["profile-artists-chips"].querySelectorAll("[data-remove-artist]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.profileDraft.favorite_artists.splice(Number(btn.dataset.removeArtist), 1);
        renderProfileModalChips();
      });
    });
  }
}

function addCustomGenreToDraft() {
  const input = dom["profile-custom-genre-input"];
  const val = input.value.trim();
  if (!val || !state.profileDraft) return;
  const exists = state.profileDraft.favorite_genres.some(
    (g) => g.toLowerCase() === val.toLowerCase()
  );
  if (!exists) {
    state.profileDraft.favorite_genres.push(val);
  }
  input.value = "";
  renderProfileModalChips();
}

function addArtistToDraft() {
  const input = dom["profile-artist-input"];
  const val = input.value.trim();
  if (!val || !state.profileDraft) return;
  if (state.profileDraft.favorite_artists.length >= 5) {
    showToast("Puedes elegir un máximo de 5 artistas favoritos", true);
    return;
  }
  const exists = state.profileDraft.favorite_artists.some(
    (a) => a.toLowerCase() === val.toLowerCase()
  );
  if (exists) {
    showToast("Ese artista ya está en tu lista");
    return;
  }
  state.profileDraft.favorite_artists.push(val);
  input.value = "";
  renderProfileModalChips();
}

function openProfileModal(isOnboarding = false) {
  state.isOnboardingModal = isOnboarding;
  const p = state.config.profile || {};
  state.profileDraft = {
    configured: Boolean(p.configured),
    name: p.name || "",
    avatar: p.avatar || "",
    favorite_genres: Array.isArray(p.favorite_genres) ? [...p.favorite_genres] : [],
    favorite_artists: Array.isArray(p.favorite_artists) ? [...p.favorite_artists] : [],
  };

  dom["modal-profile-title"].textContent = isOnboarding
    ? "Configura tu SpotiRust"
    : "Mi Perfil y Gustos";
  dom["modal-profile-subtitle"].textContent = isOnboarding
    ? "Cuéntanos tu nombre y gustos musicales para personalizar tu pantalla de Inicio."
    : "Edita tu nombre, avatar, géneros y hasta 5 artistas favoritos en cualquier momento.";
  dom["profile-cancel-btn"].textContent = isOnboarding ? "Omitir por ahora" : "Cancelar";

  dom["profile-name-input"].value = state.profileDraft.name;
  dom["profile-avatar-input"].value = state.profileDraft.avatar;
  dom["profile-custom-genre-input"].value = "";
  dom["profile-artist-input"].value = "";

  updateProfileAvatarPreview();
  renderProfileModalChips();
  dom["modal-profile"].classList.remove("hidden");
  setTimeout(() => dom["profile-name-input"].focus(), 30);
}

async function closeProfileModal(skippedOnboarding = false) {
  dom["modal-profile"].classList.add("hidden");
  if (skippedOnboarding && state.isOnboardingModal && !state.config.profile.configured) {
    state.config.profile.configured = true;
    try {
      await invoke("save_config", { config: state.config });
    } catch {}
    loadRecommendations(false);
  }
}

async function saveProfileModal() {
  if (!state.profileDraft) return;
  const pendingArtist = dom["profile-artist-input"].value.trim();
  if (pendingArtist && state.profileDraft.favorite_artists.length < 5) {
    const exists = state.profileDraft.favorite_artists.some(
      (a) => a.toLowerCase() === pendingArtist.toLowerCase()
    );
    if (!exists) state.profileDraft.favorite_artists.push(pendingArtist);
  }

  state.config.profile = {
    configured: true,
    name: dom["profile-name-input"].value.trim(),
    avatar: dom["profile-avatar-input"].value.trim(),
    favorite_genres: [...state.profileDraft.favorite_genres],
    favorite_artists: state.profileDraft.favorite_artists.slice(0, 5),
  };

  try {
    await invoke("save_config", { config: state.config });
  } catch (err) {
    showToast(`Error guardando perfil en config.json: ${err}`, true);
    return;
  }

  renderProfileBadge();
  dom["modal-profile"].classList.add("hidden");
  if (state.currentView === "home") {
    dom["home-greeting"].textContent = getGreeting();
  }
  showToast("Perfil y gustos guardados");
  loadRecommendations(false);
}

/* ---------------- MODALS (PLAYLISTS) ---------------- */

function openPlaylistModal(mode = "create") {
  state.playlistModalMode = mode;
  const titleEl = dom["modal-playlist-title"];
  const inputEl = dom["modal-playlist-input"];

  if (mode === "rename") {
    const pl = state.library.playlists.find((p) => p.id === state.activePlaylistId);
    titleEl.textContent = "Renombrar Playlist";
    inputEl.value = pl ? pl.name : "";
  } else {
    titleEl.textContent = "Crear nueva Playlist";
    inputEl.value = "";
  }

  dom["modal-playlist"].classList.remove("hidden");
  setTimeout(() => {
    inputEl.focus();
    inputEl.select();
  }, 20);
}

function closePlaylistModal() {
  dom["modal-playlist"].classList.add("hidden");
}

async function confirmPlaylistModal() {
  const name = dom["modal-playlist-input"].value.trim();
  if (!name) {
    showToast("Escribe un nombre para la playlist", true);
    return;
  }

  if (state.playlistModalMode === "rename") {
    const pl = state.library.playlists.find((p) => p.id === state.activePlaylistId);
    if (pl) {
      pl.name = name;
      await saveLibraryNow();
      renderSidebarPlaylists();
      renderPlaylistView();
      showToast("Playlist renombrada");
    }
  } else {
    const newPl = {
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name,
      created_at: Math.floor(Date.now() / 1000),
      tracks: [],
    };
    if (state.playlistModalMode === "create_and_add" && state.pendingTrackForPlaylist) {
      newPl.tracks.push({ ...state.pendingTrackForPlaylist });
      state.pendingTrackForPlaylist = null;
    }
    state.library.playlists.push(newPl);
    await saveLibraryNow();
    renderSidebarPlaylists();
    if (state.currentView === "home") renderHomeView();
    if (state.playlistModalMode === "create") {
      switchView("playlist", newPl.id);
    }
    showToast(`Playlist "${name}" creada`);
  }

  closePlaylistModal();
}

function openImportSpotifyModal() {
  dom["modal-spotify-url-input"].value = "";
  dom["modal-spotify-spinner"].classList.add("hidden");
  dom["modal-spotify-btn-text"].textContent = "Importar";
  dom["modal-spotify-confirm"].disabled = false;
  dom["modal-import-spotify"].classList.remove("hidden");
  setTimeout(() => dom["modal-spotify-url-input"].focus(), 20);
}

function closeImportSpotifyModal() {
  dom["modal-import-spotify"].classList.add("hidden");
}

async function confirmImportSpotifyModal() {
  const url = dom["modal-spotify-url-input"].value.trim();
  if (!url) {
    showToast("Pega una URL de playlist de Spotify", true);
    return;
  }

  dom["modal-spotify-spinner"].classList.remove("hidden");
  dom["modal-spotify-btn-text"].textContent = "Importando...";
  dom["modal-spotify-confirm"].disabled = true;

  try {
    const imported = await invoke("import_spotify_playlist", { url });
    const newPl = {
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: imported.name || "Playlist de Spotify",
      created_at: Math.floor(Date.now() / 1000),
      tracks: Array.isArray(imported.tracks) ? imported.tracks : [],
    };
    state.library.playlists.push(newPl);
    await saveLibraryNow();
    renderSidebarPlaylists();
    closeImportSpotifyModal();
    switchView("playlist", newPl.id);
    showToast(`Importada "${newPl.name}" (${newPl.tracks.length} canciones)`);
  } catch (err) {
    showToast(`Error importando: ${err}`, true);
  } finally {
    dom["modal-spotify-spinner"].classList.add("hidden");
    dom["modal-spotify-btn-text"].textContent = "Importar";
    dom["modal-spotify-confirm"].disabled = false;
  }
}

function openAddToPlaylistModal(track) {
  if (!track) return;
  state.pendingTrackForPlaylist = { ...track };

  dom["modal-add-track-preview"].innerHTML = `
    <img src="${escapeHtml(track.thumbnail)}" alt="" class="w-11 h-11 rounded object-cover shrink-0" />
    <div class="min-w-0 flex-1">
      <div class="text-sm font-bold truncate">${escapeHtml(track.title)}</div>
      <div class="text-xs text-zinc-400 truncate">${escapeHtml(track.artist)}</div>
    </div>
  `;

  const listEl = dom["modal-add-playlist-list"];
  if (state.library.playlists.length === 0) {
    listEl.innerHTML = `<div class="text-xs text-zinc-400 text-center py-3">Aún no tienes playlists creadas.</div>`;
  } else {
    listEl.innerHTML = state.library.playlists
      .map((pl) => {
        const exists = pl.tracks.some((t) => t.id === track.id);
        return `
          <button data-target-pl="${escapeHtml(pl.id)}" class="w-full flex items-center justify-between px-3 py-2.5 rounded-lg bg-white/5 hover:bg-white/15 transition text-left cursor-pointer">
            <div class="min-w-0">
              <div class="text-sm font-semibold truncate">${escapeHtml(pl.name)}</div>
              <div class="text-xs text-zinc-400">${pl.tracks.length} canciones</div>
            </div>
            <span class="text-xs font-semibold ${exists ? "accent-text" : "text-zinc-300"}">
              ${exists ? "Ya añadida" : "+ Añadir"}
            </span>
          </button>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-target-pl]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const pl = state.library.playlists.find((p) => p.id === btn.dataset.targetPl);
        if (!pl) return;
        if (pl.tracks.some((t) => t.id === track.id)) {
          showToast(`Ya está en "${pl.name}"`);
        } else {
          pl.tracks.push({ ...track });
          await saveLibraryNow();
          renderSidebarPlaylists();
          if (state.currentView === "playlist" && state.activePlaylistId === pl.id) {
            renderPlaylistView();
          }
          showToast(`Añadida a "${pl.name}"`);
        }
        closeAddToPlaylistModal();
      });
    });
  }

  dom["modal-add-to-playlist"].classList.remove("hidden");
}

function closeAddToPlaylistModal() {
  dom["modal-add-to-playlist"].classList.add("hidden");
}

/* ---------------- EVENT WIRING ---------------- */

function setupEvents() {
  // Navigation
  dom["nav-home"].addEventListener("click", () => switchView("home"));
  dom["nav-search"].addEventListener("click", () => switchView("search"));
  dom["nav-customize"].addEventListener("click", () => switchView("customize"));
  dom["topbar-customize-btn"].addEventListener("click", () => switchView("customize"));
  dom["topbar-profile-btn"].addEventListener("click", () => openProfileModal(false));
  dom["btn-refresh-recs"].addEventListener("click", () => loadRecommendations(true));
  dom["home-go-search"].addEventListener("click", () => switchView("search"));

  // Profile modal
  dom["modal-profile-close"].addEventListener("click", () => closeProfileModal(true));
  dom["profile-cancel-btn"].addEventListener("click", () => closeProfileModal(true));
  dom["profile-save-btn"].addEventListener("click", saveProfileModal);
  dom["profile-name-input"].addEventListener("input", updateProfileAvatarPreview);
  dom["profile-avatar-input"].addEventListener("input", updateProfileAvatarPreview);
  dom["profile-pick-avatar-btn"].addEventListener("click", async () => {
    try {
      const selected = await invoke("pick_background_image");
      if (selected) {
        dom["profile-avatar-input"].value = selected;
        updateProfileAvatarPreview();
      }
    } catch (err) {
      showToast(`No se pudo elegir imagen: ${err}`, true);
    }
  });
  dom["profile-clear-avatar-btn"].addEventListener("click", () => {
    dom["profile-avatar-input"].value = "";
    updateProfileAvatarPreview();
  });
  dom["profile-add-genre-btn"].addEventListener("click", addCustomGenreToDraft);
  dom["profile-custom-genre-input"].addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addCustomGenreToDraft();
    }
  });
  dom["profile-add-artist-btn"].addEventListener("click", addArtistToDraft);
  dom["profile-artist-input"].addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addArtistToDraft();
    }
  });

  // Search
  dom["search-input"].addEventListener("input", (e) => {
    debouncedSearch(e.target.value);
  });
  dom["search-input"].addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      performSearch(e.target.value);
    }
  });
  dom["search-clear-btn"].addEventListener("click", () => {
    dom["search-input"].value = "";
    performSearch("");
    dom["search-input"].focus();
  });

  // Playlists
  dom["btn-new-playlist"].addEventListener("click", () => openPlaylistModal("create"));
  dom["btn-import-spotify"].addEventListener("click", openImportSpotifyModal);
  dom["modal-spotify-cancel"].addEventListener("click", closeImportSpotifyModal);
  dom["modal-spotify-confirm"].addEventListener("click", confirmImportSpotifyModal);
  dom["modal-spotify-url-input"].addEventListener("keydown", (e) => {
    if (e.key === "Enter") confirmImportSpotifyModal();
    if (e.key === "Escape") closeImportSpotifyModal();
  });
  dom["modal-playlist-cancel"].addEventListener("click", closePlaylistModal);
  dom["modal-playlist-confirm"].addEventListener("click", confirmPlaylistModal);
  dom["modal-playlist-input"].addEventListener("keydown", (e) => {
    if (e.key === "Enter") confirmPlaylistModal();
    if (e.key === "Escape") closePlaylistModal();
  });

  dom["modal-add-close"].addEventListener("click", closeAddToPlaylistModal);
  dom["modal-add-create-new"].addEventListener("click", () => {
    closeAddToPlaylistModal();
    openPlaylistModal("create_and_add");
  });

  dom["playlist-play-btn"].addEventListener("click", () => {
    const pl = state.library.playlists.find((p) => p.id === state.activePlaylistId);
    if (pl && pl.tracks.length > 0) {
      playListFromIndex(pl.tracks, 0, false);
    } else {
      showToast("La playlist está vacía");
    }
  });

  dom["playlist-shuffle-btn"].addEventListener("click", () => {
    const pl = state.library.playlists.find((p) => p.id === state.activePlaylistId);
    if (pl && pl.tracks.length > 0) {
      playListFromIndex(pl.tracks, 0, true);
    } else {
      showToast("La playlist está vacía");
    }
  });

  dom["playlist-rename-btn"].addEventListener("click", () => openPlaylistModal("rename"));
  dom["playlist-delete-btn"].addEventListener("click", async () => {
    const idx = state.library.playlists.findIndex((p) => p.id === state.activePlaylistId);
    if (idx === -1) return;
    const removed = state.library.playlists.splice(idx, 1)[0];
    await saveLibraryNow();
    showToast(`Playlist "${removed.name}" eliminada`);
    switchView("home");
  });

  // Queue drawer
  dom["btn-toggle-queue"].addEventListener("click", () => {
    const isHidden = dom["queue-drawer"].classList.toggle("hidden");
    dom["btn-toggle-queue"].classList.toggle("accent-text", !isHidden);
    dom["btn-toggle-queue"].classList.toggle("text-zinc-400", isHidden);
  });
  dom["queue-close-btn"].addEventListener("click", () => {
    dom["queue-drawer"].classList.add("hidden");
    dom["btn-toggle-queue"].classList.remove("accent-text");
    dom["btn-toggle-queue"].classList.add("text-zinc-400");
  });
  dom["queue-clear-btn"].addEventListener("click", () => {
    const current = getCurrentTrack();
    state.queue = current ? [current] : [];
    state.queueIndex = current ? 0 : -1;
    renderQueueDrawer();
  });

  // Playback controls
  dom["btn-play-pause"].addEventListener("click", togglePlayPause);
  dom["btn-next"].addEventListener("click", () => playNext(false));
  dom["btn-prev"].addEventListener("click", playPrev);
  dom["btn-shuffle"].addEventListener("click", () => {
    state.shuffle = !state.shuffle;
    updatePlayerBarUI();
  });
  dom["btn-repeat"].addEventListener("click", () => {
    const order = ["off", "all", "one"];
    const next = order[(order.indexOf(state.repeatMode) + 1) % order.length];
    state.repeatMode = next;
    const labels = {
      off: "Repetir (Desactivado)",
      all: "Repetir cola",
      one: "Repetir canción actual",
    };
    dom["btn-repeat"].title = labels[next];
    updatePlayerBarUI();
  });

  // Audio events
  const audio = dom["audio-player"];
  audio.addEventListener("play", () => {
    state.isPlaying = true;
    updatePlayerBarUI();
    syncDiscordPresence(false);
  });
  audio.addEventListener("pause", () => {
    state.isPlaying = false;
    updatePlayerBarUI();
    syncDiscordPresence(false);
  });
  audio.addEventListener("loadedmetadata", () => {
    const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
    dom["seek-slider"].max = dur || 100;
    dom["time-total"].textContent = formatSeconds(dur);
    dom["immersive-seek-slider"].max = dur || 100;
    dom["immersive-time-total"].textContent = formatSeconds(dur);
  });
  audio.addEventListener("timeupdate", () => {
    if (!state.isSeeking) {
      const cur = audio.currentTime || 0;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const curFmt = formatSeconds(cur);
      const totFmt = dur > 0 ? formatSeconds(dur) : (getCurrentTrack()?.duration || "00:00");
      dom["time-current"].textContent = curFmt;
      dom["time-total"].textContent = totFmt;
      dom["immersive-time-current"].textContent = curFmt;
      dom["immersive-time-total"].textContent = totFmt;
      if (dur > 0) {
        dom["seek-slider"].max = dur;
        dom["seek-slider"].value = cur;
        updateSliderFill(dom["seek-slider"], (cur / dur) * 100);
        dom["immersive-seek-slider"].max = dur;
        dom["immersive-seek-slider"].value = cur;
        updateSliderFill(dom["immersive-seek-slider"], (cur / dur) * 100);
      }
    }
    maybePreloadNextTrack();
  });
  audio.addEventListener("ended", () => {
    if (state.repeatMode === "one") {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    } else {
      playNext(true);
    }
  });
  audio.addEventListener("error", () => {
    if (!audio.src) return;
    state.isResolvingStream = false;
    state.isPlaying = false;
    updatePlayerBarUI();
    showToast("Error en el stream de audio. Intenta reproducir otra vez.", true);
  });

  // Interactive seek bar (exact second seek)
  const bindSeekSlider = (sliderEl, timeLabelEl) => {
    sliderEl.addEventListener("input", (e) => {
      state.isSeeking = true;
      const val = Number(e.target.value);
      const max = Number(sliderEl.max) || 100;
      timeLabelEl.textContent = formatSeconds(val);
      updateSliderFill(sliderEl, (val / max) * 100);
    });
    sliderEl.addEventListener("change", (e) => {
      const val = Number(e.target.value);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = Math.max(0, Math.min(audio.duration, val));
      }
      state.isSeeking = false;
      syncDiscordPresence(false);
    });
  };
  bindSeekSlider(dom["seek-slider"], dom["time-current"]);
  bindSeekSlider(dom["immersive-seek-slider"], dom["immersive-time-current"]);

  // Immersive Visualizer events
  dom["btn-toggle-immersive"].addEventListener("click", toggleImmersiveMode);
  dom["player-cover-wrap"].addEventListener("click", openImmersiveMode);
  dom["immersive-close-btn"].addEventListener("click", closeImmersiveMode);
  dom["immersive-fullscreen-btn"].addEventListener("click", () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      dom["immersive-overlay"].requestFullscreen?.().catch(() => {});
    }
  });
  dom["immersive-play-pause"].addEventListener("click", togglePlayPause);
  dom["immersive-next-btn"].addEventListener("click", () => playNext(false));
  dom["immersive-prev-btn"].addEventListener("click", playPrev);
  dom["immersive-like-btn"].addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) toggleLikeTrack(cur);
  });
  document.querySelectorAll(".viz-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setVisualizerMode(btn.dataset.vizMode));
  });
  window.addEventListener("resize", resizeImmersiveCanvas);

  // Discord Rich Presence settings
  dom["discord-rpc-toggle"].addEventListener("change", (e) => {
    state.config.discord_rpc_enabled = e.target.checked;
    persistConfigDebounced();
    syncDiscordPresence(true);
  });
  dom["discord-client-id-input"].addEventListener("input", (e) => {
    state.config.discord_client_id = e.target.value.trim();
    persistConfigDebounced();
  });
  dom["discord-rpc-test-btn"].addEventListener("click", () => {
    state.config.discord_client_id = dom["discord-client-id-input"].value.trim();
    state.config.discord_rpc_enabled = true;
    dom["discord-rpc-toggle"].checked = true;
    persistConfigDebounced();
    syncDiscordPresence(true);
  });

  // Volume & Mute
  dom["volume-slider"].addEventListener("input", (e) => {
    const v = Math.max(0, Math.min(1, Number(e.target.value) / 100));
    state.config.volume = v;
    state.config.muted = v === 0;
    updatePlayerBarUI();
    persistConfigDebounced();
  });
  dom["btn-mute"].addEventListener("click", () => {
    state.config.muted = !state.config.muted;
    if (!state.config.muted && state.config.volume === 0) {
      state.config.volume = 0.5;
    }
    updatePlayerBarUI();
    persistConfigDebounced();
  });

  dom["player-like-btn"].addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) toggleLikeTrack(cur);
  });

  dom["player-add-playlist-btn"].addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) openAddToPlaylistModal(cur);
  });

  dom["btn-toggle-radio"].addEventListener("click", () => {
    state.config.autoplay_radio = !state.config.autoplay_radio;
    updatePlayerBarUI();
    persistConfigDebounced();
    showToast(
      state.config.autoplay_radio
        ? "Radio automática activada"
        : "Radio automática desactivada"
    );
  });

  // Live Customization controls
  dom["accent-color-picker"].addEventListener("input", (e) => {
    state.config.theme_preset = "custom";
    state.config.accent_color = e.target.value;
    applyThemeConfig(state.config);
    persistConfigDebounced();
  });

  dom["bg-image-input"].addEventListener("input", (e) => {
    state.config.bg_image = e.target.value;
    applyThemeConfig(state.config);
    persistConfigDebounced();
  });

  dom["bg-pick-file-btn"].addEventListener("click", async () => {
    try {
      const selected = await invoke("pick_background_image");
      if (selected) {
        state.config.bg_image = selected;
        applyThemeConfig(state.config);
        persistConfigDebounced();
      }
    } catch (err) {
      showToast(`No se pudo abrir el selector: ${err}`, true);
    }
  });

  dom["bg-clear-btn"].addEventListener("click", () => {
    state.config.bg_image = "";
    applyThemeConfig(state.config);
    persistConfigDebounced();
  });

  dom["bg-opacity-slider"].addEventListener("input", (e) => {
    state.config.bg_opacity = Number(e.target.value) / 100;
    applyThemeConfig(state.config);
    persistConfigDebounced();
  });

  dom["bg-blur-slider"].addEventListener("input", (e) => {
    state.config.bg_blur = Number(e.target.value);
    applyThemeConfig(state.config);
    persistConfigDebounced();
  });

  // Global keyboard shortcuts (Space = Play/Pause, Left/Right = -5s/+5s)
  document.addEventListener("keydown", (e) => {
    const active = document.activeElement;
    const tag = active ? active.tagName.toUpperCase() : "";
    const isTyping =
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      Boolean(active && active.isContentEditable);

    if (isTyping) return;

    if (e.code === "Space") {
      e.preventDefault();
      togglePlayPause();
    } else if (e.code === "KeyF") {
      e.preventDefault();
      toggleImmersiveMode();
    } else if (e.code === "Escape" && state.immersiveOpen) {
      e.preventDefault();
      closeImmersiveMode();
    } else if (e.code === "ArrowLeft") {
      if (getCurrentTrack() && Number.isFinite(audio.duration)) {
        e.preventDefault();
        audio.currentTime = Math.max(0, audio.currentTime - 5);
        syncDiscordPresence(false);
      }
    } else if (e.code === "ArrowRight") {
      if (getCurrentTrack() && Number.isFinite(audio.duration)) {
        e.preventDefault();
        audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
        syncDiscordPresence(false);
      }
    }
  });
}

/* ---------------- BOOTSTRAP ---------------- */

async function init() {
  cacheDom();
  setupEvents();

  try {
    const [cfg, lib] = await Promise.all([
      invoke("load_config"),
      invoke("load_library"),
    ]);
    if (cfg) {
      state.config = {
        ...state.config,
        ...cfg,
        profile: {
          ...state.config.profile,
          ...(cfg.profile || {}),
        },
      };
    }
    if (lib) {
      state.library = {
        playlists: Array.isArray(lib.playlists) ? lib.playlists : [],
        history: Array.isArray(lib.history) ? lib.history : [],
        recommendations_cache: lib.recommendations_cache || null,
      };
      if (Array.isArray(lib.recommendations_cache?.sections)) {
        state.recommendations = lib.recommendations_cache.sections;
      }
    }
  } catch (err) {
    showToast(`Error cargando datos locales: ${err}`, true);
  }

  applyThemeConfig(state.config);
  renderProfileBadge();
  updatePlayerBarUI();
  switchView("home");

  if (!state.config.profile?.configured) {
    openProfileModal(true);
  } else {
    loadRecommendations(false);
  }
}

window.addEventListener("DOMContentLoaded", init);
