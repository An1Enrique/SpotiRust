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
    btn.classList.toggle("persona-viz-active", active);
    btn.classList.toggle("bg-white/15", active);
    btn.classList.toggle("text-white", active);
    btn.classList.toggle("border-white/20", active);
    btn.classList.toggle("bg-white/5", !active);
    btn.classList.toggle("text-zinc-300", !active);
    btn.classList.toggle("border-white/10", !active);
  });
}

function drawVizStar(ctx, cx, cy, outerR, innerR, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? outerR : innerR;
    const angle = rot + (i * Math.PI) / 5 - Math.PI / 2;
    const x = cx + Math.cos(angle) * rad;
    const y = cy + Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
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
    getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#E60012";
  const secHex =
    getComputedStyle(document.body).getPropertyValue("--persona-secondary").trim() || "#FFE600";
  const { r, g, b } = hexToRgb(accentHex);
  const sec = hexToRgb(secHex);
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

  // Album cover pulse & Persona dynamic tilt synchronized with real bass energy
  if (dom["immersive-cover-shell"] && !state.immersiveShowLyrics) {
    const scale = state.isPlaying ? 1 + bassAvg * 0.068 : 1;
    const tilt = state.isPlaying ? Math.sin(t * 2.1) * (1.8 + bassAvg * 3.5) : -2;
    dom["immersive-cover-shell"].style.transform = `scale(${scale.toFixed(4)}) rotate(${tilt.toFixed(2)}deg)`;
    dom["immersive-cover-shell"].style.boxShadow = `10px 10px 0 rgba(${r}, ${g}, ${b}, 0.95), 16px 16px 0 #000000, 0 0 ${(
      26 +
      bassAvg * 48
    ).toFixed(0)}px rgba(${r}, ${g}, ${b}, ${(0.35 + bassAvg * 0.5).toFixed(2)})`;
  }

  if (state.visualizerMode === "persona") {
    const cx = w / 2;
    const cy = h * 0.43;
    const maxR = Math.hypot(w, h) * 0.65;

    // 1. Rotating Persona starburst comic sunbeams
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * (0.14 + bassAvg * 0.12));
    const beamCount = 16;
    for (let i = 0; i < beamCount; i++) {
      const a1 = (i / beamCount) * Math.PI * 2;
      const a2 = a1 + (Math.PI / beamCount) * (0.55 + bassAvg * 0.4);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, maxR, a1, a2);
      ctx.closePath();
      ctx.fillStyle =
        i % 2 === 0
          ? `rgba(${r}, ${g}, ${b}, ${(0.1 + bassAvg * 0.16).toFixed(3)})`
          : `rgba(255, 255, 255, ${(0.03 + bassAvg * 0.05).toFixed(3)})`;
      ctx.fill();
    }
    ctx.restore();

    // 2. Concentric pulsing Persona geometric rings & orbiting 5-point stars
    ctx.save();
    ctx.translate(cx, cy);
    const ringR = Math.min(w, h) * (0.225 + bassAvg * 0.04);
    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.4 + bassAvg * 0.4).toFixed(2)})`;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([18, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, ringR, t * 0.5, t * 0.5 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const starCount = 14;
    for (let i = 0; i < starCount; i++) {
      const angle = (i / starCount) * Math.PI * 2 + t * 0.42;
      const bin = bars[(i * 4) % count];
      const orbitR = ringR + 22 + bin * Math.min(w, h) * 0.16;
      const sx = Math.cos(angle) * orbitR;
      const sy = Math.sin(angle) * orbitR;
      const sSize = 8 + bin * 18;

      drawVizStar(ctx, sx, sy, sSize, sSize * 0.44, angle + t * 2.2);
      if (i % 3 === 0) {
        ctx.fillStyle = `rgba(${sec.r}, ${sec.g}, ${sec.b}, 0.92)`;
        ctx.fill();
      } else if (i % 2 === 0) {
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.95)`;
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else {
        ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx.fill();
      }
    }
    ctx.restore();

    // 3. Skewed jagged Persona comic spectrum spikes along the bottom
    const usableW = Math.min(w * 0.9, 1260);
    const startX = (w - usableW) / 2;
    const gap = 5;
    const barW = Math.max(4, usableW / count - gap);
    const maxBarH = h * 0.28;
    const baseY = h - 14;

    ctx.save();
    for (let i = 0; i < count; i++) {
      const x = startX + i * (barW + gap);
      const barH = Math.max(6, bars[i] * maxBarH);
      const skewPx = Math.min(18, barH * 0.14);

      // Hard comic black offset shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
      ctx.beginPath();
      ctx.moveTo(x + 4, baseY);
      ctx.lineTo(x + barW + 4, baseY);
      ctx.lineTo(x + barW + skewPx + 4, baseY - barH + 4);
      ctx.lineTo(x + skewPx + 4, baseY - barH + 4);
      ctx.closePath();
      ctx.fill();

      // Bold Persona skewed bar
      ctx.fillStyle = i % 5 === 0 ? "#ffffff" : `rgba(${r}, ${g}, ${b}, 0.94)`;
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.lineTo(x + barW, baseY);
      ctx.lineTo(x + barW + skewPx, baseY - barH);
      ctx.lineTo(x + skewPx, baseY - barH);
      ctx.closePath();
      ctx.fill();

      // Peak diamond spark
      const peakH = Math.max(8, peaks[i] * maxBarH);
      const px = x + barW / 2 + Math.min(18, peakH * 0.14);
      const py = baseY - peakH - 6;
      ctx.fillStyle = i % 4 === 0 ? `rgba(${sec.r}, ${sec.g}, ${sec.b}, 0.95)` : "#ffffff";
      ctx.beginPath();
      ctx.moveTo(px, py - 3.5);
      ctx.lineTo(px + 3.5, py);
      ctx.lineTo(px, py + 3.5);
      ctx.lineTo(px - 3.5, py);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  } else if (state.visualizerMode === "bars") {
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
  setVisualizerMode(state.visualizerMode || "persona");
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
