import {
  debounce,
  dom,
  invoke,
  LIKED_PLAYLIST_ID,
  saveLibraryNow,
  showToast,
  state,
} from "./state.js";

const cloudHooks = {
  onDataMerged: () => {},
};

export function registerCloudHooks(partial) {
  Object.assign(cloudHooks, partial);
}

/* ---------------- SMART MERGE (NEVER LOSES LOCAL OR CLOUD PLAYLISTS) ---------------- */

function mergeTrackLists(primary, secondary) {
  const seen = new Set();
  const merged = [];
  for (const t of [...(primary || []), ...(secondary || [])]) {
    if (!t || !t.id || seen.has(t.id)) continue;
    seen.add(t.id);
    merged.push({ ...t });
  }
  return merged;
}

function mergeLibraries(localLib, remoteLib) {
  if (!remoteLib) return localLib;

  const localPlaylists = Array.isArray(localLib.playlists) ? localLib.playlists : [];
  const remotePlaylists = Array.isArray(remoteLib.playlists) ? remoteLib.playlists : [];

  const byId = new Map();
  for (const pl of localPlaylists) {
    byId.set(pl.id, { ...pl, tracks: [...(pl.tracks || [])] });
  }
  for (const rpl of remotePlaylists) {
    if (byId.has(rpl.id)) {
      const existing = byId.get(rpl.id);
      existing.tracks = mergeTrackLists(existing.tracks, rpl.tracks);
      if (!existing.name && rpl.name) existing.name = rpl.name;
    } else {
      byId.set(rpl.id, { ...rpl, tracks: [...(rpl.tracks || [])] });
    }
  }

  // Ensure Liked Songs stays at index 0
  const playlists = Array.from(byId.values());
  const likedIdx = playlists.findIndex((p) => p.id === LIKED_PLAYLIST_ID);
  if (likedIdx > 0) {
    const [liked] = playlists.splice(likedIdx, 1);
    playlists.unshift(liked);
  }

  const history = mergeTrackLists(localLib.history, remoteLib.history).slice(0, 50);
  const recent_searches = Array.from(
    new Set([...(localLib.recent_searches || []), ...(remoteLib.recent_searches || [])])
  ).slice(0, 8);

  return {
    playlists,
    history,
    recent_searches,
    recommendations_cache: localLib.recommendations_cache || null,
    playback_session: localLib.playback_session || null,
  };
}

function mergeConfigs(localCfg, remoteCfg) {
  if (!remoteCfg) return localCfg;
  const localProfileConfigured = Boolean(localCfg.profile?.configured);
  const remoteProfileConfigured = Boolean(remoteCfg.profile?.configured);

  const profile =
    !localProfileConfigured && remoteProfileConfigured
      ? { ...remoteCfg.profile }
      : {
          configured: localProfileConfigured || remoteProfileConfigured,
          name: localCfg.profile?.name || remoteCfg.profile?.name || "",
          avatar: localCfg.profile?.avatar || remoteCfg.profile?.avatar || "",
          favorite_genres:
            localCfg.profile?.favorite_genres?.length > 0
              ? localCfg.profile.favorite_genres
              : remoteCfg.profile?.favorite_genres || [],
          favorite_artists:
            localCfg.profile?.favorite_artists?.length > 0
              ? localCfg.profile.favorite_artists
              : remoteCfg.profile?.favorite_artists || [],
        };

  return {
    ...localCfg,
    theme_preset: localCfg.theme_preset || remoteCfg.theme_preset,
    accent_color: localCfg.accent_color || remoteCfg.accent_color,
    eq_preset: localCfg.eq_preset || remoteCfg.eq_preset,
    eq_gains:
      Array.isArray(localCfg.eq_gains) && localCfg.eq_gains.length === 5
        ? localCfg.eq_gains
        : Array.isArray(remoteCfg.eq_gains) && remoteCfg.eq_gains.length === 5
        ? remoteCfg.eq_gains
        : [0, 0, 0, 0, 0],
    profile,
  };
}

/* ---------------- UI STATUS RENDERING ---------------- */

export function renderCloudAccountUI() {
  const signedIn = Boolean(state.cloud.signedIn);
  const email = state.cloud.email || "";
  const lastSync = state.cloud.lastSyncedLabel || "";

  // Topbar account button
  const topBtn = dom["topbar-account-btn"];
  const topLabel = dom["topbar-account-label"];
  if (topBtn && topLabel) {
    topLabel.textContent = signedIn ? "Sincronizado" : "Iniciar sesión";
    topBtn.classList.toggle("border-emerald-500/40", signedIn);
    topBtn.classList.toggle("text-emerald-300", signedIn);
    topBtn.classList.toggle("border-white/10", !signedIn);
    topBtn.classList.toggle("text-zinc-200", !signedIn);
  }

  // Settings cloud card
  dom["cloud-signed-out-box"]?.classList.toggle("hidden", signedIn);
  dom["cloud-signed-in-box"]?.classList.toggle("hidden", !signedIn);
  if (dom["cloud-account-email"]) {
    dom["cloud-account-email"].textContent = email;
  }
  if (dom["cloud-last-sync-text"]) {
    dom["cloud-last-sync-text"].textContent = state.cloud.isSyncing
      ? "Sincronizando con la nube..."
      : lastSync
      ? `Última sincronización: ${lastSync}`
      : "Sincronización automática activada";
  }
}

/* ---------------- SYNC OPERATIONS ---------------- */

export async function syncCloudNow({ silent = false } = {}) {
  if (!state.cloud.signedIn || state.cloud.isSyncing) return;
  state.cloud.isSyncing = true;
  renderCloudAccountUI();

  try {
    const remote = await invoke("cloud_pull");
    if (remote) {
      if (remote.library) {
        state.library = mergeLibraries(state.library, remote.library);
      }
      if (remote.config) {
        state.config = mergeConfigs(state.config, remote.config);
      }
      await invoke("save_config", { config: state.config });
      await saveLibraryNow({ skipCloudPush: true });
      cloudHooks.onDataMerged();
    }

    await invoke("cloud_push", {
      config: state.config,
      library: state.library,
    });

    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    state.cloud.lastSyncedLabel = nowStr;
    if (!silent) {
      showToast("Tus listas y ajustes están sincronizados en la nube");
    }
  } catch (err) {
    if (!silent) {
      showToast(`No se pudo sincronizar: ${err}`, true, 4500);
    }
  } finally {
    state.cloud.isSyncing = false;
    renderCloudAccountUI();
  }
}

export const scheduleCloudPush = debounce(async () => {
  if (!state.cloud.signedIn || state.cloud.isSyncing) return;
  try {
    await invoke("cloud_push", {
      config: state.config,
      library: state.library,
    });
    state.cloud.lastSyncedLabel = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    renderCloudAccountUI();
  } catch {
    // Silent background retry on next change
  }
}, 2500);

export async function initCloudAccount() {
  try {
    const status = await invoke("cloud_get_status");
    state.cloud.signedIn = Boolean(status?.signed_in);
    state.cloud.email = status?.email || "";
    renderCloudAccountUI();
    if (state.cloud.signedIn) {
      syncCloudNow({ silent: true });
    }
  } catch {
    state.cloud.signedIn = false;
    state.cloud.email = "";
    renderCloudAccountUI();
  }
}

/* ---------------- ACCOUNT MODAL ---------------- */

export function setAccountModalTab(tab) {
  state.cloud.modalTab = tab;
  const isSignUp = tab === "signup";
  dom["account-tab-signin"]?.classList.toggle("active", !isSignUp);
  dom["account-tab-signup"]?.classList.toggle("active", isSignUp);
  dom["account-submit-text"].textContent = isSignUp ? "Crear cuenta gratis" : "Entrar";
  dom["account-forgot-btn"]?.classList.toggle("hidden", isSignUp);
  dom["account-password-hint"]?.classList.toggle("hidden", !isSignUp);
}

export function openAccountModal(tab = "signin") {
  if (state.cloud.signedIn) {
    // If already signed in, show signed-in view inside modal
    dom["account-auth-form"]?.classList.add("hidden");
    dom["account-signedin-panel"]?.classList.remove("hidden");
    if (dom["account-modal-email"]) dom["account-modal-email"].textContent = state.cloud.email;
  } else {
    dom["account-auth-form"]?.classList.remove("hidden");
    dom["account-signedin-panel"]?.classList.add("hidden");
    dom["account-email-input"].value = "";
    dom["account-password-input"].value = "";
    dom["account-error-msg"].classList.add("hidden");
    setAccountModalTab(tab);
  }
  dom["modal-account"].classList.remove("hidden");
  if (!state.cloud.signedIn) {
    setTimeout(() => dom["account-email-input"]?.focus(), 20);
  }
}

export function closeAccountModal() {
  dom["modal-account"].classList.add("hidden");
}

function setAccountModalBusy(busy) {
  dom["account-submit-btn"].disabled = busy;
  dom["account-submit-spinner"].classList.toggle("hidden", !busy);
}

export async function submitAccountModal() {
  const email = dom["account-email-input"].value.trim();
  const password = dom["account-password-input"].value;
  const errEl = dom["account-error-msg"];

  errEl.classList.add("hidden");
  if (!email || !password) {
    errEl.textContent = "Escribe tu correo y tu contraseña.";
    errEl.classList.remove("hidden");
    return;
  }

  setAccountModalBusy(true);
  try {
    const cmd = state.cloud.modalTab === "signup" ? "cloud_sign_up" : "cloud_sign_in";
    const res = await invoke(cmd, { email, password });

    if (res.signed_in) {
      state.cloud.signedIn = true;
      state.cloud.email = res.email || email;
      renderCloudAccountUI();
      closeAccountModal();
      showToast(res.message || "Sesión iniciada");
      await syncCloudNow({ silent: false });
    } else if (res.needs_email_confirmation) {
      showToast(res.message, false, 6000);
      setAccountModalTab("signin");
    }
  } catch (err) {
    errEl.textContent = String(err);
    errEl.classList.remove("hidden");
  } finally {
    setAccountModalBusy(false);
  }
}

export async function handleForgotPassword() {
  const email = dom["account-email-input"].value.trim();
  const errEl = dom["account-error-msg"];
  errEl.classList.add("hidden");
  if (!email) {
    errEl.textContent = "Escribe tu correo arriba para enviarte el enlace de recuperación.";
    errEl.classList.remove("hidden");
    return;
  }

  try {
    const msg = await invoke("cloud_reset_password", { email });
    showToast(msg, false, 5500);
  } catch (err) {
    errEl.textContent = String(err);
    errEl.classList.remove("hidden");
  }
}

export async function handleCloudSignOut() {
  try {
    await invoke("cloud_sign_out");
  } catch {}
  state.cloud.signedIn = false;
  state.cloud.email = "";
  state.cloud.lastSyncedLabel = "";
  renderCloudAccountUI();
  closeAccountModal();
  showToast("Has cerrado sesión. Tus listas locales siguen guardadas en este PC.");
}
