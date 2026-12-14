import { dom, hexToRgb, state } from "./state.js";
import { getCurrentTrack, getRealFrequencyBins, isTrackLiked } from "./audio.js";
import { loadLyricsForTrack, renderLyricsViews } from "./lyrics.js";

export function updateImmersiveUI() {
  const current = getCurrentTrack();
  if (current) {
    dom["immersive-cover"].src = current.thumbnail || "";
    dom["immersive-cover"].classList.toggle("hidden", !current.thumbnail);
    dom["immersive-cover-placeholder"].classList.toggle("hidden", Boolean(current.thumbnail));
    dom["immersive-bg-img"].style.backgroundImage = current.thumbnail
      ? `url("${current.thumbnail.replace(/"/g, '\\"')}")`
      : "";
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

  if (dom["immersive-art-panel"] && dom["immersive-lyrics-panel"]) {
    dom["immersive-art-panel"].classList.toggle("hidden", state.immersiveShowLyrics);
    dom["immersive-lyrics-panel"].classList.toggle("hidden", !state.immersiveShowLyrics);
  }
  if (dom["immersive-lyrics-toggle"]) {
    dom["immersive-lyrics-toggle"].classList.toggle("accent-bg", state.immersiveShowLyrics);
    dom["immersive-lyrics-toggle"].classList.toggle("bg-white/10", !state.immersiveShowLyrics);
  }
}

export function resizeImmersiveCanvas() {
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

export function setVisualizerMode(mode) {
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
  const accentHex =
    getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#1DB954";
  const { r, g, b } = hexToRgb(accentHex);
  const t = ts * 0.001;
  const trackPhase = (audio.currentTime || 0) * 2.4;
  const volFactor = state.config.muted ? 0.12 : Math.max(0.25, state.config.volume);
  const energy = state.isPlaying ? volFactor : 0.08;

  const bars = state.vizBars;
  const peaks = state.vizPeaks;
  const count = bars.length;

  // Prefer real Web Audio API frequency spectrum; gracefully fall back to smooth ambient motion
  const hasRealAudio = getRealFrequencyBins(bars);
  let bassAvg = 0;

  for (let i = 0; i < count; i++) {
    if (!hasRealAudio) {
      const norm = i / (count - 1);
      const mirror = 1 - Math.abs(norm * 2 - 1);
      const beat = state.isPlaying
        ? Math.pow(0.5 + 0.5 * Math.sin(trackPhase * 2.1 + t * 2.4), 2.2) * (1 - norm * 0.45)
        : 0.04;
      const harmonic =
        0.42 * Math.sin(t * 3.1 + i * 0.34 + trackPhase) +
        0.33 * Math.cos(t * 5.3 - i * 0.52 + trackPhase * 1.3) +
        0.25 * Math.sin(t * 8.2 + i * 0.87);
      const target = Math.max(
        0.03,
        Math.min(1, (0.2 + mirror * 0.4 + beat * 0.42 + harmonic * 0.26) * energy)
      );
      bars[i] += (target - bars[i]) * (state.isPlaying ? 0.24 : 0.08);
    }

    if (bars[i] > peaks[i]) {
      peaks[i] = bars[i];
    } else {
      peaks[i] = Math.max(0, peaks[i] - 0.009);
    }
    if (i < 10) bassAvg += bars[i];
  }
  bassAvg /= 10;

  // Album cover pulse synchronized with real bass energy
  if (dom["immersive-cover-shell"] && !state.immersiveShowLyrics) {
    const scale = state.isPlaying ? 1 + bassAvg * 0.055 : 1;
    dom["immersive-cover-shell"].style.transform = `scale(${scale.toFixed(4)})`;
    dom["immersive-cover-shell"].style.boxShadow = `0 25px 70px rgba(${r}, ${g}, ${b}, ${(
      0.22 +
      bassAvg * 0.4
    ).toFixed(2)})`;
  }

  if (state.visualizerMode === "bars") {
    const usableW = Math.min(w * 0.86, 1180);
    const startX = (w - usableW) / 2;
    const gap = 4;
    const barW = Math.max(3, usableW / count - gap);
    const maxBarH = h * 0.32;
    const baseY = h - 18;

    const grad = ctx.createLinearGradient(0, baseY - maxBarH, 0, baseY);
    grad.addColorStop(0, "rgba(255, 255, 255, 0.92)");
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

      const peakY = baseY - Math.max(6, peaks[i] * maxBarH) - 4;
      ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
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
        const mod = 0.45 + bars[binIdx] * 1.25;
        const y =
          centerY +
          Math.sin(x * freq + speed) * amp * mod +
          Math.cos(x * freq * 1.7 - speed * 0.8) * (amp * 0.35);
        ctx.lineTo(x, y);
      }
      ctx.strokeStyle =
        l === 0
          ? "rgba(255, 255, 255, 0.72)"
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
      const len = 12 + bin * Math.min(w, h) * 0.18;
      const x1 = Math.cos(angle) * baseRadius;
      const y1 = Math.sin(angle) * baseRadius;
      const x2 = Math.cos(angle) * (baseRadius + len);
      const y2 = Math.sin(angle) * (baseRadius + len);

      ctx.strokeStyle = i % 3 === 0 ? "rgba(255, 255, 255, 0.85)" : `rgba(${r}, ${g}, ${b}, 0.88)`;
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

export function openImmersiveMode() {
  state.immersiveOpen = true;
  dom["immersive-overlay"].classList.remove("hidden");
  updateImmersiveUI();
  resizeImmersiveCanvas();
  if (state.immersiveShowLyrics) {
    const cur = getCurrentTrack();
    renderLyricsViews(cur);
    if (cur) loadLyricsForTrack(cur);
  }
  if (!state.vizRafId) {
    state.vizRafId = requestAnimationFrame(drawVisualizerFrame);
  }
}

export function closeImmersiveMode() {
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

export function toggleImmersiveMode() {
  if (state.immersiveOpen) {
    closeImmersiveMode();
  } else {
    openImmersiveMode();
  }
}

export function toggleImmersiveLyrics() {
  state.immersiveShowLyrics = !state.immersiveShowLyrics;
  updateImmersiveUI();
  if (state.immersiveShowLyrics) {
    const cur = getCurrentTrack();
    renderLyricsViews(cur);
    if (cur) loadLyricsForTrack(cur);
  }
}
