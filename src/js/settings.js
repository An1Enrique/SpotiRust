import {
  dom,
  EQ_BANDS,
  EQ_PRESETS,
  escapeHtml,
  getContrastColor,
  hexToRgb,
  invoke,
  lightenHex,
  persistConfigDebounced,
  PRESET_GENRES,
  resolveBackgroundUrl,
  saveLibraryNow,
  showToast,
  state,
  THEME_PRESETS,
  updateSliderFill,
} from "./state.js";
import { applyEqGains, applyVolumeNormalization } from "./audio.js";
import { getGreeting, loadRecommendations, renderHomeView, renderSidebarPlaylists } from "./playlists.js";
import {
  getThemeTagline,
  refreshPersonaClockHud,
  setProtagonistTheme,
  triggerSlashTransition,
} from "./persona-fx.js";

/* ---------------- THEME & CONFIG ---------------- */

export function applyThemeConfig(cfg) {
  const root = document.documentElement;
  const preset = THEME_PRESETS.find((p) => p.id === cfg.theme_preset) || THEME_PRESETS[0];

  const isCustom = cfg.theme_preset === "custom";
  const surface = isCustom ? THEME_PRESETS[0] : preset;
  const accent = isCustom ? cfg.accent_color || "#E60012" : preset.accent;
  const activePersonaTheme = isCustom ? "persona5" : preset.id;

  document.body.dataset.personaTheme = activePersonaTheme;
  const taglineEl = document.getElementById("persona-brand-tagline");
  if (taglineEl) {
    taglineEl.textContent = getThemeTagline(activePersonaTheme);
  }
  refreshPersonaClockHud();
  setProtagonistTheme(activePersonaTheme);

  const { r, g, b } = hexToRgb(accent);
  root.style.setProperty("--accent", accent);
  root.style.setProperty(
    "--accent-hover",
    lightenHex(accent, accent.toLowerCase() === "#ffffff" ? -28 : 22)
  );
  root.style.setProperty("--accent-contrast", getContrastColor(accent));
  root.style.setProperty("--accent-rgb", `${r}, ${g}, ${b}`);

  root.style.setProperty("--bg-base", surface.bgBase);
  root.style.setProperty("--bg-panel", surface.bgPanel);
  root.style.setProperty("--bg-card", surface.bgCard);
  root.style.setProperty("--bg-elevated", surface.bgElevated);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", surface.bgBase);
  }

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

  dom["accent-color-picker"].value = /^#[0-9a-f]{6}$/i.test(accent) ? accent : "#E60012";
  dom["accent-hex-label"].textContent = accent.toUpperCase();
  dom["bg-image-input"].value = cfg.bg_image || "";
  dom["bg-opacity-slider"].value = Math.round(opacity * 100);
  dom["bg-opacity-label"].textContent = `${Math.round(opacity * 100)}%`;
  dom["bg-blur-slider"].value = blurPx;
  dom["bg-blur-label"].textContent = `${blurPx}px`;

  if (dom["tray-minimize-toggle"]) {
    dom["tray-minimize-toggle"].checked = Boolean(cfg.minimize_to_tray ?? true);
  }
  if (dom["norm-volume-toggle"]) {
    dom["norm-volume-toggle"].checked = Boolean(cfg.volume_normalization ?? true);
  }
  if (dom["crossfade-select"]) {
    dom["crossfade-select"].value = String(Number(cfg.crossfade_secs || 0));
  }
  if (dom["discord-rpc-toggle"]) {
    dom["discord-rpc-toggle"].checked = Boolean(cfg.discord_rpc_enabled);
  }

  renderThemePresets();
  renderEqualizerControls();
  applyEqGains(cfg.eq_gains || [0, 0, 0, 0, 0]);
  applyVolumeNormalization(Boolean(cfg.volume_normalization ?? true));

  const audio = dom["audio-player"];
  const seekPct = audio?.duration ? (audio.currentTime / audio.duration) * 100 : 0;
  updateSliderFill(dom["seek-slider"], seekPct);
  updateSliderFill(dom["volume-slider"], (cfg.muted ? 0 : cfg.volume) * 100);
}

export function renderThemePresets() {
  const container = dom["theme-presets-grid"];
  if (!container) return;
  container.innerHTML = THEME_PRESETS.map((p) => {
    const active =
      state.config.theme_preset === p.id ||
      (!THEME_PRESETS.some((x) => x.id === state.config.theme_preset) &&
        state.config.theme_preset !== "custom" &&
        p.id === THEME_PRESETS[0].id);
    return `
      <button
        data-preset-id="${p.id}"
        class="preset-card flex flex-col items-start gap-2.5 p-3 rounded-xl border transition cursor-pointer text-left ${
          active
            ? "is-active-preset border-[var(--accent)] bg-white/10 ring-1 ring-[var(--accent)]"
            : "border-white/10 bg-black/30 hover:bg-white/5"
        }"
      >
        <div class="flex items-center justify-between w-full">
          <span class="w-8 h-8 rounded flex items-center justify-center border-2 border-white/40 shadow-inner text-xs font-black" style="background:${p.swatch};color:${getContrastColor(p.swatch)};transform:rotate(-6deg)">★</span>
          ${active ? '<span class="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded accent-bg">Activo</span>' : ""}
        </div>
        <div>
          <div class="text-xs font-extrabold uppercase tracking-wide text-white leading-tight">${escapeHtml(p.name)}</div>
          <div class="text-[10px] text-zinc-400 mt-0.5">${escapeHtml(p.subtitle || p.swatch)}</div>
        </div>
      </button>
    `;
  }).join("");

  container.querySelectorAll(".preset-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = THEME_PRESETS.find((x) => x.id === btn.dataset.presetId);
      if (!preset) return;
      state.config.theme_preset = preset.id;
      state.config.accent_color = preset.accent;
      triggerSlashTransition();
      applyThemeConfig(state.config);
      persistConfigDebounced();
      showToast(`Estilo activado: ${preset.name}`);
    });
  });
}

/* ---------------- EQUALIZER UI ---------------- */

export function renderEqualizerControls() {
  const presetsGrid = dom["eq-presets-grid"];
  const slidersGrid = dom["eq-sliders-grid"];
  if (!presetsGrid || !slidersGrid) return;

  const gains =
    Array.isArray(state.config.eq_gains) && state.config.eq_gains.length === 5
      ? state.config.eq_gains
      : [0, 0, 0, 0, 0];

  presetsGrid.innerHTML = EQ_PRESETS.map((p) => {
    const active = state.config.eq_preset === p.id;
    return `
      <button
        type="button"
        data-eq-preset="${p.id}"
        class="px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
          active
            ? "accent-bg border-transparent shadow"
            : "bg-white/5 hover:bg-white/15 border-white/10 text-zinc-200"
        }"
      >
        ${escapeHtml(p.name)}
      </button>
    `;
  }).join("");

  presetsGrid.querySelectorAll("[data-eq-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = EQ_PRESETS.find((x) => x.id === btn.dataset.eqPreset);
      if (!p) return;
      state.config.eq_preset = p.id;
      state.config.eq_gains = [...p.gains];
      applyEqGains(state.config.eq_gains);
      renderEqualizerControls();
      persistConfigDebounced();
      showToast(`Sonido cambiado a "${p.name}"`);
    });
  });

  slidersGrid.innerHTML = EQ_BANDS.map((band, idx) => {
    const val = Number(gains[idx] || 0);
    const sign = val > 0 ? `+${val}` : `${val}`;
    return `
      <div class="eq-band-col bg-black/25 rounded-lg p-3 border border-white/5">
        <div class="text-xs font-semibold text-zinc-200">${escapeHtml(band.label)}</div>
        <input
          type="range"
          min="-10"
          max="10"
          step="1"
          value="${val}"
          data-eq-band="${idx}"
          class="eq-slider-vertical"
        />
        <div data-eq-val="${idx}" class="text-[11px] font-mono text-zinc-400">${sign} dB</div>
      </div>
    `;
  }).join("");

  slidersGrid.querySelectorAll("[data-eq-band]").forEach((slider) => {
    slider.addEventListener("input", (e) => {
      const idx = Number(slider.dataset.eqBand);
      const val = Number(e.target.value);
      if (!Array.isArray(state.config.eq_gains) || state.config.eq_gains.length !== 5) {
        state.config.eq_gains = [0, 0, 0, 0, 0];
      }
      state.config.eq_gains[idx] = val;
      state.config.eq_preset = "custom";
      applyEqGains(state.config.eq_gains);
      const label = slidersGrid.querySelector(`[data-eq-val="${idx}"]`);
      if (label) label.textContent = `${val > 0 ? `+${val}` : val} dB`;
      persistConfigDebounced();
    });
  });
}

/* ---------------- PORTABLE PATHS ---------------- */

export async function loadPortablePaths() {
  try {
    const info = await invoke("get_app_paths");
    if (dom["app-version-label"] && info.version) {
      dom["app-version-label"].textContent = `Versión actual: v${info.version}`;
    }
    dom["portable-paths-info"].innerHTML = `
      <div><span class="text-zinc-500">Carpeta de VelvetBeat:</span> ${escapeHtml(info.exe_dir)}</div>
      <div><span class="text-zinc-500">Motor de música:</span> ${escapeHtml(info.ytdlp_path)}</div>
      <div><span class="text-zinc-500">Tus ajustes:</span> ${escapeHtml(info.config_path)}</div>
      <div><span class="text-zinc-500">Tus listas y gustos:</span> ${escapeHtml(info.library_path)}</div>
    `;
  } catch (err) {
    dom["portable-paths-info"].textContent = String(err);
  }
}

/* ---------------- PORTABLE UPDATER (GITHUB RELEASES) ---------------- */

function renderUpdateStatusUI() {
  const info = state.updateInfo;
  const statusEl = dom["update-status-text"];
  const notesEl = dom["update-notes-box"];
  const installBtn = dom["btn-install-update"];
  const topbarBtn = dom["topbar-update-btn"];
  const navDot = dom["nav-update-dot"];

  if (!info) return;

  if (dom["app-version-label"]) {
    dom["app-version-label"].textContent = `Versión actual: v${info.current_version}`;
  }

  if (info.has_update) {
    if (statusEl) {
      statusEl.innerHTML = `<span class="text-emerald-300 font-semibold">¡Hay una nueva versión disponible (v${escapeHtml(
        info.latest_version
      )})!</span> Puedes actualizar directamente sin perder tus playlists ni tu tema.`;
    }
    if (notesEl) {
      if (info.release_notes) {
        notesEl.textContent = info.release_notes;
        notesEl.classList.remove("hidden");
      } else {
        notesEl.classList.add("hidden");
      }
    }
    if (installBtn) {
      if (state.platform?.isMobile) {
        installBtn.classList.add("hidden");
        if (statusEl) {
          statusEl.textContent = `¡Nueva versión v${info.latest_version} disponible! Descarga el nuevo archivo .ipa desde GitHub Releases e instálalo con Sideloadly o AltStore.`;
        }
      } else {
        installBtn.classList.remove("hidden");
        installBtn.disabled = state.isInstallingUpdate || !info.download_url;
        installBtn.textContent = state.isInstallingUpdate
          ? "Descargando e instalando..."
          : `Actualizar a v${info.latest_version}`;
      }
    }
    topbarBtn?.classList.remove("hidden");
    navDot?.classList.remove("hidden");
  } else {
    if (statusEl) {
      statusEl.textContent = `Ya tienes la última versión instalada (v${info.current_version}).`;
    }
    notesEl?.classList.add("hidden");
    installBtn?.classList.add("hidden");
    topbarBtn?.classList.add("hidden");
    navDot?.classList.add("hidden");
  }
}

export async function checkForAppUpdates(silent = false) {
  if (state.isCheckingUpdate) return;
  state.isCheckingUpdate = true;
  if (dom["btn-check-update"]) {
    dom["btn-check-update"].disabled = true;
    dom["btn-check-update"].textContent = "Comprobando...";
  }

  try {
    const info = await invoke("check_app_update");
    state.updateInfo = info;
    renderUpdateStatusUI();
    if (!silent) {
      if (info.has_update) {
        showToast(`¡Nueva versión v${info.latest_version} disponible!`);
      } else {
        showToast("VelvetBeat ya está en su última versión");
      }
    }
  } catch (err) {
    if (!silent) {
      showToast(`No se pudo comprobar si hay actualizaciones: ${err}`, true);
    }
  } finally {
    state.isCheckingUpdate = false;
    if (dom["btn-check-update"]) {
      dom["btn-check-update"].disabled = false;
      dom["btn-check-update"].textContent = "Buscar actualizaciones";
    }
  }
}

export async function installAppUpdateNow() {
  const url = state.updateInfo?.download_url;
  if (!url || state.isInstallingUpdate) return;

  state.isInstallingUpdate = true;
  renderUpdateStatusUI();
  showToast("Descargando la nueva versión... VelvetBeat se reiniciará al terminar.");

  try {
    const msg = await invoke("install_app_update", { downloadUrl: url });
    showToast(msg, false, 6000);
  } catch (err) {
    state.isInstallingUpdate = false;
    renderUpdateStatusUI();
    showToast(`No se pudo instalar la actualización: ${err}`, true, 5000);
  }
}

/* ---------------- REPAIR & DIAGNOSTICS ASSISTANT ---------------- */

export async function runRepairAssistant() {
  if (state.isRunningRepair) return;
  state.isRunningRepair = true;

  const useNightly = Boolean(dom["repair-nightly-toggle"]?.checked);
  const btn = dom["btn-run-repair"];
  const btnText = dom["repair-btn-text"];
  const spinner = dom["repair-spinner"];
  const reportBox = dom["repair-report-box"];

  if (btn) btn.disabled = true;
  if (btnText) btnText.textContent = "Reparando y comprobando...";
  spinner?.classList.remove("hidden");

  if (reportBox) {
    reportBox.classList.remove("hidden");
    reportBox.innerHTML = `
      <div class="text-xs text-zinc-300 py-2">
        Limpiando datos temporales, actualizando el motor de música y comprobando que YouTube, Spotify y las letras funcionen bien... Esto puede tardar unos segundos.
      </div>
    `;
  }

  try {
    const report = await invoke("run_repair", { useNightly });
    if (reportBox) {
      const stepsHtml = (report.steps || [])
        .map(
          (st) => `
            <div class="repair-step-card ${st.ok ? "ok" : "fail"}">
              <span class="text-base leading-none mt-0.5">${st.ok ? "✅" : "⚠️"}</span>
              <div class="min-w-0 flex-1">
                <div class="text-xs font-bold text-white">${escapeHtml(st.title)}</div>
                <div class="text-xs text-zinc-300 mt-0.5">${escapeHtml(st.detail)}</div>
              </div>
            </div>
          `
        )
        .join("");

      reportBox.innerHTML = `
        <div class="space-y-2.5">
          <div class="text-sm font-bold ${report.overall_ok ? "text-emerald-300" : "text-amber-300"}">
            ${escapeHtml(report.summary)}
          </div>
          <div class="space-y-2">${stepsHtml}</div>
        </div>
      `;
    }

    showToast(report.summary, !report.overall_ok, 4500);
    // Refresh recommendations cleanly since cache was cleared
    loadRecommendations(false);
  } catch (err) {
    if (reportBox) {
      reportBox.innerHTML = `<div class="text-xs text-red-300">Ocurrió un error ejecutando la reparación: ${escapeHtml(
        String(err)
      )}</div>`;
    }
    showToast(`Error durante la reparación: ${err}`, true);
  } finally {
    state.isRunningRepair = false;
    if (btn) btn.disabled = false;
    if (btnText) btnText.textContent = "Reparar y comprobar ahora";
    spinner?.classList.add("hidden");
  }
}

/* ---------------- USER PROFILE & ONBOARDING MODAL ---------------- */

function getProfileInitial(name) {
  const trimmed = (name || "").trim();
  return trimmed ? trimmed[0].toUpperCase() : "S";
}

export function renderProfileBadge() {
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

export function updateProfileAvatarPreview() {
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
  dom["profile-genres-count"].textContent = `${selectedGenres.length} ${
    selectedGenres.length === 1 ? "seleccionado" : "seleccionados"
  }`;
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

export function addCustomGenreToDraft() {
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

export function addArtistToDraft() {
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

export function openProfileModal(isOnboarding = false) {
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
    ? "Configura tu VelvetBeat"
    : "Mi Perfil y Gustos";
  dom["modal-profile-subtitle"].textContent = isOnboarding
    ? "Cuéntanos tu nombre y gustos musicales para personalizar tu pantalla de Inicio."
    : "Edita tu nombre, foto, géneros y hasta 5 artistas favoritos cuando quieras.";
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

export async function closeProfileModal(skippedOnboarding = false) {
  dom["modal-profile"].classList.add("hidden");
  if (skippedOnboarding && state.isOnboardingModal && !state.config.profile.configured) {
    state.config.profile.configured = true;
    try {
      await invoke("save_config", { config: state.config });
    } catch {}
    loadRecommendations(false);
  }
}

export async function saveProfileModal() {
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
    showToast(`No se pudo guardar tu perfil: ${err}`, true);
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

/* ---------------- 1-CLICK LOCAL BACKUP EXPORT / IMPORT ---------------- */

export async function handleExportBackup() {
  try {
    const savedPath = await invoke("export_backup", {
      config: state.config,
      library: state.library,
    });
    if (savedPath) {
      showToast("Copia de seguridad guardada correctamente");
    }
  } catch (err) {
    showToast(`No se pudo guardar la copia de seguridad: ${err}`, true);
  }
}

export async function handleImportBackup() {
  try {
    const backup = await invoke("import_backup");
    if (!backup) return;

    if (backup.config) {
      state.config = {
        ...state.config,
        ...backup.config,
        profile: {
          ...state.config.profile,
          ...(backup.config.profile || {}),
        },
      };
      await invoke("save_config", { config: state.config });
    }
    if (backup.library) {
      state.library = {
        ...state.library,
        ...backup.library,
        playlists: Array.isArray(backup.library.playlists) ? backup.library.playlists : [],
        history: Array.isArray(backup.library.history) ? backup.library.history : [],
        recent_searches: Array.isArray(backup.library.recent_searches)
          ? backup.library.recent_searches
          : [],
      };
      await saveLibraryNow();
    }

    applyThemeConfig(state.config);
    renderProfileBadge();
    renderSidebarPlaylists();
    if (state.currentView === "home") renderHomeView();
    showToast("¡Copia de seguridad restaurada correctamente!");
  } catch (err) {
    showToast(`No se pudo restaurar la copia: ${err}`, true, 4500);
  }
}
