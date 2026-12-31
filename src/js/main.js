import {
  cacheDom,
  closeConfirmModal,
  dom,
  formatSeconds,
  invoke,
  persistConfigDebounced,
  registerLocalSaveHook,
  showToast,
  state,
  updateSliderFill,
} from "./state.js";
import {
  closeAccountModal,
  handleCloudSignOut,
  handleForgotPassword,
  initCloudAccount,
  openAccountModal,
  registerCloudHooks,
  scheduleCloudPush,
  setAccountModalTab,
  submitAccountModal,
  syncCloudNow,
} from "./cloud.js";
import {
  applyEqGains,
  applyVolumeNormalization,
  enqueueTrack,
  enqueueTrackNext,
  getCurrentTrack,
  getEffectiveTrackDuration,
  handleCrossfadeTick,
  handleListeningStatsTick,
  installIosAudioUnlock,
  isDoubledDurationBug,
  maybePreloadNextTrack,
  playListFromIndex,
  playNext,
  playPrev,
  rebuildShuffleBag,
  registerAudioHooks,
  renderQueueDrawer,
  restorePlaybackSession,
  retryCurrentTrackFreshStream,
  savePlaybackSessionDebounced,
  setupMediaSessionHandlers,
  syncDiscordPresence,
  toggleLikeTrack,
  togglePlayPause,
  tryAutoSkipAfterError,
  updateMediaSessionPositionState,
  updatePlayerControlsUI,
  updateVolumeUI,
} from "./audio.js";
import { loadLyricsForTrack, renderLyricsViews, syncLyricsHighlight } from "./lyrics.js";
import {
  closeImmersiveMode,
  openImmersiveMode,
  resizeImmersiveCanvas,
  setVisualizerMode,
  toggleImmersiveLyrics,
  toggleImmersiveMode,
  updateImmersiveUI,
} from "./visualizer.js";
import {
  closeAddToPlaylistModal,
  closeImportPlaylistModal,
  closePlaylistModal,
  closeTrackContextMenu,
  confirmImportPlaylistModal,
  confirmPlaylistModal,
  debouncedSearch,
  handleImportPlaylistFile,
  loadRecommendations,
  openAddToPlaylistModal,
  openImportPlaylistModal,
  openPlaylistModal,
  performSearch,
  registerPlaylistNavHooks,
  renderHomeView,
  renderPlaylistView,
  renderSearchView,
  renderSidebarPlaylists,
  requestDeleteActivePlaylist,
  saveRemotePreviewToLibrary,
  setImportTab,
} from "./playlists.js";
import {
  addArtistToDraft,
  addCustomGenreToDraft,
  applyThemeConfig,
  checkForAppUpdates,
  closeProfileModal,
  handleExportBackup,
  handleImportBackup,
  installAppUpdateNow,
  loadPortablePaths,
  openProfileModal,
  renderEqualizerControls,
  renderProfileBadge,
  runRepairAssistant,
  saveProfileModal,
  updateProfileAvatarPreview,
} from "./settings.js";
import {
  initPersonaClickEffects,
  initPersonaParallax,
  initProtagonistPoseStage,
  playBootSplash,
  setProtagonistPose,
  spawnComicCallout,
  startAmbientPersonaCanvas,
  startPersonaClockHud,
  triggerSlashTransition,
  updateStageWatermark,
} from "./persona-fx.js";
import {
  closeWrappedModal,
  isWrappedOpen,
  nextWrappedSlide,
  openWrappedModal,
  prevWrappedSlide,
  recordListeningSeconds,
  recordTrackPlayStat,
  registerWrappedHooks,
} from "./wrapped.js";

/* ---------------- NAVIGATION & RIGHT DRAWER (QUEUE / LYRICS) ---------------- */

function isMobileLayout() {
  return window.innerWidth <= 768;
}

function setMobileSidebarOpen(open) {
  if (open && isMobileLayout()) {
    switchView("menu");
    return;
  }
  dom["sidebar-shell"]?.classList.toggle("mobile-open", false);
  dom["mobile-sidebar-backdrop"]?.classList.toggle("hidden", true);
}

let hasCompletedFirstViewSwitch = false;

function switchView(viewName, playlistId = null) {
  // Desktop always shows the Persona Menu permanently on the left; map "menu" to "home" on desktop
  if (viewName === "menu" && !isMobileLayout()) {
    viewName = "home";
  }

  dom["sidebar-shell"]?.classList.toggle("mobile-open", false);
  dom["mobile-sidebar-backdrop"]?.classList.toggle("hidden", true);

  const viewChanged =
    state.currentView !== viewName || (playlistId !== null && state.activePlaylistId !== playlistId);
  if (hasCompletedFirstViewSwitch && viewChanged) {
    triggerSlashTransition();
  }
  hasCompletedFirstViewSwitch = true;

  state.currentView = viewName;
  if (playlistId !== null) {
    state.activePlaylistId = playlistId;
  }

  const isMenuScreen = viewName === "menu" && isMobileLayout();
  document.body.classList.toggle("mobile-menu-screen", isMenuScreen);

  dom["view-home"].classList.toggle("hidden", viewName !== "home");
  dom["view-search"].classList.toggle("hidden", viewName !== "search");
  dom["view-playlist"].classList.toggle("hidden", viewName !== "playlist");
  dom["view-customize"].classList.toggle("hidden", viewName !== "customize");

  const activeViewEl = isMenuScreen ? dom["sidebar-shell"] : dom[`view-${viewName}`];
  if (activeViewEl) {
    activeViewEl.classList.remove("view-animate-in");
    void activeViewEl.offsetWidth;
    activeViewEl.classList.add("view-animate-in");
  }

  // Always reset scroll to top-left when switching views
  const viewContainer = document.getElementById("view-container");
  if (viewContainer) {
    viewContainer.scrollTop = 0;
    viewContainer.scrollLeft = 0;
  }

  dom["topbar-search-wrap"].classList.toggle("hidden", viewName !== "search");
  dom["view-title-badge"].classList.toggle("hidden", viewName === "search");

  const titles = {
    menu: "Menú",
    home: "Inicio",
    search: "Buscar",
    playlist: "Playlist",
    customize: "Sistema y Tema",
  };
  dom["view-title-badge"].textContent = titles[viewName] || "VelvetBeat";
  updateStageWatermark(viewName === "menu" ? "home" : viewName);
  const viewPoseMap = { menu: "home", home: "home", search: "search", playlist: "home", customize: "system" };
  setProtagonistPose(viewPoseMap[viewName] || "home", { focus: false });

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const isActive = btn.dataset.nav === viewName;
    btn.classList.toggle("persona-nav-active", isActive);
    btn.classList.toggle("bg-white/15", isActive);
    btn.classList.toggle("text-white", isActive);
    btn.classList.toggle("text-zinc-300", !isActive);
  });

  dom["mobile-nav-library"]?.classList.toggle("active", viewName === "menu" || viewName === "playlist");
  dom["mobile-nav-home"]?.classList.toggle("active", viewName === "home");
  dom["mobile-nav-search"]?.classList.toggle("active", viewName === "search");
  dom["mobile-nav-customize"]?.classList.toggle("active", viewName === "customize");

  renderSidebarPlaylists();

  if (viewName === "home") {
    renderHomeView();
  } else if (viewName === "search") {
    renderSearchView();
    if (!state.platform?.isMobile) {
      setTimeout(() => dom["search-input"].focus(), 20);
    }
  } else if (viewName === "playlist") {
    renderPlaylistView();
  } else if (viewName === "customize") {
    loadPortablePaths();
  }
}

function setRightDrawer(mode) {
  state.rightDrawerMode = state.rightDrawerMode === mode ? "none" : mode;
  const showQueue = state.rightDrawerMode === "queue";
  const showLyrics = state.rightDrawerMode === "lyrics";

  dom["queue-drawer"]?.classList.toggle("hidden", !showQueue);
  dom["lyrics-drawer"]?.classList.toggle("hidden", !showLyrics);

  dom["btn-toggle-queue"]?.classList.toggle("accent-text", showQueue);
  dom["btn-toggle-queue"]?.classList.toggle("text-zinc-400", !showQueue);

  dom["btn-toggle-lyrics"]?.classList.toggle("accent-text", showLyrics);
  dom["btn-toggle-lyrics"]?.classList.toggle("text-zinc-400", !showLyrics);

  if (showQueue) {
    renderQueueDrawer();
  } else if (showLyrics) {
    const cur = getCurrentTrack();
    renderLyricsViews(cur);
    if (cur) loadLyricsForTrack(cur);
  }
}

/* ---------------- EVENT WIRING ---------------- */

function setupEvents() {
  // Navigation
  dom["nav-home"].addEventListener("click", () => switchView("home"));
  dom["nav-search"].addEventListener("click", () => switchView("search"));
  dom["nav-wrapped"]?.addEventListener("click", () => {
    setMobileSidebarOpen(false);
    openWrappedModal();
  });
  dom["nav-customize"].addEventListener("click", () => switchView("customize"));
  dom["wrapped-close-btn"]?.addEventListener("click", closeWrappedModal);
  dom["wrapped-prev-btn"]?.addEventListener("click", prevWrappedSlide);
  dom["wrapped-next-btn"]?.addEventListener("click", nextWrappedSlide);
  dom["topbar-customize-btn"].addEventListener("click", () => switchView("customize"));
  dom["topbar-account-btn"]?.addEventListener("click", () => openAccountModal("signin"));
  dom["btn-cloud-open-login"]?.addEventListener("click", () => openAccountModal("signin"));
  dom["btn-cloud-open-signup"]?.addEventListener("click", () => openAccountModal("signup"));
  dom["btn-cloud-sync-now"]?.addEventListener("click", () => syncCloudNow({ silent: false }));
  dom["btn-cloud-signout"]?.addEventListener("click", handleCloudSignOut);
  dom["modal-account-close"]?.addEventListener("click", closeAccountModal);
  dom["account-tab-signin"]?.addEventListener("click", () => setAccountModalTab("signin"));
  dom["account-tab-signup"]?.addEventListener("click", () => setAccountModalTab("signup"));
  dom["account-submit-btn"]?.addEventListener("click", submitAccountModal);
  dom["account-forgot-btn"]?.addEventListener("click", handleForgotPassword);
  dom["account-modal-sync-btn"]?.addEventListener("click", () => syncCloudNow({ silent: false }));
  dom["account-modal-signout-btn"]?.addEventListener("click", handleCloudSignOut);
  dom["account-password-input"]?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitAccountModal();
    if (e.key === "Escape") closeAccountModal();
  });
  dom["account-email-input"]?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") dom["account-password-input"]?.focus();
    if (e.key === "Escape") closeAccountModal();
  });
  dom["topbar-update-btn"]?.addEventListener("click", () => {
    switchView("customize");
    setTimeout(() => {
      dom["btn-check-update"]?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  });
  dom["topbar-profile-btn"].addEventListener("click", () => openProfileModal(false));
  dom["btn-refresh-recs"].addEventListener("click", () => loadRecommendations(true));
  dom["home-go-search"].addEventListener("click", () => switchView("search"));
  document.querySelectorAll("#home-mood-chips [data-mood-query]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const q = chip.dataset.moodQuery;
      if (!q) return;
      switchView("search");
      dom["search-input"].value = q;
      performSearch(q);
    });
  });

  // Confirm modal
  dom["modal-confirm-cancel"].addEventListener("click", closeConfirmModal);
  dom["modal-confirm-ok"].addEventListener("click", async () => {
    const cb = state.confirmCallback;
    closeConfirmModal();
    if (typeof cb === "function") {
      await cb();
    }
  });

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
      showToast(`No se pudo elegir la imagen: ${err}`, true);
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
  dom["search-input"].addEventListener("input", (e) => debouncedSearch(e.target.value));
  dom["search-input"].addEventListener("keydown", (e) => {
    if (e.key === "Enter") performSearch(e.target.value);
  });
  dom["search-clear-btn"].addEventListener("click", () => {
    dom["search-input"].value = "";
    performSearch("");
    dom["search-input"].focus();
  });

  // Playlists & Unified Import
  dom["btn-new-playlist"].addEventListener("click", () => openPlaylistModal("create"));
  dom["btn-import-playlist"].addEventListener("click", () => openImportPlaylistModal("spotify"));
  dom["import-tab-spotify"].addEventListener("click", () => setImportTab("spotify"));
  dom["import-tab-youtube"].addEventListener("click", () => setImportTab("youtube"));
  dom["import-tab-file"].addEventListener("click", () => setImportTab("file"));
  dom["modal-import-file-btn"].addEventListener("click", handleImportPlaylistFile);
  dom["modal-import-cancel"].addEventListener("click", closeImportPlaylistModal);
  dom["modal-import-confirm"].addEventListener("click", confirmImportPlaylistModal);
  dom["modal-spotify-url-input"].addEventListener("keydown", (e) => {
    if (e.key === "Enter") confirmImportPlaylistModal();
    if (e.key === "Escape") closeImportPlaylistModal();
  });
  dom["modal-youtube-url-input"].addEventListener("keydown", (e) => {
    if (e.key === "Enter") confirmImportPlaylistModal();
    if (e.key === "Escape") closeImportPlaylistModal();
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

  const getActivePlaylistObj = () =>
    state.activePlaylistId === "__remote_preview__"
      ? state.remotePreviewPlaylist
      : state.library.playlists.find((p) => p.id === state.activePlaylistId);

  dom["playlist-play-btn"].addEventListener("click", () => {
    const pl = getActivePlaylistObj();
    if (pl && pl.tracks.length > 0) {
      playListFromIndex(pl.tracks, 0, false);
    } else {
      showToast("La lista está vacía");
    }
  });

  dom["playlist-shuffle-btn"].addEventListener("click", () => {
    const pl = getActivePlaylistObj();
    if (pl && pl.tracks.length > 0) {
      playListFromIndex(pl.tracks, 0, true);
    } else {
      showToast("La lista está vacía");
    }
  });

  dom["playlist-save-remote-btn"]?.addEventListener("click", saveRemotePreviewToLibrary);

  dom["playlist-filter-input"]?.addEventListener("input", (e) => {
    state.playlistFilterQuery = e.target.value;
    state.playlistRenderLimit = 80;
    renderPlaylistView();
  });

  dom["playlist-load-more-btn"]?.addEventListener("click", () => {
    state.playlistRenderLimit += 100;
    renderPlaylistView();
  });

  dom["playlist-rename-btn"].addEventListener("click", () => openPlaylistModal("rename"));
  dom["playlist-delete-btn"].addEventListener("click", requestDeleteActivePlaylist);

  // Queue & Lyrics drawers
  dom["btn-toggle-queue"].addEventListener("click", () => setRightDrawer("queue"));
  dom["queue-close-btn"].addEventListener("click", () => setRightDrawer("none"));
  dom["btn-toggle-lyrics"]?.addEventListener("click", () => setRightDrawer("lyrics"));
  dom["lyrics-close-btn"]?.addEventListener("click", () => setRightDrawer("none"));

  dom["queue-clear-btn"].addEventListener("click", () => {
    const current = getCurrentTrack();
    state.queue = current ? [current] : [];
    state.queueIndex = current ? 0 : -1;
    state.shuffleBag = [];
    renderQueueDrawer();
  });

  // Playback controls
  dom["btn-play-pause"].addEventListener("click", togglePlayPause);
  dom["btn-next"].addEventListener("click", () => playNext(false));
  dom["btn-prev"].addEventListener("click", playPrev);
  dom["btn-shuffle"].addEventListener("click", () => {
    state.shuffle = !state.shuffle;
    if (state.shuffle) rebuildShuffleBag();
    updatePlayerControlsUI();
    showToast(state.shuffle ? "Modo aleatorio activado" : "Modo aleatorio desactivado");
  });
  dom["btn-repeat"].addEventListener("click", () => {
    const order = ["off", "all", "one"];
    const next = order[(order.indexOf(state.repeatMode) + 1) % order.length];
    state.repeatMode = next;
    const labels = {
      off: "Repetir: Desactivado",
      all: "Repetir toda la cola",
      one: "Repetir esta canción",
    };
    dom["btn-repeat"].title = labels[next];
    updatePlayerControlsUI();
  });

  // Audio events
  const audio = dom["audio-player"];
  audio.addEventListener("play", () => {
    state.isPlaying = true;
    updatePlayerControlsUI();
    syncDiscordPresence(false);
  });
  audio.addEventListener("pause", () => {
    state.isPlaying = false;
    updatePlayerControlsUI();
    syncDiscordPresence(false);
  });
  let syntheticEndedToken = -1;
  audio.addEventListener("loadedmetadata", () => {
    const dur = getEffectiveTrackDuration(audio, getCurrentTrack());
    dom["seek-slider"].max = dur || 100;
    dom["time-total"].textContent = formatSeconds(dur);
    dom["immersive-seek-slider"].max = dur || 100;
    dom["immersive-time-total"].textContent = formatSeconds(dur);
    updateMediaSessionPositionState(true);
  });
  audio.addEventListener("timeupdate", () => {
    const curTrack = getCurrentTrack();
    const cur = audio.currentTime || 0;
    const dur = getEffectiveTrackDuration(audio, curTrack);

    // Guard: if an iOS fallback fMP4 stream still reports 2x duration, finish cleanly at true end
    if (
      state.isPlaying &&
      syntheticEndedToken !== state.playRequestToken &&
      isDoubledDurationBug(audio, curTrack) &&
      dur > 10 &&
      cur >= dur + 0.5
    ) {
      syntheticEndedToken = state.playRequestToken;
      if (state.repeatMode === "one") {
        audio.currentTime = 0;
        syntheticEndedToken = -1;
        audio.play().catch(() => {});
      } else {
        playNext(true);
      }
      return;
    }

    if (!state.isSeeking) {
      const clampedCur = dur > 0 ? Math.min(cur, dur) : cur;
      const curFmt = formatSeconds(clampedCur);
      const totFmt = dur > 0 ? formatSeconds(dur) : curTrack?.duration || "00:00";
      dom["time-current"].textContent = curFmt;
      dom["time-total"].textContent = totFmt;
      dom["immersive-time-current"].textContent = curFmt;
      dom["immersive-time-total"].textContent = totFmt;
      if (dur > 0) {
        dom["seek-slider"].max = dur;
        dom["seek-slider"].value = clampedCur;
        updateSliderFill(dom["seek-slider"], (clampedCur / dur) * 100);
        dom["immersive-seek-slider"].max = dur;
        dom["immersive-seek-slider"].value = clampedCur;
        updateSliderFill(dom["immersive-seek-slider"], (clampedCur / dur) * 100);
      }
    }
    syncLyricsHighlight(cur);
    handleCrossfadeTick(cur, dur);
    handleListeningStatsTick(cur);
    updateMediaSessionPositionState(false);
    maybePreloadNextTrack();
    savePlaybackSessionDebounced();
  });
  audio.addEventListener("ended", () => {
    if (state.repeatMode === "one") {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    } else {
      playNext(true);
    }
  });
  audio.addEventListener("error", async () => {
    if (!audio.src || audio.src.startsWith("data:audio/wav")) return;
    if (state.lastHandledErrorToken === state.playRequestToken) return;
    const errToken = state.playRequestToken;
    const recovered = await retryCurrentTrackFreshStream();
    if (recovered || errToken !== state.playRequestToken) return;
    state.lastHandledErrorToken = errToken;
    state.isResolvingStream = false;
    state.isPlaying = false;
    updatePlayerControlsUI();
    const cur = getCurrentTrack();
    const skipped = await tryAutoSkipAfterError(cur?.title || "esta canción");
    if (!skipped) {
      showToast(
        "Se cortó el audio de esta canción. Intenta reproducirla de nuevo o usa Reparar en Ajustes.",
        true,
        4500
      );
    }
  });

  // Interactive seek bar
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
      const maxDur = getEffectiveTrackDuration(audio, getCurrentTrack());
      if (maxDur > 0) {
        audio.currentTime = Math.max(0, Math.min(maxDur, val));
      }
      state.isSeeking = false;
      updateMediaSessionPositionState(true);
      syncDiscordPresence(false);
    });
  };
  bindSeekSlider(dom["seek-slider"], dom["time-current"]);
  bindSeekSlider(dom["immersive-seek-slider"], dom["immersive-time-current"]);

  // Immersive Visualizer events
  dom["btn-toggle-immersive"].addEventListener("click", toggleImmersiveMode);
  dom["player-cover-wrap"].addEventListener("click", openImmersiveMode);
  document.getElementById("player-track-area")?.addEventListener("click", (e) => {
    if (window.innerWidth > 768) return;
    if (e.target.closest("button")) return;
    openImmersiveMode();
  });
  dom["immersive-close-btn"].addEventListener("click", closeImmersiveMode);
  // Swipe gestures on mobile inside fullscreen player: swipe down to close, swipe left/right to skip track
  let touchStartX = null;
  let touchStartY = null;
  dom["immersive-overlay"]?.addEventListener("touchstart", (e) => {
    if (e.target.closest("input, #immersive-lyrics-content")) return;
    touchStartX = e.touches?.[0]?.clientX ?? null;
    touchStartY = e.touches?.[0]?.clientY ?? null;
  }, { passive: true });
  dom["immersive-overlay"]?.addEventListener("touchend", (e) => {
    if (touchStartY === null || touchStartX === null) return;
    const endX = e.changedTouches?.[0]?.clientX ?? touchStartX;
    const endY = e.changedTouches?.[0]?.clientY ?? touchStartY;
    const dx = endX - touchStartX;
    const dy = endY - touchStartY;
    if (dy > 85 && Math.abs(dy) > Math.abs(dx) * 1.2) {
      closeImmersiveMode();
    } else if (!state.immersiveShowLyrics && Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) playNext(false);
      else playPrev();
    }
    touchStartX = null;
    touchStartY = null;
  }, { passive: true });
  dom["immersive-lyrics-toggle"]?.addEventListener("click", toggleImmersiveLyrics);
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
  dom["immersive-add-playlist-btn"]?.addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) openAddToPlaylistModal(cur);
  });
  dom["immersive-shuffle-btn"]?.addEventListener("click", () => dom["btn-shuffle"]?.click());
  dom["immersive-repeat-btn"]?.addEventListener("click", () => dom["btn-repeat"]?.click());
  dom["immersive-radio-btn"]?.addEventListener("click", () => dom["btn-toggle-radio"]?.click());
  dom["immersive-queue-btn"]?.addEventListener("click", () => {
    closeImmersiveMode();
    if (state.rightDrawerMode !== "queue") setRightDrawer("queue");
  });
  document.querySelectorAll(".viz-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setVisualizerMode(btn.dataset.vizMode));
  });
  window.addEventListener("resize", resizeImmersiveCanvas);

  // Equalizer reset, volume normalization, crossfade, and 1-click local backup
  dom["eq-reset-btn"]?.addEventListener("click", () => {
    state.config.eq_preset = "flat";
    state.config.eq_gains = [0, 0, 0, 0, 0];
    applyEqGains(state.config.eq_gains);
    renderEqualizerControls();
    persistConfigDebounced();
    showToast("Ecualizador restablecido");
  });

  dom["norm-volume-toggle"]?.addEventListener("change", (e) => {
    state.config.volume_normalization = e.target.checked;
    applyVolumeNormalization(e.target.checked);
    persistConfigDebounced();
    showToast(
      e.target.checked
        ? "Igualación de volumen activada"
        : "Igualación de volumen desactivada"
    );
  });

  dom["crossfade-select"]?.addEventListener("change", (e) => {
    state.config.crossfade_secs = Number(e.target.value) || 0;
    persistConfigDebounced();
    showToast(
      state.config.crossfade_secs > 0
        ? `Transición suave de ${state.config.crossfade_secs} segundos activada`
        : "Transición suave desactivada"
    );
  });

  dom["btn-backup-export"]?.addEventListener("click", handleExportBackup);
  dom["btn-backup-import"]?.addEventListener("click", handleImportBackup);

  // Mobile bottom navigation & topbar Persona Menu button (Menú is the primary iPhone hub!)
  dom["mobile-nav-home"]?.addEventListener("click", () => switchView("home"));
  dom["mobile-nav-search"]?.addEventListener("click", () => switchView("search"));
  dom["mobile-nav-wrapped"]?.addEventListener("click", () => openWrappedModal());
  dom["mobile-nav-customize"]?.addEventListener("click", () => switchView("customize"));
  dom["mobile-nav-library"]?.addEventListener("click", () => switchView("menu"));
  dom["mobile-menu-btn"]?.addEventListener("click", () => switchView("menu"));
  dom["mobile-sidebar-backdrop"]?.addEventListener("click", () => setMobileSidebarOpen(false));

  // iPhone edge-swipe right from left screen edge returns cleanly to the main Persona Menu hub
  let edgeSwipeX = null;
  let edgeSwipeY = null;
  document.addEventListener("touchstart", (e) => {
    if (!isMobileLayout() || state.immersiveOpen || isWrappedOpen()) return;
    const t = e.touches?.[0];
    if (!t) return;
    if (state.currentView !== "menu" && t.clientX <= 26) {
      edgeSwipeX = t.clientX;
      edgeSwipeY = t.clientY;
    } else {
      edgeSwipeX = null;
    }
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (edgeSwipeX === null) return;
    const t = e.changedTouches?.[0];
    if (t) {
      const dx = t.clientX - edgeSwipeX;
      const dy = t.clientY - edgeSwipeY;
      if (dx > 62 && Math.abs(dx) > Math.abs(dy) * 1.4 && state.currentView !== "menu") {
        switchView("menu");
      }
    }
    edgeSwipeX = null;
    edgeSwipeY = null;
  }, { passive: true });

  // Velvet Wrapped swipe left/right between story slides on iPhone
  let wrappedTouchX = null;
  let wrappedTouchY = null;
  dom["wrapped-overlay"]?.addEventListener("touchstart", (e) => {
    wrappedTouchX = e.touches?.[0]?.clientX ?? null;
    wrappedTouchY = e.touches?.[0]?.clientY ?? null;
  }, { passive: true });
  dom["wrapped-overlay"]?.addEventListener("touchend", (e) => {
    if (wrappedTouchX === null) return;
    const t = e.changedTouches?.[0];
    if (t) {
      const dx = t.clientX - wrappedTouchX;
      const dy = t.clientY - wrappedTouchY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0) nextWrappedSlide();
        else prevWrappedSlide();
      }
    }
    wrappedTouchX = null;
    wrappedTouchY = null;
  }, { passive: true });

  // Right-click track context menu actions
  document.addEventListener("click", () => closeTrackContextMenu());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeTrackContextMenu();
  });

  dom["ctx-play"]?.addEventListener("click", () => {
    if (state.contextTrack) playListFromIndex([state.contextTrack], 0);
    closeTrackContextMenu();
  });
  dom["ctx-play-next"]?.addEventListener("click", () => {
    if (state.contextTrack) enqueueTrackNext(state.contextTrack);
    closeTrackContextMenu();
  });
  dom["ctx-add-queue"]?.addEventListener("click", () => {
    if (state.contextTrack) enqueueTrack(state.contextTrack);
    closeTrackContextMenu();
  });
  dom["ctx-like"]?.addEventListener("click", () => {
    if (state.contextTrack) toggleLikeTrack(state.contextTrack);
    closeTrackContextMenu();
  });
  dom["ctx-add-playlist"]?.addEventListener("click", () => {
    if (state.contextTrack) openAddToPlaylistModal(state.contextTrack);
    closeTrackContextMenu();
  });
  dom["ctx-lyrics"]?.addEventListener("click", () => {
    if (state.contextTrack) {
      renderLyricsViews(state.contextTrack);
      loadLyricsForTrack(state.contextTrack);
      if (state.rightDrawerMode !== "lyrics") setRightDrawer("lyrics");
    }
    closeTrackContextMenu();
  });
  dom["ctx-artist"]?.addEventListener("click", () => {
    if (state.contextTrack?.artist) {
      const artist = state.contextTrack.artist;
      switchView("search");
      dom["search-input"].value = artist;
      performSearch(artist);
    }
    closeTrackContextMenu();
  });

  // System tray setting
  dom["tray-minimize-toggle"]?.addEventListener("change", (e) => {
    state.config.minimize_to_tray = e.target.checked;
    persistConfigDebounced();
    showToast(
      e.target.checked
        ? "Al cerrar, VelvetBeat seguirá sonando junto al reloj"
        : "Al cerrar la ventana, VelvetBeat se cerrará por completo"
    );
  });

  // Updater & Repair buttons
  dom["btn-check-update"]?.addEventListener("click", () => checkForAppUpdates(false));
  dom["btn-install-update"]?.addEventListener("click", installAppUpdateNow);
  dom["btn-run-repair"]?.addEventListener("click", runRepairAssistant);

  // Discord Rich Presence settings
  dom["discord-rpc-toggle"].addEventListener("change", (e) => {
    state.config.discord_rpc_enabled = e.target.checked;
    persistConfigDebounced();
    syncDiscordPresence(true);
  });
  dom["discord-rpc-test-btn"].addEventListener("click", () => {
    state.config.discord_rpc_enabled = true;
    dom["discord-rpc-toggle"].checked = true;
    persistConfigDebounced();
    syncDiscordPresence(true);
  });

  // Volume & Mute (zero view re-renders!)
  dom["volume-slider"].addEventListener("input", (e) => {
    const v = Math.max(0, Math.min(1, Number(e.target.value) / 100));
    state.config.volume = v;
    state.config.muted = v === 0;
    updateVolumeUI();
    persistConfigDebounced();
  });
  dom["btn-mute"].addEventListener("click", () => {
    state.config.muted = !state.config.muted;
    if (!state.config.muted && state.config.volume === 0) {
      state.config.volume = 0.5;
    }
    updateVolumeUI();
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
    updatePlayerControlsUI();
    persistConfigDebounced();
    if (state.config.autoplay_radio) {
      spawnComicCallout(dom["btn-toggle-radio"], "★ RADIO ON!");
    }
    showToast(
      state.config.autoplay_radio
        ? "Radio automática activada"
        : "Radio automática desactivada"
    );
  });

  // Live Theme Customization controls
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
      showToast(`No se pudo abrir el selector de archivos: ${err}`, true);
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

  // Global keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    const active = document.activeElement;
    const tag = active ? active.tagName.toUpperCase() : "";
    const isTyping =
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      Boolean(active && active.isContentEditable);

    if (isTyping) return;

    if (isWrappedOpen()) {
      if (e.code === "Escape") {
        e.preventDefault();
        closeWrappedModal();
      } else if (e.code === "ArrowRight" || e.code === "Space") {
        e.preventDefault();
        nextWrappedSlide();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        prevWrappedSlide();
      }
      return;
    }

    if (e.code === "Space") {
      e.preventDefault();
      togglePlayPause();
    } else if (e.code === "KeyF") {
      e.preventDefault();
      toggleImmersiveMode();
    } else if (e.code === "KeyL") {
      e.preventDefault();
      if (state.immersiveOpen) toggleImmersiveLyrics();
      else setRightDrawer("lyrics");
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

  // Listen to System Tray quick actions from Rust backend
  if (window.__TAURI__?.event?.listen) {
    window.__TAURI__.event.listen("tray-action", (event) => {
      if (event.payload === "play_pause") togglePlayPause();
      else if (event.payload === "next") playNext(false);
    });
  }
}

/* ---------------- BOOTSTRAP ---------------- */

async function init() {
  cacheDom();
  playBootSplash();

  let recRefreshTimer = null;
  let lastRecSeedId = null;

  registerAudioHooks({
    onSidebarChanged: () => renderSidebarPlaylists(),
    onImmersiveSync: () => updateImmersiveUI(),
    onViewsNeedTrackHighlight: () => {
      if (state.currentView === "playlist") renderPlaylistView();
      else if (state.currentView === "search") renderSearchView();
      else if (state.currentView === "home") renderHomeView();
    },
    onTrackPlayed: (track) => {
      recordTrackPlayStat(track);
      if (track?.id && track.id !== lastRecSeedId) {
        lastRecSeedId = track.id;
        clearTimeout(recRefreshTimer);
        recRefreshTimer = setTimeout(() => {
          loadRecommendations(false);
        }, 1200);
      }
    },
    onListeningSeconds: (track, secs) => {
      recordListeningSeconds(track, secs);
    },
  });

  registerWrappedHooks({
    onLibraryChanged: () => {
      renderSidebarPlaylists();
      if (state.currentView === "home") renderHomeView();
    },
  });

  registerPlaylistNavHooks({
    switchView,
    openProfileModal,
  });

  registerLocalSaveHook(() => scheduleCloudPush());
  registerCloudHooks({
    onDataMerged: () => {
      applyThemeConfig(state.config);
      renderProfileBadge();
      renderSidebarPlaylists();
      if (state.currentView === "home") renderHomeView();
      else if (state.currentView === "playlist") renderPlaylistView();
    },
  });

  setupEvents();
  setupMediaSessionHandlers();
  installIosAudioUnlock();

  // Detect native iOS / mobile platform so UI adapts cleanly without desktop-only controls
  try {
    const pInfo = await invoke("get_platform_info");
    if (pInfo) {
      state.platform = {
        os: pInfo.os || "desktop",
        isMobile: Boolean(pInfo.is_mobile),
        isIos: Boolean(pInfo.is_ios),
      };
    }
  } catch {
    const ua = navigator.userAgent || "";
    const isIosUa =
      /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isMobileUa = isIosUa || /Android/i.test(ua);
    state.platform = {
      os: isIosUa ? "ios" : isMobileUa ? "android" : "desktop",
      isMobile: isMobileUa,
      isIos: isIosUa,
    };
  }
  document.body.classList.toggle("is-mobile-platform", state.platform.isMobile);
  document.body.classList.toggle("is-ios", state.platform.isIos);

  try {
    const [cfg, lib] = await Promise.all([invoke("load_config"), invoke("load_library")]);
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
        recent_searches: Array.isArray(lib.recent_searches) ? lib.recent_searches : [],
        recommendations_cache: lib.recommendations_cache || null,
        playback_session: lib.playback_session || null,
        listening_stats: lib.listening_stats || state.library.listening_stats,
      };
      if (Array.isArray(lib.recommendations_cache?.sections)) {
        state.recommendations = lib.recommendations_cache.sections;
      }
    }
  } catch (err) {
    showToast(`Error cargando tus datos guardados: ${err}`, true);
  }

  applyThemeConfig(state.config);
  renderProfileBadge();
  try {
    restorePlaybackSession();
  } catch {}
  updatePlayerControlsUI();
  switchView(state.platform?.isMobile || isMobileLayout() ? "menu" : "home");
  startPersonaClockHud();
  startAmbientPersonaCanvas();
  initPersonaClickEffects();
  initPersonaParallax();
  initProtagonistPoseStage();

  if (!state.config.profile?.configured) {
    openProfileModal(true);
  } else {
    loadRecommendations(false);
  }

  // Initialize cloud account session & auto-sync if signed in
  initCloudAccount();

  // Silent background check for a newer VelvetBeat version
  setTimeout(() => checkForAppUpdates(true), 3500);
}

window.addEventListener("DOMContentLoaded", init);
