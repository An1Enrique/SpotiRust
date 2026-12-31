import {
  debounce,
  dom,
  escapeHtml,
  hexToRgb,
  invoke,
  LIKED_PLAYLIST_ID,
  openConfirmModal,
  saveLibraryNow,
  showToast,
  state,
} from "./state.js";
import {
  enqueueTrack,
  enqueueTrackNext,
  getCurrentTrack,
  isTrackLiked,
  playListFromIndex,
  preloadTrackQuietly,
  toggleLikeTrack,
} from "./audio.js";

const navHooks = {
  switchView: () => {},
  openProfileModal: () => {},
};

export function registerPlaylistNavHooks(partial) {
  Object.assign(navHooks, partial);
}

/* ---------------- COVER MOSAIC & COLOR EXTRACTION ---------------- */

export function renderPlaylistCoverHtml(pl, sizeClasses = "w-full h-full") {
  if (pl && pl.id === LIKED_PLAYLIST_ID) {
    return `
      <div class="${sizeClasses} bg-gradient-to-br from-[#E60012] via-[#8b1038] to-[#12081e] flex items-center justify-center text-white">
        <svg class="w-1/2 h-1/2 drop-shadow" viewBox="0 0 24 24" fill="currentColor">
          <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>
        </svg>
      </div>
    `;
  }
  return renderCoverHtml(pl?.tracks, sizeClasses);
}

export function renderCoverHtml(tracks, sizeClasses = "w-full h-full") {
  const withThumb = (tracks || []).filter((t) => t.thumbnail);
  if (withThumb.length === 0) {
    return `
      <div class="${sizeClasses} bg-zinc-800/90 flex items-center justify-center text-zinc-500">
        <svg class="w-1/2 h-1/2" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6Z"/>
        </svg>
      </div>
    `;
  }
  if (withThumb.length < 4) {
    return `<img src="${escapeHtml(withThumb[0].thumbnail)}" alt="" class="${sizeClasses} object-cover" loading="lazy" />`;
  }
  return `
    <div class="${sizeClasses} grid grid-cols-2 grid-rows-2">
      ${withThumb
        .slice(0, 4)
        .map((t) => `<img src="${escapeHtml(t.thumbnail)}" alt="" class="w-full h-full object-cover" loading="lazy" />`)
        .join("")}
    </div>
  `;
}

function updatePlaylistGradientFromTrack(track) {
  const root = document.documentElement;
  const fallback = hexToRgb(state.config.accent_color || "#E60012");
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
      let r = 0,
        g = 0,
        b = 0,
        count = 0;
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

/* ---------------- SIDEBAR ---------------- */

export function renderSidebarPlaylists() {
  const container = dom["sidebar-playlists"];
  if (!container) return;

  if (state.library.playlists.length === 0) {
    container.innerHTML = `
      <div class="px-3 py-6 text-center text-xs text-zinc-500">
        Aún no tienes playlists.<br/>Pulsa <strong>+ Crear</strong> para empezar.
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
            active ? "persona-pl-active bg-white/15 text-white" : "hover:bg-white/10 text-zinc-300"
          }"
        >
          <div class="w-11 h-11 rounded-md overflow-hidden shrink-0 bg-zinc-800">
            ${renderPlaylistCoverHtml(pl)}
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-sm font-semibold truncate">${escapeHtml(pl.name)}</div>
            <div class="text-xs text-zinc-400 truncate">${
              pl.id === LIKED_PLAYLIST_ID ? "Fijada" : "Lista"
            } • ${pl.tracks.length} ${pl.tracks.length === 1 ? "canción" : "canciones"}</div>
          </div>
        </button>
      `;
    })
    .join("");

  container.querySelectorAll(".sidebar-pl-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.playlistFilterQuery = "";
      state.playlistRenderLimit = 80;
      navHooks.switchView("playlist", btn.dataset.plId);
    });
  });
}

/* ---------------- TRACK CARDS ---------------- */

export function getGreeting() {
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
        ${
          track.thumbnail
            ? `<img src="${escapeHtml(track.thumbnail)}" alt="${escapeHtml(track.title)}" class="w-full h-full object-cover group-hover:scale-105 transition duration-300" loading="lazy" />`
            : `<div class="w-full h-full flex items-center justify-center text-zinc-600"><svg class="w-10 h-10" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6Z"/></svg></div>`
        }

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
            title="Añadir a una playlist"
            class="w-8 h-8 rounded-full bg-black/75 hover:bg-black text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition shadow-md cursor-pointer"
          >
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
              <path d="M12 5v14M5 12h14" stroke-linecap="round"/>
            </svg>
          </button>
        </div>

        <!-- Top-left Queue buttons -->
        <div class="absolute top-2 left-2 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition">
          <button
            data-action="play-next"
            data-source="${sourceListKey}"
            data-idx="${idx}"
            title="Reproducir justo después de la canción actual"
            class="px-2 py-0.5 rounded-full bg-black/80 hover:bg-black text-[10px] font-semibold text-white shadow-md cursor-pointer"
          >
            ▶ Siguiente
          </button>
          <button
            data-action="add-queue"
            data-source="${sourceListKey}"
            data-idx="${idx}"
            title="Añadir al final de la cola"
            class="px-2 py-0.5 rounded-full bg-black/75 hover:bg-black text-[10px] font-semibold text-zinc-200 shadow-md cursor-pointer"
          >
            + Cola
          </button>
        </div>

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

function renderTrackRowHtml(track, sourceListKey, idx) {
  const isCurrent = getCurrentTrack()?.id === track.id;
  const liked = isTrackLiked(track.id);
  const sub = [track.artist, track.duration].filter(Boolean).join(" • ");
  const eqIndicator = isCurrent
    ? `<div class="eq-bars ${state.isPlaying ? "is-playing" : ""}" aria-hidden="true"><span></span><span></span><span></span></div>`
    : `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z"/></svg>`;
  return `
    <div class="aeri-track-row ${isCurrent ? "is-current" : ""}" style="--stagger:${Math.min(idx, 12)}" data-track-idx="${idx}" data-source="${sourceListKey}">
      <div class="aeri-track-thumb" data-action="play-card" data-source="${sourceListKey}" data-idx="${idx}">
        ${
          track.thumbnail
            ? `<img src="${escapeHtml(track.thumbnail)}" alt="${escapeHtml(track.title)}" loading="lazy" />`
            : `<div class="w-full h-full flex items-center justify-center text-zinc-600"><svg class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6Z"/></svg></div>`
        }
        <div class="aeri-track-play-overlay">
          ${eqIndicator}
        </div>
      </div>

      <div class="aeri-track-meta" data-action="play-card" data-source="${sourceListKey}" data-idx="${idx}">
        <div class="aeri-track-title" title="${escapeHtml(track.title)}">${escapeHtml(track.title)}</div>
        <div class="aeri-track-sub">${escapeHtml(sub)}</div>
      </div>

      <div class="aeri-row-actions">
        <button
          type="button"
          data-action="toggle-like"
          data-source="${sourceListKey}"
          data-idx="${idx}"
          title="${liked ? "Quitar de Tus Me Gusta" : "Guardar en Tus Me Gusta"}"
          class="aeri-icon-btn ${liked ? "liked" : ""}"
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="${liked ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2">
            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" stroke-linejoin="round"/>
          </svg>
        </button>

        <button
          type="button"
          data-action="more-menu"
          data-source="${sourceListKey}"
          data-idx="${idx}"
          title="Más opciones"
          class="aeri-icon-btn"
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/>
          </svg>
        </button>
      </div>
    </div>
  `;
}

function renderAeriCardHtml(track, sourceListKey, idx) {
  const isCurrent = getCurrentTrack()?.id === track.id;
  return `
    <div class="aeri-card ${isCurrent ? "is-current" : ""}" data-track-idx="${idx}" data-source="${sourceListKey}">
      <div class="aeri-card-art" data-action="play-card" data-source="${sourceListKey}" data-idx="${idx}">
        ${
          track.thumbnail
            ? `<img src="${escapeHtml(track.thumbnail)}" alt="${escapeHtml(track.title)}" loading="lazy" />`
            : `<div class="w-full h-full flex items-center justify-center text-zinc-600"><svg class="w-10 h-10" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6Z"/></svg></div>`
        }
        <button
          type="button"
          data-action="play-card"
          data-source="${sourceListKey}"
          data-idx="${idx}"
          title="Reproducir"
          class="aeri-card-play"
        >
          <svg class="w-4 h-4 ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z"/></svg>
        </button>
      </div>

      <div class="aeri-card-foot">
        <div class="min-w-0 flex-1" data-action="play-card" data-source="${sourceListKey}" data-idx="${idx}">
          <div class="text-sm font-semibold truncate ${isCurrent ? "accent-text" : "text-white"}" title="${escapeHtml(track.title)}">
            ${escapeHtml(track.title)}
          </div>
          <div class="text-xs text-zinc-400 truncate mt-0.5">${escapeHtml(track.artist)}</div>
        </div>
        <button
          type="button"
          data-action="more-menu"
          data-source="${sourceListKey}"
          data-idx="${idx}"
          title="Más opciones"
          class="aeri-icon-btn -mr-1.5 -mt-0.5"
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/>
          </svg>
        </button>
      </div>
    </div>
  `;
}

function bindTrackCardEvents(container, tracks) {
  container.querySelectorAll(".theme-card, .aeri-track-row, .aeri-card").forEach((card) => {
    const playBtn = card.querySelector("[data-action='play-card']");
    if (!playBtn) return;
    const idx = Number(playBtn.dataset.idx);
    let hoverTimer = null;
    card.addEventListener("mouseenter", () => {
      const tr = tracks[idx];
      if (!tr || !tr.id || tr.id.startsWith("sp:")) return;
      hoverTimer = setTimeout(() => preloadTrackQuietly(tr.id), 160);
    });
    card.addEventListener("mouseleave", () => {
      if (hoverTimer) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
    });
    card.addEventListener("contextmenu", (e) => {
      if (tracks[idx]) {
        e.preventDefault();
        openTrackContextMenu(tracks[idx], e.clientX, e.clientY);
      }
    });
  });

  container.querySelectorAll("[data-action='more-menu']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      const rect = btn.getBoundingClientRect();
      if (tracks[idx]) {
        openTrackContextMenu(tracks[idx], rect.left - 180, rect.bottom + 6);
      }
    });
  });

  container.querySelectorAll("[data-action='play-card']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      playListFromIndex(tracks, Number(btn.dataset.idx));
    });
  });

  container.querySelectorAll("[data-action='toggle-like']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleLikeTrack(tracks[Number(btn.dataset.idx)]);
    });
  });

  container.querySelectorAll("[data-action='add-playlist']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openAddToPlaylistModal(tracks[Number(btn.dataset.idx)]);
    });
  });

  container.querySelectorAll("[data-action='add-queue']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      enqueueTrack(tracks[Number(btn.dataset.idx)]);
    });
  });

  container.querySelectorAll("[data-action='play-next']").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      enqueueTrackNext(tracks[Number(btn.dataset.idx)]);
    });
  });
}

/* ---------------- HOME & RECOMMENDATIONS ---------------- */

export function renderRecommendationsShelves() {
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
          <div class="text-xs text-zinc-400 mt-0.5">Elige tus géneros y artistas favoritos en Mi Perfil y VelvetBeat preparará selecciones para ti.</div>
        </div>
        <button id="home-open-profile-cta" class="px-4 py-2 rounded-full accent-bg text-xs font-bold cursor-pointer">Configurar gustos</button>
      </div>
    `;
    document
      .getElementById("home-open-profile-cta")
      ?.addEventListener("click", () => navHooks.openProfileModal(false));
    return;
  }

  container.innerHTML = state.recommendations
    .slice(0, 3)
    .map(
      (section, sIdx) => `
        <div class="space-y-3" data-rec-section="${sIdx}">
          <div class="aeri-section-head">
            <div class="min-w-0">
              <h2 class="text-xl font-bold tracking-tight truncate">${escapeHtml(section.title)}</h2>
              <p class="text-xs text-zinc-400 mt-1 truncate">${escapeHtml(section.subtitle)}</p>
            </div>
            <button type="button" data-play-all-section="${sIdx}" class="aeri-play-all-btn">Reproducir todo</button>
          </div>
          <div class="rec-shelf-grid aeri-rec-grid">
            ${section.tracks.slice(0, 6).map((t, i) => renderTrackRowHtml(t, `rec_${sIdx}`, i)).join("")}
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
      bindTrackCardEvents(grid, section.tracks);
    }
    el.querySelector("[data-play-all-section]")?.addEventListener("click", () => {
      if (section?.tracks?.length) {
        playListFromIndex(section.tracks, 0);
      }
    });
  });
}

export async function loadRecommendations(forceRefresh = false) {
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
      showToast(`No se pudieron actualizar las recomendaciones: ${err}`, true);
    }
  } finally {
    state.isLoadingRecs = false;
    if (state.currentView === "home") renderRecommendationsShelves();
  }
}

export function renderHomeView() {
  dom["home-greeting"].textContent = getGreeting();

  const plGrid = dom["home-playlists-grid"];
  if (state.library.playlists.length === 0) {
    plGrid.innerHTML = `
      <div class="col-span-full theme-card rounded-xl p-5 border border-white/10 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="font-bold text-sm">Crea o importa tu primera playlist</div>
          <div class="text-xs text-zinc-400 mt-0.5">Todas tus listas se guardan de forma portable junto a la aplicación.</div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button id="home-empty-import" class="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold cursor-pointer">Importar lista</button>
          <button id="home-empty-create-pl" class="px-4 py-2 rounded-full accent-bg text-xs font-bold cursor-pointer">+ Crear lista</button>
        </div>
      </div>
    `;
    document
      .getElementById("home-empty-create-pl")
      ?.addEventListener("click", () => openPlaylistModal("create"));
    document
      .getElementById("home-empty-import")
      ?.addEventListener("click", () => openImportPlaylistModal("spotify"));
  } else {
    plGrid.innerHTML = state.library.playlists
      .slice(0, 6)
      .map(
        (pl) => `
          <div data-pl-id="${escapeHtml(pl.id)}" class="home-pl-pill theme-card group flex items-center gap-3 rounded-lg overflow-hidden border border-white/5 cursor-pointer pr-3">
            <div class="w-16 h-16 shrink-0 bg-zinc-800">${renderPlaylistCoverHtml(pl)}</div>
            <div class="min-w-0 flex-1">
              <div class="font-bold text-sm truncate">${escapeHtml(pl.name)}</div>
              <div class="text-xs text-zinc-400">${pl.tracks.length} ${pl.tracks.length === 1 ? "canción" : "canciones"}</div>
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
      card.addEventListener("click", () => {
        state.playlistFilterQuery = "";
        state.playlistRenderLimit = 80;
        navHooks.switchView("playlist", card.dataset.plId);
      });
    });
    plGrid.querySelectorAll("[data-pl-play]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pl = state.library.playlists.find((x) => x.id === btn.dataset.plPlay);
        if (pl && pl.tracks.length > 0) {
          playListFromIndex(pl.tracks, 0);
        } else {
          showToast("Esta lista está vacía");
        }
      });
    });
  }

  renderRecommendationsShelves();

  const histGrid = dom["home-history-grid"];
  if (state.library.history.length === 0) {
    histGrid.innerHTML = `
      <div class="col-span-full theme-card rounded-xl p-8 text-center border border-white/10 space-y-2">
        <div class="text-sm font-semibold text-zinc-200">Aún no has escuchado ninguna canción</div>
        <div class="text-xs text-zinc-400">Busca cualquier canción o pega un enlace de YouTube y reprodúcelo al instante.</div>
      </div>
    `;
  } else {
    const recent = state.library.history.slice(0, 8);
    histGrid.innerHTML = recent.map((t, i) => renderAeriCardHtml(t, "history", i)).join("");
    bindTrackCardEvents(histGrid, recent);
  }
}

/* ---------------- SEARCH VIEW ---------------- */

let activeSearchToken = 0;

function recordRecentSearch(query) {
  const clean = query.trim();
  if (!clean || /^https?:\/\//i.test(clean)) return;
  const existing = Array.isArray(state.library.recent_searches)
    ? state.library.recent_searches
    : [];
  state.library.recent_searches = [
    clean,
    ...existing.filter((q) => q.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, 8);
  saveLibraryNow();
}

function renderRecentSearches() {
  const wrap = dom["search-recent-wrap"];
  const chips = dom["search-recent-chips"];
  if (!wrap || !chips) return;

  const recent = state.library.recent_searches || [];
  if (recent.length === 0) {
    wrap.classList.add("hidden");
    return;
  }

  wrap.classList.remove("hidden");
  chips.innerHTML = recent
    .map(
      (q) => `
        <button data-recent-q="${escapeHtml(q)}" class="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-xs text-zinc-200 transition cursor-pointer">
          ${escapeHtml(q)}
        </button>
      `
    )
    .join("");

  chips.querySelectorAll("[data-recent-q]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const q = btn.dataset.recentQ;
      dom["search-input"].value = q;
      performSearch(q);
    });
  });
}

async function openRemotePlaylist(plSummary, { autoPlay = false } = {}) {
  if (!plSummary?.id) return;
  showToast(`Cargando playlist "${plSummary.title}"...`, false, 2000);
  try {
    const imported = await invoke("fetch_remote_playlist", {
      playlistId: plSummary.id,
      fallbackTitle: plSummary.title,
      fallbackCover: plSummary.thumbnail || null,
    });
    const tracks = Array.isArray(imported?.tracks) ? imported.tracks : [];
    if (tracks.length === 0) {
      showToast("Esta playlist no tiene canciones disponibles.", true);
      return;
    }
    state.remotePreviewPlaylist = {
      id: "__remote_preview__",
      remote_id: plSummary.id,
      name: imported.name || plSummary.title,
      cover: imported.cover || plSummary.thumbnail || "",
      author: plSummary.author || "",
      tracks,
      is_remote: true,
    };
    state.playlistFilterQuery = "";
    state.playlistRenderLimit = 80;
    if (autoPlay) {
      playListFromIndex(tracks, 0, false);
    }
    navHooks.switchView("playlist", "__remote_preview__");
  } catch (err) {
    showToast(`No se pudo abrir la playlist: ${err}`, true);
  }
}

export function saveRemotePreviewToLibrary() {
  const remote = state.remotePreviewPlaylist;
  if (!remote || !remote.tracks?.length) return;
  const newPl = {
    id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: remote.name || "Playlist guardada",
    created_at: Math.floor(Date.now() / 1000),
    tracks: remote.tracks.map((t) => ({ ...t })),
    is_system: false,
  };
  state.library.playlists.push(newPl);
  state.remotePreviewPlaylist = null;
  saveLibraryNow();
  renderSidebarPlaylists();
  showToast(`Playlist "${newPl.name}" guardada en Tu Biblioteca`);
  navHooks.switchView("playlist", newPl.id);
}

function renderSearchPlaylistsShelf() {
  const wrap = dom["search-playlists-wrap"];
  const carousel = dom["search-playlists-carousel"];
  const badge = dom["search-playlists-badge"];
  if (!wrap || !carousel) return;

  const list = Array.isArray(state.searchPlaylists) ? state.searchPlaylists : [];
  if (state.isSearching || !state.searchQuery || list.length === 0) {
    wrap.classList.add("hidden");
    carousel.innerHTML = "";
    return;
  }

  wrap.classList.remove("hidden");
  if (badge) badge.textContent = `${list.length} playlists`;

  carousel.innerHTML = list
    .map(
      (pl, idx) => `
        <div class="aeri-card search-pl-card" data-search-pl-idx="${idx}">
          <div class="aeri-card-art">
            ${
              pl.thumbnail
                ? `<img src="${escapeHtml(pl.thumbnail)}" alt="${escapeHtml(pl.title)}" loading="lazy" />`
                : `<div class="w-full h-full flex items-center justify-center text-zinc-600"><svg class="w-10 h-10" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6Z"/></svg></div>`
            }
            <span class="absolute top-2 left-2 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-black/85 text-white border border-white/40" style="transform:skewX(-8deg)">Playlist</span>
            <button
              type="button"
              data-search-pl-play="${idx}"
              title="Reproducir playlist"
              class="aeri-card-play"
            >
              <svg class="w-4 h-4 ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z"/></svg>
            </button>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold text-white truncate" title="${escapeHtml(pl.title)}">${escapeHtml(pl.title)}</div>
            <div class="text-xs text-zinc-400 truncate mt-0.5">${escapeHtml(pl.subtitle || pl.author || "Playlist")}</div>
          </div>
        </div>
      `
    )
    .join("");

  carousel.querySelectorAll(".search-pl-card").forEach((card) => {
    const idx = Number(card.dataset.searchPlIdx);
    card.addEventListener("click", () => {
      if (list[idx]) openRemotePlaylist(list[idx], { autoPlay: false });
    });
  });

  carousel.querySelectorAll("[data-search-pl-play]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.searchPlPlay);
      if (list[idx]) openRemotePlaylist(list[idx], { autoPlay: true });
    });
  });
}

export function renderSearchView() {
  renderRecentSearches();
  renderSearchPlaylistsShelf();
  const grid = dom["search-results-grid"];
  if (state.isSearching) {
    grid.classList.remove("search-rows-mobile");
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
    grid.classList.remove("search-rows-mobile");
    dom["search-status-title"].textContent = "Buscar música";
    dom["search-count-badge"].textContent = "";
    grid.innerHTML = `
      <div class="col-span-full theme-card rounded-xl p-10 text-center border border-white/10 space-y-2">
        <div class="text-base font-bold">Escribe arriba para buscar canciones o artistas</div>
        <div class="text-xs text-zinc-400">También puedes pegar directamente un enlace de YouTube o YouTube Music para escucharlo al instante.</div>
      </div>
    `;
    return;
  }

  if (state.searchResults.length === 0) {
    grid.classList.remove("search-rows-mobile");
    dom["search-status-title"].textContent = `Sin resultados para "${state.searchQuery}"`;
    dom["search-count-badge"].textContent = "0 canciones";
    grid.innerHTML = `
      <div class="col-span-full theme-card rounded-xl p-8 text-center text-sm text-zinc-400">
        No se encontraron canciones. Prueba con otro nombre o artista.
      </div>
    `;
    return;
  }

  const displayTracks = state.searchResults.slice(0, 9);
  dom["search-status-title"].textContent = `Resultados para "${state.searchQuery}"`;
  dom["search-count-badge"].textContent = `${displayTracks.length} canciones`;
  const isMobile = window.innerWidth <= 768;
  grid.classList.toggle("search-rows-mobile", isMobile);
  grid.innerHTML = displayTracks
    .map((t, i) =>
      isMobile ? renderTrackRowHtml(t, "search", i) : renderTrackCardHtml(t, "search", i)
    )
    .join("");
  bindTrackCardEvents(grid, displayTracks);
}

export async function performSearch(query) {
  const trimmed = query.trim();
  state.searchQuery = trimmed;
  dom["search-clear-btn"].classList.toggle("hidden", trimmed.length === 0);

  if (!trimmed) {
    state.isSearching = false;
    state.searchResults = [];
    state.searchPlaylists = [];
    renderSearchView();
    return;
  }

  const token = ++activeSearchToken;
  state.isSearching = true;
  state.searchPlaylists = [];
  renderSearchView();

  try {
    const [tracksRes, playlistsRes] = await Promise.allSettled([
      invoke("search_tracks", { query: trimmed }),
      invoke("search_playlists", { query: trimmed }),
    ]);
    if (token !== activeSearchToken) return;

    if (tracksRes.status === "rejected" && playlistsRes.status === "rejected") {
      throw tracksRes.reason;
    }

    state.searchResults =
      tracksRes.status === "fulfilled" && Array.isArray(tracksRes.value) ? tracksRes.value : [];
    state.searchPlaylists =
      playlistsRes.status === "fulfilled" && Array.isArray(playlistsRes.value)
        ? playlistsRes.value
        : [];
    state.isSearching = false;

    if (state.searchResults.length > 0 || state.searchPlaylists.length > 0) {
      recordRecentSearch(trimmed);
    }
    renderSearchView();
  } catch (err) {
    if (token !== activeSearchToken) return;
    state.isSearching = false;
    state.searchResults = [];
    state.searchPlaylists = [];
    renderSearchView();
    showToast(`No se pudo realizar la búsqueda: ${err}`, true);
  }
}

export const debouncedSearch = debounce((val) => {
  performSearch(val);
}, 450);

/* ---------------- PLAYLIST VIEW (UNLIMITED TRACKS, FILTER & DRAG/DROP) ---------------- */

export function renderPlaylistView() {
  const isRemote = state.activePlaylistId === "__remote_preview__";
  const pl = isRemote
    ? state.remotePreviewPlaylist
    : state.library.playlists.find((p) => p.id === state.activePlaylistId);
  if (!pl) {
    navHooks.switchView("home");
    return;
  }

  const isLikedPl = pl.id === LIKED_PLAYLIST_ID || Boolean(pl.is_system);
  if (isRemote && pl.cover) {
    dom["playlist-cover-box"].innerHTML = `<img src="${escapeHtml(pl.cover)}" alt="" class="w-full h-full object-cover" />`;
  } else {
    dom["playlist-cover-box"].innerHTML = renderPlaylistCoverHtml(pl);
  }
  dom["playlist-title-heading"].textContent = pl.name;
  dom["playlist-save-remote-btn"]?.classList.toggle("hidden", !isRemote);
  dom["playlist-rename-btn"].classList.toggle("hidden", isLikedPl || isRemote);
  dom["playlist-delete-btn"].classList.toggle("hidden", isLikedPl || isRemote);

  if (dom["playlist-filter-input"] && document.activeElement !== dom["playlist-filter-input"]) {
    dom["playlist-filter-input"].value = state.playlistFilterQuery;
  }

  const totalSecs = pl.tracks.reduce((acc, t) => acc + (t.duration_secs || 0), 0);
  const hours = Math.floor(totalSecs / 3600);
  const minsTotal = Math.floor((totalSecs % 3600) / 60);
  const durLabel =
    totalSecs > 0
      ? hours > 0
        ? ` • ${hours} h ${minsTotal} min aprox.`
        : ` • ${minsTotal} min aprox.`
      : "";

  dom["playlist-meta-text"].textContent = `${pl.tracks.length} ${
    pl.tracks.length === 1 ? "canción" : "canciones"
  }${durLabel}`;

  if (isLikedPl) {
    document.documentElement.style.setProperty("--playlist-header-rgb", "99, 102, 241");
  } else {
    updatePlaylistGradientFromTrack(pl.tracks.find((t) => t.thumbnail) || pl.tracks[0]);
  }

  const tbody = dom["playlist-tracks-tbody"];
  const loadMoreWrap = dom["playlist-load-more-wrap"];
  const loadMoreBtn = dom["playlist-load-more-btn"];

  if (pl.tracks.length === 0) {
    if (loadMoreWrap) loadMoreWrap.classList.add("hidden");
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="py-12 text-center text-zinc-400 text-sm">
          Esta lista está vacía. Busca canciones y pulsa el botón <strong>+</strong> para añadirlas aquí.
        </td>
      </tr>
    `;
    return;
  }

  const filter = (state.playlistFilterQuery || "").trim().toLowerCase();
  const indexedTracks = pl.tracks
    .map((track, origIdx) => ({ track, origIdx }))
    .filter(
      ({ track }) =>
        !filter ||
        track.title.toLowerCase().includes(filter) ||
        track.artist.toLowerCase().includes(filter)
    );

  if (indexedTracks.length === 0) {
    if (loadMoreWrap) loadMoreWrap.classList.add("hidden");
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="py-10 text-center text-zinc-400 text-sm">
          No hay canciones en esta lista que coincidan con "${escapeHtml(state.playlistFilterQuery)}".
        </td>
      </tr>
    `;
    return;
  }

  const visibleSlice = indexedTracks.slice(0, state.playlistRenderLimit);
  const remaining = indexedTracks.length - visibleSlice.length;

  if (loadMoreWrap && loadMoreBtn) {
    loadMoreWrap.classList.toggle("hidden", remaining <= 0);
    if (remaining > 0) {
      loadMoreBtn.textContent = `Mostrar más canciones (quedan ${remaining})`;
    }
  }

  const currentId = getCurrentTrack()?.id;
  const allowDrag = !filter && !isRemote;

  tbody.innerHTML = visibleSlice
    .map(({ track: t, origIdx }) => {
      const isCurrent = currentId === t.id;
      const eqHtml = isCurrent
        ? `<div class="flex items-end justify-center gap-0.5 h-4 ${state.isPlaying ? "" : "paused"}">
             <span class="eq-bar"></span><span class="eq-bar"></span><span class="eq-bar"></span>
           </div>`
        : `<span class="group-hover:hidden text-zinc-400 font-mono text-xs">${origIdx + 1}</span>
           <svg class="hidden group-hover:inline-block w-4 h-4 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z"/></svg>`;

      const thumbHtml = t.thumbnail
        ? `<img src="${escapeHtml(t.thumbnail)}" alt="" class="w-10 h-10 rounded object-cover bg-zinc-800" loading="lazy" />`
        : `<div class="w-10 h-10 rounded bg-zinc-800 flex items-center justify-center text-zinc-500"><svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6Z"/></svg></div>`;

      return `
        <tr
          ${allowDrag ? 'draggable="true"' : ""}
          data-row-idx="${origIdx}"
          class="playlist-row group hover:bg-white/10 transition cursor-pointer ${isCurrent ? "bg-white/5" : ""}"
        >
          <td class="py-2.5 pl-3 pr-2 w-10 text-center">${eqHtml}</td>
          <td class="py-2.5 px-2 w-14">${thumbHtml}</td>
          <td class="py-2.5 px-2 min-w-0 max-w-xs">
            <div class="font-semibold truncate ${isCurrent ? "accent-text" : "text-white"}">${escapeHtml(t.title)}</div>
            <div class="text-xs text-zinc-400 truncate md:hidden">${escapeHtml(t.artist)}</div>
          </td>
          <td class="py-2.5 px-2 text-zinc-300 truncate max-w-[200px] hidden md:table-cell">${escapeHtml(t.artist)}</td>
          <td class="py-2.5 px-2 w-20 text-right font-mono text-xs text-zinc-400">${escapeHtml(t.duration)}</td>
          <td class="py-2.5 pl-2 pr-3 w-20 text-right">
            <div class="inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
              <button data-play-next-idx="${origIdx}" title="Reproducir a continuación" class="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M3 6h14M3 12h10M3 18h10" stroke-linecap="round"/>
                  <path d="m17 12 4 3-4 3v-6Z" fill="currentColor" stroke="none"/>
                </svg>
              </button>
              ${
                isRemote
                  ? ""
                  : `<button data-remove-idx="${origIdx}" title="Quitar de la lista" class="p-1.5 rounded-full text-zinc-400 hover:text-red-400 hover:bg-white/10 cursor-pointer">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>`
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  let dragFromIdx = null;
  tbody.querySelectorAll(".playlist-row").forEach((row) => {
    const idx = Number(row.dataset.rowIdx);
    row.addEventListener("click", () => {
      playListFromIndex(pl.tracks, idx);
    });
    row.addEventListener("contextmenu", (e) => {
      if (pl.tracks[idx]) {
        e.preventDefault();
        openTrackContextMenu(pl.tracks[idx], e.clientX, e.clientY);
      }
    });

    if (allowDrag) {
      row.addEventListener("dragstart", (e) => {
        dragFromIdx = idx;
        row.classList.add("dragging-row");
        e.dataTransfer.effectAllowed = "move";
      });
      row.addEventListener("dragend", () => {
        row.classList.remove("dragging-row");
        tbody.querySelectorAll(".drag-over-row").forEach((r) => r.classList.remove("drag-over-row"));
      });
      row.addEventListener("dragover", (e) => {
        e.preventDefault();
        row.classList.add("drag-over-row");
      });
      row.addEventListener("dragleave", () => {
        row.classList.remove("drag-over-row");
      });
      row.addEventListener("drop", async (e) => {
        e.preventDefault();
        row.classList.remove("drag-over-row");
        if (dragFromIdx === null || dragFromIdx === idx) return;
        const [moved] = pl.tracks.splice(dragFromIdx, 1);
        const target = dragFromIdx < idx ? idx - 1 : idx;
        pl.tracks.splice(target, 0, moved);
        dragFromIdx = null;
        await saveLibraryNow();
        renderPlaylistView();
      });
    }
  });

  tbody.querySelectorAll("[data-play-next-idx]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.playNextIdx);
      if (pl.tracks[idx]) enqueueTrackNext(pl.tracks[idx]);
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
      showToast("Canción quitada de la lista");
    });
  });
}

/* ---------------- PLAYLIST & IMPORT MODALS ---------------- */

export function openPlaylistModal(mode = "create") {
  state.playlistModalMode = mode;
  const titleEl = dom["modal-playlist-title"];
  const inputEl = dom["modal-playlist-input"];

  if (mode === "rename") {
    const pl = state.library.playlists.find((p) => p.id === state.activePlaylistId);
    titleEl.textContent = "Cambiar nombre a la lista";
    inputEl.value = pl ? pl.name : "";
  } else {
    titleEl.textContent = "Crear nueva playlist";
    inputEl.value = "";
  }

  dom["modal-playlist"].classList.remove("hidden");
  setTimeout(() => {
    inputEl.focus();
    inputEl.select();
  }, 20);
}

export function closePlaylistModal() {
  dom["modal-playlist"].classList.add("hidden");
}

export async function confirmPlaylistModal() {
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
      showToast("Nombre actualizado");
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
      navHooks.switchView("playlist", newPl.id);
    }
    showToast(`Playlist "${name}" creada`);
  }

  closePlaylistModal();
}

export function requestDeleteActivePlaylist() {
  const idx = state.library.playlists.findIndex((p) => p.id === state.activePlaylistId);
  if (idx === -1) return;
  const target = state.library.playlists[idx];
  if (target.id === LIKED_PLAYLIST_ID || target.is_system) return;

  openConfirmModal({
    title: `¿Eliminar "${target.name}"?`,
    message: `Esta lista tiene ${target.tracks.length} ${
      target.tracks.length === 1 ? "canción" : "canciones"
    }. Si la eliminas no podrás recuperarla.`,
    confirmLabel: "Sí, eliminar",
    onConfirm: async () => {
      const currentIdx = state.library.playlists.findIndex((p) => p.id === target.id);
      if (currentIdx === -1) return;
      state.library.playlists.splice(currentIdx, 1);
      await saveLibraryNow();
      renderSidebarPlaylists();
      showToast(`Playlist "${target.name}" eliminada`);
      navHooks.switchView("home");
    },
  });
}

/* ---------------- UNIFIED IMPORT MODAL (SPOTIFY / YOUTUBE / FILE >100) ---------------- */

export function setImportTab(tab) {
  state.importTab = tab;
  ["spotify", "youtube", "file"].forEach((t) => {
    dom[`import-tab-${t}`]?.classList.toggle("active", t === tab);
    dom[`import-panel-${t}`]?.classList.toggle("hidden", t !== tab);
  });
  dom["modal-import-confirm"]?.classList.toggle("hidden", tab === "file");
  if (tab === "spotify") setTimeout(() => dom["modal-spotify-url-input"]?.focus(), 20);
  if (tab === "youtube") setTimeout(() => dom["modal-youtube-url-input"]?.focus(), 20);
}

export function openImportPlaylistModal(defaultTab = "spotify") {
  dom["modal-spotify-url-input"].value = "";
  dom["modal-youtube-url-input"].value = "";
  dom["modal-import-spinner"].classList.add("hidden");
  dom["modal-import-btn-text"].textContent = "Importar lista";
  dom["modal-import-confirm"].disabled = false;
  dom["modal-import-playlist"].classList.remove("hidden");
  setImportTab(defaultTab);
}

export function closeImportPlaylistModal() {
  dom["modal-import-playlist"].classList.add("hidden");
}

async function saveImportedPlaylistResult(imported) {
  const newPl = {
    id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: imported.name || "Playlist importada",
    created_at: Math.floor(Date.now() / 1000),
    tracks: Array.isArray(imported.tracks) ? imported.tracks : [],
  };
  state.library.playlists.push(newPl);
  await saveLibraryNow();
  renderSidebarPlaylists();
  closeImportPlaylistModal();
  state.playlistFilterQuery = "";
  state.playlistRenderLimit = 80;
  navHooks.switchView("playlist", newPl.id);
  showToast(`Importada "${newPl.name}" (${newPl.tracks.length} canciones)`);
  if (imported.warning) {
    setTimeout(() => showToast(imported.warning, false, 6500), 600);
  }
}

export async function confirmImportPlaylistModal() {
  const isYt = state.importTab === "youtube";
  const url = (
    isYt ? dom["modal-youtube-url-input"].value : dom["modal-spotify-url-input"].value
  ).trim();

  if (!url) {
    showToast(
      isYt ? "Pega el enlace de una lista de YouTube" : "Pega el enlace de una lista de Spotify",
      true
    );
    return;
  }

  dom["modal-import-spinner"].classList.remove("hidden");
  dom["modal-import-btn-text"].textContent = "Importando...";
  dom["modal-import-confirm"].disabled = true;

  try {
    const cmd = isYt ? "import_youtube_playlist_url" : "import_spotify_playlist";
    const imported = await invoke(cmd, { url });
    await saveImportedPlaylistResult(imported);
  } catch (err) {
    showToast(`No se pudo importar: ${err}`, true);
  } finally {
    dom["modal-import-spinner"].classList.add("hidden");
    dom["modal-import-btn-text"].textContent = "Importar lista";
    dom["modal-import-confirm"].disabled = false;
  }
}

export async function handleImportPlaylistFile() {
  try {
    const imported = await invoke("pick_and_import_playlist_file");
    if (!imported) return;
    await saveImportedPlaylistResult(imported);
  } catch (err) {
    showToast(`No se pudo importar el archivo: ${err}`, true);
  }
}

/* ---------------- ADD TRACK TO PLAYLIST MODAL ---------------- */

export function openAddToPlaylistModal(track) {
  if (!track) return;
  state.pendingTrackForPlaylist = { ...track };

  dom["modal-add-track-preview"].innerHTML = `
    <img src="${escapeHtml(track.thumbnail)}" alt="" class="w-11 h-11 rounded object-cover shrink-0 bg-zinc-800" />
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

export function closeAddToPlaylistModal() {
  dom["modal-add-to-playlist"].classList.add("hidden");
}

/* ---------------- RIGHT-CLICK CONTEXT MENU ---------------- */

export function openTrackContextMenu(track, clientX, clientY) {
  const menu = dom["track-context-menu"];
  if (!menu || !track) return;

  state.contextTrack = { ...track };
  const liked = isTrackLiked(track.id);
  const labelEl = document.getElementById("ctx-like-label");
  const iconEl = document.getElementById("ctx-like-icon");
  if (labelEl) {
    labelEl.textContent = liked ? "Quitar de Tus Me Gusta" : "Guardar en Tus Me Gusta";
  }
  if (iconEl) {
    iconEl.setAttribute("fill", liked ? "currentColor" : "none");
  }

  menu.classList.remove("hidden");
  const rect = menu.getBoundingClientRect();
  const menuW = rect.width || 225;
  const menuH = rect.height || 270;
  const left = Math.min(clientX, window.innerWidth - menuW - 8);
  const top = Math.min(clientY, window.innerHeight - menuH - 8);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;
}

export function closeTrackContextMenu() {
  dom["track-context-menu"]?.classList.add("hidden");
  state.contextTrack = null;
}
