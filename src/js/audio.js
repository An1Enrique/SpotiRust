import {
  debounce,
  dom,
  EQ_BANDS,
  escapeHtml,
  invoke,
  LIKED_PLAYLIST_ID,
  saveLibraryNow,
  showToast,
  state,
  updateSliderFill,
} from "./state.js";
import { loadLyricsForTrack, renderLyricsViews } from "./lyrics.js";
import { spawnComicCallout, spawnElementBurst, triggerTrackCutin } from "./persona-fx.js";

/* ---------------- CALLBACK HOOKS (avoids circular imports) ---------------- */

const hooks = {
  onViewsNeedTrackHighlight: () => {},
  onSidebarChanged: () => {},
  onImmersiveSync: () => {},
  onTrackPlayed: () => {},
  onListeningSeconds: () => {},
};

export function registerAudioHooks(partial) {
  Object.assign(hooks, partial);
}

/* ---------------- WEB AUDIO API (REAL ANALYSER + 5-BAND EQ + NORMALIZER + CROSSFADE) ---------------- */

let audioCtx = null;
let mediaSource = null;
let eqFilters = [];
let compressorNode = null;
let fadeGainNode = null;
let analyserNode = null;
let freqByteBuf = null;
let webAudioFailed = false;

export function applyVolumeNormalization(enabled) {
  if (!compressorNode || !audioCtx) return;
  const now = audioCtx.currentTime;
  if (enabled) {
    compressorNode.threshold.setValueAtTime(-18, now);
    compressorNode.knee.setValueAtTime(24, now);
    compressorNode.ratio.setValueAtTime(4, now);
    compressorNode.attack.setValueAtTime(0.005, now);
    compressorNode.release.setValueAtTime(0.2, now);
  } else {
    // Transparent bypass settings
    compressorNode.threshold.setValueAtTime(0, now);
    compressorNode.knee.setValueAtTime(0, now);
    compressorNode.ratio.setValueAtTime(1, now);
  }
}

export function triggerFadeInIfCrossfade() {
  const secs = Number(state.config.crossfade_secs || 0);
  if (!fadeGainNode || !audioCtx) return;
  const now = audioCtx.currentTime;
  fadeGainNode.gain.cancelScheduledValues(now);
  if (secs > 0) {
    fadeGainNode.gain.setValueAtTime(0.05, now);
    fadeGainNode.gain.linearRampToValueAtTime(1.0, now + Math.min(secs, 3));
  } else {
    fadeGainNode.gain.setValueAtTime(1.0, now);
  }
}

export function handleCrossfadeTick(currentTime, duration) {
  const secs = Number(state.config.crossfade_secs || 0);
  if (secs <= 0 || !state.isPlaying || state.repeatMode === "one") return;
  const effectiveDur = getEffectiveTrackDuration(dom["audio-player"], getCurrentTrack()) || duration;
  if (!Number.isFinite(effectiveDur) || effectiveDur < secs + 4) return;

  const remaining = effectiveDur - currentTime;
  const current = getCurrentTrack();
  if (!current) return;
  const trackKey = `${state.queueIndex}:${current.id}`;

  if (remaining <= secs && remaining > 0.15 && state.crossfadeTriggeredKey !== trackKey) {
    const hasNext = peekNextIndex(true) !== -1 || state.config.autoplay_radio;
    if (!hasNext) return;

    state.crossfadeTriggeredKey = trackKey;
    if (fadeGainNode && audioCtx) {
      const now = audioCtx.currentTime;
      fadeGainNode.gain.cancelScheduledValues(now);
      fadeGainNode.gain.setValueAtTime(fadeGainNode.gain.value, now);
      fadeGainNode.gain.linearRampToValueAtTime(0.05, now + Math.max(0.4, remaining - 0.15));
    }
    setTimeout(() => {
      if (state.crossfadeTriggeredKey === trackKey && state.isPlaying) {
        playNext(true);
      }
    }, Math.max(250, (remaining - 0.2) * 1000));
  }
}

export function ensureWebAudioGraph() {
  if (webAudioFailed || audioCtx) {
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return Boolean(analyserNode);
  }

  try {
    const audio = dom["audio-player"];
    if (!audio) return false;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;

    audioCtx = new Ctx();
    mediaSource = audioCtx.createMediaElementSource(audio);

    eqFilters = EQ_BANDS.map((band, idx) => {
      const f = audioCtx.createBiquadFilter();
      f.type = idx === 0 ? "lowshelf" : idx === EQ_BANDS.length - 1 ? "highshelf" : "peaking";
      f.frequency.value = band.freq;
      f.Q.value = 1.0;
      f.gain.value = Number(state.config.eq_gains?.[idx] || 0);
      return f;
    });

    compressorNode = audioCtx.createDynamicsCompressor();
    applyVolumeNormalization(Boolean(state.config.volume_normalization ?? true));

    fadeGainNode = audioCtx.createGain();
    fadeGainNode.gain.value = 1.0;

    analyserNode = audioCtx.createAnalyser();
    analyserNode.fftSize = 256;
    analyserNode.smoothingTimeConstant = 0.78;
    freqByteBuf = new Uint8Array(analyserNode.frequencyBinCount);

    let prev = mediaSource;
    for (const filter of eqFilters) {
      prev.connect(filter);
      prev = filter;
    }
    prev.connect(compressorNode);
    compressorNode.connect(fadeGainNode);
    fadeGainNode.connect(analyserNode);
    analyserNode.connect(audioCtx.destination);
    return true;
  } catch {
    webAudioFailed = true;
    return false;
  }
}

export function applyEqGains(gains) {
  if (!Array.isArray(gains) || gains.length !== EQ_BANDS.length) return;
  for (let i = 0; i < eqFilters.length; i++) {
    eqFilters[i].gain.value = Number(gains[i] || 0);
  }
}

/**
 * Fills `target` (Float32Array of length N, values 0..1) from real audio frequencies.
 * Returns true if real audio signal is present, false if caller should use ambient fallback.
 */
export function getRealFrequencyBins(target) {
  if (!analyserNode || !freqByteBuf || !state.isPlaying) return false;
  analyserNode.getByteFrequencyData(freqByteBuf);

  let energySum = 0;
  const binCount = freqByteBuf.length;
  for (let i = 0; i < binCount; i++) energySum += freqByteBuf[i];
  if (energySum < 8) return false;

  const usableBins = Math.min(binCount, 96);
  for (let i = 0; i < target.length; i++) {
    const start = Math.floor((i / target.length) * usableBins);
    const end = Math.max(start + 1, Math.floor(((i + 1) / target.length) * usableBins));
    let sum = 0;
    for (let j = start; j < end && j < binCount; j++) {
      sum += freqByteBuf[j];
    }
    const avg = sum / Math.max(1, end - start) / 255;
    target[i] += (avg - target[i]) * 0.38;
  }
  return true;
}

/* ---------------- LIKED SONGS ("TUS ME GUSTA") ---------------- */

export function getLikedPlaylist() {
  return state.library.playlists.find((p) => p.id === LIKED_PLAYLIST_ID) || null;
}

export function isTrackLiked(trackId) {
  if (!trackId) return false;
  const liked = getLikedPlaylist();
  return Boolean(liked && liked.tracks.some((t) => t.id === trackId));
}

export async function toggleLikeTrack(track) {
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
    if (dom["player-like-btn"] && !dom["player-like-btn"].classList.contains("hidden")) {
      spawnElementBurst(dom["player-like-btn"], { count: 9, spread: 54 });
      spawnComicCallout(dom["player-like-btn"], "★ ME GUSTA!");
    }
  }

  await saveLibraryNow();
  hooks.onSidebarChanged();
  updatePlayerControlsUI();
  hooks.onViewsNeedTrackHighlight();
}

/* ---------------- QUEUE, SHUFFLE BAG & PLAYBACK ---------------- */

export function getCurrentTrack() {
  if (state.queueIndex >= 0 && state.queueIndex < state.queue.length) {
    return state.queue[state.queueIndex];
  }
  return null;
}

/** Fisher-Yates shuffle bag so songs don't repeat prematurely. */
export function rebuildShuffleBag() {
  const indices = [];
  for (let i = 0; i < state.queue.length; i++) {
    if (i !== state.queueIndex) indices.push(i);
  }
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  state.shuffleBag = indices;
}

export function peekNextIndex(autoAdvance = false) {
  if (state.queue.length === 0) return -1;
  if (state.shuffle && state.queue.length > 1) {
    const validBag = state.shuffleBag.filter(
      (idx) => idx >= 0 && idx < state.queue.length && idx !== state.queueIndex
    );
    if (validBag.length > 0) return validBag[0];
    if (state.repeatMode === "all" || !autoAdvance) {
      rebuildShuffleBag();
      return state.shuffleBag.length > 0 ? state.shuffleBag[0] : -1;
    }
    return -1;
  }

  const next = state.queueIndex + 1;
  if (next < state.queue.length) return next;
  if (state.repeatMode === "all" || !autoAdvance) return 0;
  return -1;
}

function consumeNextIndex(autoAdvance = false) {
  if (state.queue.length === 0) return -1;
  if (state.shuffle && state.queue.length > 1) {
    state.shuffleBag = state.shuffleBag.filter(
      (idx) => idx >= 0 && idx < state.queue.length && idx !== state.queueIndex
    );
    if (state.shuffleBag.length === 0) {
      if (state.repeatMode === "all" || !autoAdvance) {
        rebuildShuffleBag();
      } else {
        return -1;
      }
    }
    return state.shuffleBag.length > 0 ? state.shuffleBag.shift() : -1;
  }

  const next = state.queueIndex + 1;
  if (next < state.queue.length) return next;
  if (state.repeatMode === "all" || !autoAdvance) return 0;
  return -1;
}

/* ---------------- IOS WKWEBVIEW AUDIO UNLOCK ---------------- */

// Tiny 44-byte silent PCM WAV used once on the very first touch gesture on iOS WKWebView
// so `audio.play()` after an async Rust `invoke("get_stream_url")` never fails with NotAllowedError.
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

let iosAudioUnlocked = false;

export function installIosAudioUnlock() {
  if (iosAudioUnlocked) return;
  const unlock = () => {
    if (iosAudioUnlocked) return;
    const audio = dom["audio-player"];
    if (!audio) return;
    iosAudioUnlocked = true;
    if (!audio.src) {
      try {
        audio.src = SILENT_WAV_DATA_URI;
        const p = audio.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            if (audio.src === SILENT_WAV_DATA_URI) {
              audio.pause();
              audio.removeAttribute("src");
              audio.load();
            }
          }).catch(() => {
            iosAudioUnlocked = false;
          });
        }
      } catch {
        iosAudioUnlocked = false;
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  };

  window.addEventListener("touchstart", unlock, { passive: true, capture: true });
  window.addEventListener("pointerdown", unlock, { passive: true, capture: true });
}

/* ---------------- MEDIA SESSION API (KEYBOARD KEYS, WINDOWS & IPHONE LOCK SCREEN) ---------------- */

/**
 * Returns the true playable duration in seconds, guarding against the iOS AVFoundation
 * fragmented-MP4 bug where `audio.duration` is occasionally reported as 2x the real length.
 */
export function getEffectiveTrackDuration(audio = dom["audio-player"], track = getCurrentTrack()) {
  const rawDur = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
  let expected = Number(track?.duration_secs) || 0;
  if (!expected && typeof track?.duration === "string" && track.duration.includes(":")) {
    const parts = track.duration.split(":").map((p) => Number(p));
    if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
      expected = parts[0] * 60 + parts[1];
    } else if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      expected = parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
  }
  if (expected > 10 && rawDur > expected * 1.65) {
    return expected;
  }
  return rawDur || expected || 0;
}

export function isDoubledDurationBug(audio = dom["audio-player"], track = getCurrentTrack()) {
  const rawDur = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
  const eff = getEffectiveTrackDuration(audio, track);
  return eff > 10 && rawDur > eff * 1.65;
}

let lastPositionSyncMs = 0;

export function updateMediaSessionPositionState(force = false) {
  if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") {
    return;
  }
  const now = Date.now();
  if (!force && now - lastPositionSyncMs < 1000) return;
  const audio = dom["audio-player"];
  const duration = getEffectiveTrackDuration(audio, getCurrentTrack());
  if (!audio || duration <= 0) return;
  const position = Math.max(0, Math.min(duration, Number(audio.currentTime) || 0));
  lastPositionSyncMs = now;
  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: audio.playbackRate || 1,
      position,
    });
  } catch {}
}

export function setupMediaSessionHandlers() {
  if (!("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession;
  try {
    ms.setActionHandler("play", () => {
      const audio = dom["audio-player"];
      if (audio?.paused) togglePlayPause();
    });
    ms.setActionHandler("pause", () => {
      const audio = dom["audio-player"];
      if (audio && !audio.paused) togglePlayPause();
    });
    ms.setActionHandler("previoustrack", () => playPrev());
    ms.setActionHandler("nexttrack", () => playNext(false));
    ms.setActionHandler("seekbackward", (details) => {
      const audio = dom["audio-player"];
      if (audio && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.max(0, audio.currentTime - (details.seekOffset || 5));
      }
    });
    ms.setActionHandler("seekforward", (details) => {
      const audio = dom["audio-player"];
      if (audio && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.min(audio.duration, audio.currentTime + (details.seekOffset || 5));
      }
    });
    ms.setActionHandler("seekto", (details) => {
      const audio = dom["audio-player"];
      if (audio && Number.isFinite(details.seekTime) && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.max(0, Math.min(audio.duration, details.seekTime));
      }
    });
  } catch {}
}

export function updateMediaSessionMetadata(track) {
  if (!("mediaSession" in navigator)) return;
  try {
    if (!track) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = "none";
      return;
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || "Sin título",
      artist: track.artist || "VelvetBeat",
      album: "VelvetBeat",
      artwork: track.thumbnail ? [{ src: track.thumbnail, sizes: "512x512" }] : [],
    });
    navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
  } catch {}
}

/* ---------------- OPTIMIZED PLAYER UI UPDATES ---------------- */

export function updateVolumeUI() {
  const audio = dom["audio-player"];
  if (!audio) return;
  const vol = state.config.muted ? 0 : state.config.volume;
  try {
    audio.volume = vol;
  } catch {}
  audio.muted = state.config.muted;
  if (dom["volume-slider"]) {
    dom["volume-slider"].value = Math.round(vol * 100);
    updateSliderFill(dom["volume-slider"], vol * 100);
  }
  dom["icon-vol-high"]?.classList.toggle("hidden", state.config.muted || vol === 0);
  dom["icon-vol-mute"]?.classList.toggle("hidden", !state.config.muted && vol > 0);
}

export function updatePlayerControlsUI() {
  const current = getCurrentTrack();
  if (current) {
    dom["player-cover"].src = current.thumbnail || "";
    dom["player-cover"].classList.toggle("hidden", !current.thumbnail);
    dom["player-cover-placeholder"].classList.toggle("hidden", Boolean(current.thumbnail));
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

  document.body.classList.toggle("is-playing", Boolean(state.isPlaying));

  dom["icon-loading"].classList.toggle("hidden", !state.isResolvingStream);
  dom["icon-play"].classList.toggle("hidden", state.isResolvingStream || state.isPlaying);
  dom["icon-pause"].classList.toggle("hidden", state.isResolvingStream || !state.isPlaying);

  dom["btn-shuffle"].classList.toggle("accent-text", state.shuffle);
  dom["btn-shuffle"].classList.toggle("text-zinc-400", !state.shuffle);
  dom["immersive-shuffle-btn"]?.classList.toggle("accent-text", state.shuffle);
  dom["immersive-shuffle-btn"]?.classList.toggle("text-zinc-400", !state.shuffle);

  dom["btn-repeat"].classList.toggle("accent-text", state.repeatMode !== "off");
  dom["btn-repeat"].classList.toggle("text-zinc-400", state.repeatMode === "off");
  dom["repeat-one-badge"].classList.toggle("hidden", state.repeatMode !== "one");
  dom["immersive-repeat-btn"]?.classList.toggle("accent-text", state.repeatMode !== "off");
  dom["immersive-repeat-btn"]?.classList.toggle("text-zinc-400", state.repeatMode === "off");
  dom["immersive-repeat-one-badge"]?.classList.toggle("hidden", state.repeatMode !== "one");

  const radioOn = Boolean(state.config.autoplay_radio);
  dom["btn-toggle-radio"].classList.toggle("accent-text", radioOn);
  dom["btn-toggle-radio"].classList.toggle("accent-border", radioOn);
  dom["btn-toggle-radio"].classList.toggle("text-zinc-400", !radioOn);
  dom["btn-toggle-radio"].classList.toggle("border-white/10", !radioOn);
  dom["btn-toggle-radio"].title = radioOn
    ? "Radio automática: Activada (seguirá poniendo canciones parecidas)"
    : "Radio automática: Desactivada";
  dom["immersive-radio-btn"]?.classList.toggle("accent-text", radioOn);
  dom["immersive-radio-btn"]?.classList.toggle("accent-border", radioOn);
  dom["immersive-radio-btn"]?.classList.toggle("text-zinc-300", !radioOn);

  updateVolumeUI();
  updateMediaSessionMetadata(current);
  updateMediaSessionPositionState(true);
  hooks.onImmersiveSync();
}

/* ---------------- QUEUE DRAWER (WITH DRAG & DROP REORDERING) ---------------- */

export function renderQueueDrawer() {
  const nowEl = dom["queue-now-playing"];
  const listEl = dom["queue-upcoming-list"];
  if (!nowEl || !listEl) return;

  const current = getCurrentTrack();

  if (!current) {
    nowEl.innerHTML = `<div class="text-xs text-zinc-500 px-1">Ninguna canción activa</div>`;
  } else {
    nowEl.innerHTML = `
      <div class="flex items-center gap-2.5 p-2 rounded-lg bg-white/10 border border-white/10">
        <img src="${escapeHtml(current.thumbnail)}" alt="" class="w-10 h-10 rounded object-cover shrink-0 bg-zinc-800" />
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
    .slice(0, 120)
    .map(
      ({ track, idx }) => `
        <div
          draggable="true"
          data-q-idx="${idx}"
          class="queue-item group flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer"
        >
          <span class="text-zinc-600 group-hover:text-zinc-400 text-xs cursor-grab select-none" title="Arrastra para reordenar">⋮⋮</span>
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

  let dragFromQueueIdx = null;
  listEl.querySelectorAll(".queue-item").forEach((el) => {
    const qIdx = Number(el.dataset.qIdx);
    el.addEventListener("click", () => playQueueIndex(qIdx));

    el.addEventListener("dragstart", (e) => {
      dragFromQueueIdx = qIdx;
      el.classList.add("dragging-row");
      e.dataTransfer.effectAllowed = "move";
    });
    el.addEventListener("dragend", () => {
      el.classList.remove("dragging-row");
      listEl.querySelectorAll(".drag-over-row").forEach((r) => r.classList.remove("drag-over-row"));
    });
    el.addEventListener("dragover", (e) => {
      e.preventDefault();
      el.classList.add("drag-over-row");
    });
    el.addEventListener("dragleave", () => {
      el.classList.remove("drag-over-row");
    });
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      el.classList.remove("drag-over-row");
      if (dragFromQueueIdx === null || dragFromQueueIdx === qIdx) return;
      const [moved] = state.queue.splice(dragFromQueueIdx, 1);
      const targetIdx = dragFromQueueIdx < qIdx ? qIdx - 1 : qIdx;
      state.queue.splice(targetIdx, 0, moved);
      dragFromQueueIdx = null;
      renderQueueDrawer();
    });
  });

  listEl.querySelectorAll("[data-q-remove]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.qRemove);
      state.queue.splice(idx, 1);
      if (state.shuffle) rebuildShuffleBag();
      renderQueueDrawer();
    });
  });
}

/* ---------------- STREAM RESOLUTION & PLAYBACK ---------------- */

async function recordTrackHistory(track) {
  state.library.history = [
    track,
    ...state.library.history.filter((t) => t.id !== track.id),
  ].slice(0, 50);
  hooks.onTrackPlayed(track);
  await saveLibraryNow();
}

let lastStatsTrackId = null;
let lastStatsTime = 0;
let pendingStatsSecs = 0;

export function handleListeningStatsTick(currentTime) {
  const cur = getCurrentTrack();
  if (!cur || !state.isPlaying || !Number.isFinite(currentTime)) return;
  if (cur.id !== lastStatsTrackId) {
    lastStatsTrackId = cur.id;
    lastStatsTime = currentTime;
    pendingStatsSecs = 0;
    return;
  }
  const delta = currentTime - lastStatsTime;
  lastStatsTime = currentTime;
  if (delta > 0 && delta < 5) {
    pendingStatsSecs += delta;
    if (pendingStatsSecs >= 10) {
      const whole = Math.floor(pendingStatsSecs);
      pendingStatsSecs -= whole;
      hooks.onListeningSeconds(cur, whole);
    }
  }
}

export async function ensureTrackResolved(track) {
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

export const savePlaybackSessionDebounced = debounce(async () => {
  const audio = dom["audio-player"];
  const queueSlice = state.queue.slice(0, 200);
  const clampedIdx =
    state.queueIndex >= 0 && state.queueIndex < queueSlice.length ? state.queueIndex : -1;

  state.library.playback_session = {
    queue: queueSlice,
    queue_index: clampedIdx,
    position_secs: Number.isFinite(audio?.currentTime) ? Math.floor(audio.currentTime) : 0,
    shuffle: Boolean(state.shuffle),
    repeat_mode: state.repeatMode || "off",
  };
  await saveLibraryNow({ skipCloudPush: true });
}, 2500);

export function restorePlaybackSession() {
  const sess = state.library.playback_session;
  if (!sess || !Array.isArray(sess.queue) || sess.queue.length === 0) return;

  state.queue = sess.queue.map((t) => ({ ...t }));
  state.queueIndex =
    sess.queue_index >= 0 && sess.queue_index < state.queue.length ? sess.queue_index : 0;
  state.shuffle = Boolean(sess.shuffle);
  state.repeatMode = ["off", "all", "one"].includes(sess.repeat_mode) ? sess.repeat_mode : "off";
  state.pendingRestorePosition = Number(sess.position_secs || 0);
  if (state.shuffle) rebuildShuffleBag();

  updatePlayerControlsUI();
  renderQueueDrawer();
}

export async function tryAutoSkipAfterError(failedTitle) {
  state.consecutiveErrors = (state.consecutiveErrors || 0) + 1;
  const hasNext = peekNextIndex(true) !== -1 || state.config.autoplay_radio;
  if (hasNext && state.consecutiveErrors < 3) {
    showToast(`No se pudo cargar "${failedTitle}". Pasando a la siguiente canción...`, true, 3200);
    setTimeout(() => {
      playNext(true);
    }, 650);
    return true;
  }
  return false;
}

export async function playQueueIndex(index, { pushHistory = true, startPosition = 0 } = {}) {
  if (index < 0 || index >= state.queue.length) return;
  if (pushHistory && state.queueIndex >= 0 && state.queueIndex !== index) {
    state.playHistoryStack.push(state.queueIndex);
    if (state.playHistoryStack.length > 50) state.playHistoryStack.shift();
  }

  state.queueIndex = index;
  const track = state.queue[index];
  const token = ++state.playRequestToken;

  state.isResolvingStream = true;
  state.preloadedForTrackKey = null;
  state.crossfadeTriggeredKey = null;
  state.retriedTrackId = null;
  state.pendingRestorePosition = 0;
  updatePlayerControlsUI();
  triggerTrackCutin(track);
  renderQueueDrawer();
  hooks.onViewsNeedTrackHighlight();

  // Trigger lyrics loading in parallel if lyrics drawer or immersive lyrics are open
  renderLyricsViews(track);
  if (state.rightDrawerMode === "lyrics" || (state.immersiveOpen && state.immersiveShowLyrics)) {
    loadLyricsForTrack(track);
  }

  try {
    const videoId = await ensureTrackResolved(track);
    if (token !== state.playRequestToken) return;

    const streamUrl = await invoke("get_stream_url", { videoId });
    if (token !== state.playRequestToken) return;

    const audio = dom["audio-player"];
    if (streamUrl.startsWith("http://127.0.0.1")) {
      audio.crossOrigin = "anonymous";
      ensureWebAudioGraph();
    } else {
      audio.removeAttribute("crossorigin");
    }
    audio.src = streamUrl;
    if (startPosition > 0) {
      const seekOnReady = () => {
        if (token === state.playRequestToken && Number.isFinite(audio.duration) && audio.duration > startPosition) {
          audio.currentTime = startPosition;
        }
      };
      audio.addEventListener("loadedmetadata", seekOnReady, { once: true });
    }
    triggerFadeInIfCrossfade();
    await audio.play();

    state.isResolvingStream = false;
    state.isPlaying = true;
    state.consecutiveErrors = 0;
    await recordTrackHistory(track);
    savePlaybackSessionDebounced();
    updatePlayerControlsUI();
    renderQueueDrawer();
    hooks.onViewsNeedTrackHighlight();

    // Immediately warm the next track's stream URL in the background for zero-delay transitions
    const nextIdx = peekNextIndex(false);
    if (nextIdx >= 0 && state.queue[nextIdx]) {
      preloadTrackQuietly(state.queue[nextIdx].id);
    }
  } catch (err) {
    if (token !== state.playRequestToken) return;
    state.lastHandledErrorToken = token;
    state.isResolvingStream = false;
    state.isPlaying = false;
    updatePlayerControlsUI();
    const skipped = await tryAutoSkipAfterError(track.title);
    if (!skipped) {
      showToast(`No se pudo reproducir "${track.title}": ${err}`, true);
    }
  }
}

/** Auto-recovers once if a cached YouTube stream URL expired mid-session. */
export async function retryCurrentTrackFreshStream() {
  const current = getCurrentTrack();
  if (!current || !current.id || current.id.startsWith("sp:")) return false;
  if (state.retriedTrackId === current.id) return false;

  state.retriedTrackId = current.id;
  const resumePos = Number.isFinite(dom["audio-player"]?.currentTime)
    ? dom["audio-player"].currentTime
    : 0;

  try {
    showToast("Reconectando el audio de la canción...");
    await invoke("invalidate_stream_cache", { videoId: current.id });
    const freshUrl = await invoke("get_stream_url", { videoId: current.id });
    const audio = dom["audio-player"];
    if (freshUrl.startsWith("http://127.0.0.1")) {
      audio.crossOrigin = "anonymous";
    } else {
      audio.removeAttribute("crossorigin");
    }
    audio.src = freshUrl;
    if (resumePos > 1) {
      audio.addEventListener(
        "loadedmetadata",
        () => {
          if (Number.isFinite(audio.duration) && audio.duration > resumePos) {
            audio.currentTime = resumePos;
          }
        },
        { once: true }
      );
    }
    await audio.play();
    state.isResolvingStream = false;
    state.isPlaying = true;
    state.consecutiveErrors = 0;
    updatePlayerControlsUI();
    return true;
  } catch {
    return false;
  }
}

export function playListFromIndex(tracks, startIndex = 0, forceShuffle = false) {
  if (!tracks || tracks.length === 0) return;
  state.queue = tracks.map((t) => ({ ...t }));
  state.playHistoryStack = [];
  if (forceShuffle) {
    state.shuffle = true;
    startIndex = Math.floor(Math.random() * state.queue.length);
  }
  state.queueIndex = startIndex;
  if (state.shuffle) {
    rebuildShuffleBag();
  }
  playQueueIndex(startIndex, { pushHistory: false });
}

export function enqueueTrack(track) {
  state.queue.push({ ...track });
  if (state.shuffle) rebuildShuffleBag();
  renderQueueDrawer();
  showToast(`Añadida al final de la cola: ${track.title}`);
  if (state.queueIndex === -1) {
    playQueueIndex(0, { pushHistory: false });
  }
}

export function enqueueTrackNext(track) {
  if (state.queueIndex === -1) {
    enqueueTrack(track);
    return;
  }
  const insertPos = state.queueIndex + 1;
  state.queue.splice(insertPos, 0, { ...track });
  if (state.shuffle) {
    // Shift indices in bag >= insertPos and put the newly added track at the front
    state.shuffleBag = [
      insertPos,
      ...state.shuffleBag.map((idx) => (idx >= insertPos ? idx + 1 : idx)),
    ];
  }
  renderQueueDrawer();
  showToast(`Sonará a continuación: ${track.title}`);
}

export function togglePlayPause() {
  const audio = dom["audio-player"];
  const current = getCurrentTrack();
  if (!current) {
    if (state.queue.length > 0) {
      playQueueIndex(0, { pushHistory: false });
    } else if (state.library.history.length > 0) {
      playListFromIndex(state.library.history, 0);
    }
    return;
  }

  if (state.isResolvingStream) return;
  if (!audio.src) {
    const resumePos = state.pendingRestorePosition || 0;
    playQueueIndex(state.queueIndex, { pushHistory: false, startPosition: resumePos });
    return;
  }

  if (audio.src.startsWith("http://127.0.0.1")) {
    ensureWebAudioGraph();
  }
  if (audio.paused) {
    audio.play().catch((err) => showToast(`No se pudo reanudar: ${err}`, true));
  } else {
    audio.pause();
    savePlaybackSessionDebounced();
  }
}

export async function fetchAndAppendRadioTracks() {
  if (state.isFetchingRadio) return 0;
  state.isFetchingRadio = true;
  try {
    const seed =
      getCurrentTrack() || state.queue[state.queue.length - 1] || state.library.history[0];
    const excludeIds = Array.from(
      new Set([
        ...state.queue.map((t) => t.id),
        ...state.library.history.slice(0, 25).map((t) => t.id),
      ])
    );

    const tracks = await invoke("get_radio_tracks", {
      seedVideoId: seed?.id && !seed.id.startsWith("sp:") ? seed.id : null,
      seedTitle: seed?.title || "",
      seedArtist: seed?.artist || "",
      profile: state.config.profile,
      excludeIds,
    });

    if (Array.isArray(tracks) && tracks.length > 0) {
      const startNewIdx = state.queue.length;
      state.queue.push(...tracks);
      if (state.shuffle) {
        for (let i = 0; i < tracks.length; i++) {
          state.shuffleBag.push(startNewIdx + i);
        }
      }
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

export async function playNext(autoAdvance = false) {
  let nextIdx = consumeNextIndex(autoAdvance);
  if (nextIdx === -1 && state.config.autoplay_radio) {
    showToast("Radio automática: buscando canciones parecidas...");
    const added = await fetchAndAppendRadioTracks();
    if (added > 0) {
      nextIdx = state.queueIndex + 1;
    }
  }

  if (nextIdx === -1 || nextIdx >= state.queue.length) {
    state.isPlaying = false;
    updatePlayerControlsUI();
    return;
  }
  playQueueIndex(nextIdx);
}

export function playPrev() {
  const audio = dom["audio-player"];
  if (audio && audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  if (state.queue.length === 0) return;

  if (state.playHistoryStack.length > 0) {
    const prevIdx = state.playHistoryStack.pop();
    if (prevIdx >= 0 && prevIdx < state.queue.length) {
      playQueueIndex(prevIdx, { pushHistory: false });
      return;
    }
  }

  const prevIdx = state.queueIndex > 0 ? state.queueIndex - 1 : state.queue.length - 1;
  playQueueIndex(prevIdx, { pushHistory: false });
}

const preloadedHoverIds = new Set();

export function preloadTrackQuietly(videoId) {
  if (!videoId || videoId.startsWith("sp:") || preloadedHoverIds.has(videoId)) return;
  preloadedHoverIds.add(videoId);
  if (preloadedHoverIds.size > 80) {
    const first = preloadedHoverIds.values().next().value;
    if (first) preloadedHoverIds.delete(first);
  }
  invoke("preload_track", { videoId }).catch(() => {});
}

export function maybePreloadNextTrack() {
  const current = getCurrentTrack();
  if (!current) return;
  const trackKey = `${state.queueIndex}:${current.id}`;
  if (state.preloadedForTrackKey === trackKey) return;

  const audio = dom["audio-player"];
  const threshold = audio.duration && audio.duration < 15 ? 3 : 10;
  if (audio.currentTime < threshold) return;

  state.preloadedForTrackKey = trackKey;
  const nextIdx = peekNextIndex(true);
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

/* ---------------- DISCORD RICH PRESENCE ---------------- */

export function setDiscordStatusBadge(status) {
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

export async function syncDiscordPresence(showFeedback = false) {
  if (state.platform?.isMobile) {
    return;
  }
  if (!state.config.discord_rpc_enabled) {
    try {
      const st = await invoke("clear_discord_presence");
      setDiscordStatusBadge(st);
    } catch {}
    return;
  }

  const current = getCurrentTrack();
  const audio = dom["audio-player"];
  const payload = current
    ? {
        client_id: "",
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
        client_id: "",
        title: "Explorando música",
        artist: "VelvetBeat",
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
