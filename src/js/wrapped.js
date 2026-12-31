import { dom, escapeHtml, LIKED_PLAYLIST_ID, saveLibraryNow, showToast, state } from "./state.js";
import { playListFromIndex } from "./audio.js";
import { spawnComicCallout, spawnElementBurst, triggerSlashTransition } from "./persona-fx.js";

const wrappedState = {
  open: false,
  slide: 0,
  totalSlides: 5,
  data: null,
  onLibraryChanged: () => {},
};

export function registerWrappedHooks({ onLibraryChanged } = {}) {
  if (typeof onLibraryChanged === "function") {
    wrappedState.onLibraryChanged = onLibraryChanged;
  }
}

/* ---------------- LISTENING STATS RECORDING ---------------- */

export function ensureListeningStats() {
  if (!state.library.listening_stats || typeof state.library.listening_stats !== "object") {
    state.library.listening_stats = {
      total_plays: 0,
      total_seconds: 0,
      tracks: {},
      artists: {},
      hour_buckets: Array(24).fill(0),
    };
  }
  const s = state.library.listening_stats;
  if (!s.tracks || typeof s.tracks !== "object") s.tracks = {};
  if (!s.artists || typeof s.artists !== "object") s.artists = {};
  if (!Array.isArray(s.hour_buckets) || s.hour_buckets.length !== 24) {
    const fixed = Array(24).fill(0);
    if (Array.isArray(s.hour_buckets)) {
      for (let i = 0; i < Math.min(24, s.hour_buckets.length); i++) {
        fixed[i] = Number(s.hour_buckets[i]) || 0;
      }
    }
    s.hour_buckets = fixed;
  }
  return s;
}

export function recordTrackPlayStat(track) {
  if (!track || !track.id) return;
  const stats = ensureListeningStats();
  stats.total_plays = (Number(stats.total_plays) || 0) + 1;

  const existing = stats.tracks[track.id];
  if (existing) {
    existing.count = (Number(existing.count) || 0) + 1;
    existing.track = { ...track };
  } else {
    stats.tracks[track.id] = {
      count: 1,
      seconds: 0,
      track: { ...track },
    };
  }

  const artist = (track.artist || "").trim();
  if (artist && artist !== "Artista desconocido" && artist !== "VelvetBeat") {
    stats.artists[artist] = (Number(stats.artists[artist]) || 0) + 1;
  }

  const hour = new Date().getHours();
  stats.hour_buckets[hour] = (Number(stats.hour_buckets[hour]) || 0) + 1;
}

export function recordListeningSeconds(track, deltaSecs) {
  if (!track || !track.id || !Number.isFinite(deltaSecs) || deltaSecs <= 0) return;
  const add = Math.min(60, Math.round(deltaSecs));
  if (add <= 0) return;
  const stats = ensureListeningStats();
  stats.total_seconds = (Number(stats.total_seconds) || 0) + add;
  if (stats.tracks[track.id]) {
    stats.tracks[track.id].seconds = (Number(stats.tracks[track.id].seconds) || 0) + add;
  }
}

/* ---------------- WRAPPED COMPUTATION & PERSONA ARCANA ---------------- */

function computePersonaArcana(peakHour, uniqueArtists, totalPlays) {
  if (peakHour >= 0 && peakHour < 3) {
    return {
      numeral: "XVIII",
      name: "THE MOON",
      title: "Hijo de la Dark Hour",
      desc: "Tus mejores sesiones nacen pasada la medianoche, cuando el mundo duerme y el ritmo domina la noche.",
    };
  }
  if (peakHour >= 3 && peakHour < 7) {
    return {
      numeral: "XVII",
      name: "THE STAR",
      title: "Cazador del Alba",
      desc: "Música de madrugada y primeros rayos de sol: buscas melodías con alma que pocos descubren.",
    };
  }
  if (peakHour >= 7 && peakHour < 12) {
    return {
      numeral: "XIX",
      name: "THE SUN",
      title: "Energía All-Out",
      desc: "Arrancas el día con potencia máxima. Tu biblioteca es puro combustible creativo desde la mañana.",
    };
  }
  if (uniqueArtists >= 12 && totalPlays >= 15) {
    return {
      numeral: "0",
      name: "THE FOOL",
      title: "Viajero sin Límites",
      desc: "Saltas entre géneros y artistas sin miedo: posees el poder del comodín musical.",
    };
  }
  if (peakHour >= 17 && peakHour < 21) {
    return {
      numeral: "VI",
      name: "THE LOVERS",
      title: "Vibra de Atardecer",
      desc: "Tus tardes brillan con armonía y temazos inolvidables que definen cada momento.",
    };
  }
  if (peakHour >= 21) {
    return {
      numeral: "XX",
      name: "JUDGEMENT",
      title: "Señor del Midnight Channel",
      desc: "Cuando cae la noche enciendes tu propia frecuencia y dominas la escena con tus temas favoritos.",
    };
  }
  return {
    numeral: "I",
    name: "THE MAGICIAN",
    title: "Maestro del Ritmo",
    desc: "Siempre encuentras la canción exacta para transformar cualquier tarde en una escena épica.",
  };
}

export function computeWrappedData() {
  const stats = ensureListeningStats();
  const trackEntries = Object.values(stats.tracks || {}).filter((e) => e && e.track);
  const artistMap = { ...(stats.artists || {}) };
  let totalPlays = Number(stats.total_plays) || 0;
  let totalSeconds = Number(stats.total_seconds) || 0;
  const hourBuckets = [...stats.hour_buckets];

  // Seamless fallback from existing history + Liked Songs so Wrapped works immediately
  if (trackEntries.length === 0) {
    const likedPl = state.library.playlists.find((p) => p.id === LIKED_PLAYLIST_ID);
    const seedList = [
      ...(state.library.history || []),
      ...(likedPl?.tracks || []),
    ];
    const seen = new Map();
    seedList.forEach((t, idx) => {
      if (!t || !t.id) return;
      const weight = Math.max(1, 4 - Math.floor(idx / 4));
      if (!seen.has(t.id)) {
        seen.set(t.id, {
          count: weight,
          seconds: (t.duration_secs || 195) * weight,
          track: t,
        });
        totalPlays += weight;
        totalSeconds += (t.duration_secs || 195) * weight;
        const a = (t.artist || "").trim();
        if (a && a !== "Artista desconocido") {
          artistMap[a] = (artistMap[a] || 0) + weight;
        }
      }
    });
    trackEntries.push(...seen.values());
    hourBuckets[new Date().getHours()] = Math.max(1, totalPlays);
  }

  // Estimate reasonable minutes if plays exist before seconds timer accumulated
  if (totalSeconds < totalPlays * 45 && trackEntries.length > 0) {
    totalSeconds = trackEntries.reduce(
      (acc, e) => acc + Math.max(Number(e.seconds) || 0, (e.track.duration_secs || 190) * (Number(e.count) || 1)),
      0
    );
  }

  const topTracks = [...trackEntries]
    .sort((a, b) => (b.count || 0) - (a.count || 0) || (b.seconds || 0) - (a.seconds || 0))
    .slice(0, 10);

  const topArtists = Object.entries(artistMap)
    .map(([name, count]) => ({ name, count: Number(count) || 0 }))
    .filter((a) => a.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  let peakHour = new Date().getHours();
  let maxBucket = -1;
  hourBuckets.forEach((val, h) => {
    if (val > maxBucket) {
      maxBucket = val;
      peakHour = h;
    }
  });

  const userName = (state.config.profile?.name || "").trim() || "Phantom";
  const year = new Date().getFullYear();
  const totalMinutes = Math.max(1, Math.round(totalSeconds / 60));
  const arcana = computePersonaArcana(peakHour, Object.keys(artistMap).length, totalPlays);

  return {
    year,
    userName,
    totalPlays,
    totalMinutes,
    uniqueTracks: trackEntries.length,
    uniqueArtists: Object.keys(artistMap).length,
    topTracks,
    topArtists,
    peakHour,
    hourBuckets,
    arcana,
    isEmpty: trackEntries.length === 0,
  };
}

/* ---------------- INTERACTIVE WRAPPED STORY RENDERING ---------------- */

function renderSlideContent(slideIdx, d) {
  if (d.isEmpty) {
    return `
      <div class="wrapped-slide wrapped-slide-center">
        <div class="wrapped-kicker">★ VELVET WRAPPED ${d.year}</div>
        <h2 class="wrapped-hero-title">TU HISTORIA ACABA DE EMPEZAR</h2>
        <p class="wrapped-sub">Escucha algunas canciones o guarda tus favoritas en Tus Me Gusta para desbloquear tu resumen musical estilo Persona.</p>
      </div>
    `;
  }

  if (slideIdx === 0) {
    return `
      <div class="wrapped-slide wrapped-slide-center">
        <div class="wrapped-kicker">★ CALLING CARD • ${d.year}</div>
        <h2 class="wrapped-hero-title">VELVET WRAPPED</h2>
        <p class="wrapped-sub">Hola, <strong>${escapeHtml(d.userName)}</strong>. Así ha sonado tu universo en VelvetBeat.</p>
        <div class="wrapped-stat-row">
          <div class="wrapped-stat-box">
            <div class="wrapped-stat-num">${d.totalMinutes}</div>
            <div class="wrapped-stat-lbl">MINUTOS DE MÚSICA</div>
          </div>
          <div class="wrapped-stat-box">
            <div class="wrapped-stat-num">${d.totalPlays}</div>
            <div class="wrapped-stat-lbl">REPRODUCCIONES</div>
          </div>
          <div class="wrapped-stat-box">
            <div class="wrapped-stat-num">${d.uniqueArtists}</div>
            <div class="wrapped-stat-lbl">ARTISTAS ÚNICOS</div>
          </div>
        </div>
      </div>
    `;
  }

  if (slideIdx === 1) {
    const top1 = d.topArtists[0] || { name: "Tu Artista #1", count: 1 };
    const maxCount = Math.max(1, top1.count);
    const listHtml = d.topArtists
      .map(
        (a, i) => `
          <div class="wrapped-rank-row" style="--widx:${i}">
            <span class="wrapped-rank-num">#${i + 1}</span>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <span class="font-extrabold text-sm sm:text-base text-white truncate">${escapeHtml(a.name)}</span>
                <span class="text-xs font-mono text-zinc-300 shrink-0">${a.count} ${a.count === 1 ? "vez" : "veces"}</span>
              </div>
              <div class="wrapped-bar-track"><div class="wrapped-bar-fill" style="width:${Math.max(12, Math.round((a.count / maxCount) * 100))}%"></div></div>
            </div>
          </div>
        `
      )
      .join("");

    return `
      <div class="wrapped-slide">
        <div class="wrapped-kicker">★ CONFIDANT RANK MAX</div>
        <h2 class="wrapped-hero-title wrapped-title-md">${escapeHtml(top1.name)}</h2>
        <p class="wrapped-sub">Tu artista más escuchado — vínculo musical al máximo nivel.</p>
        <div class="wrapped-rank-list">${listHtml}</div>
      </div>
    `;
  }

  if (slideIdx === 2) {
    const top1 = d.topTracks[0];
    const top5 = d.topTracks.slice(0, 5);
    const songsHtml = top5
      .map(
        (item, i) => `
          <button type="button" data-wrapped-play="${i}" class="wrapped-song-row" style="--widx:${i}">
            <span class="wrapped-rank-num">#${i + 1}</span>
            <img src="${escapeHtml(item.track.thumbnail || "")}" alt="" class="wrapped-song-thumb" />
            <div class="min-w-0 flex-1 text-left">
              <div class="font-extrabold text-sm text-white truncate">${escapeHtml(item.track.title)}</div>
              <div class="text-xs text-zinc-300 truncate">${escapeHtml(item.track.artist)}</div>
            </div>
            <span class="wrapped-play-pill">▶ ${item.count}×</span>
          </button>
        `
      )
      .join("");

    return `
      <div class="wrapped-slide">
        <div class="wrapped-kicker">★ ALL-OUT ANTHEM</div>
        <div class="wrapped-anthem-hero">
          ${top1?.track?.thumbnail ? `<img src="${escapeHtml(top1.track.thumbnail)}" alt="" class="wrapped-anthem-cover" />` : ""}
          <div class="min-w-0 text-left">
            <div class="text-xs font-extrabold uppercase tracking-widest text-[var(--persona-secondary)]">Tu canción #1</div>
            <h2 class="wrapped-hero-title wrapped-title-sm truncate">${escapeHtml(top1?.track?.title || "Sin datos")}</h2>
            <div class="text-sm font-bold text-zinc-200 truncate">${escapeHtml(top1?.track?.artist || "")}</div>
          </div>
        </div>
        <div class="wrapped-rank-list">${songsHtml}</div>
      </div>
    `;
  }

  if (slideIdx === 3) {
    const peakFmt = `${String(d.peakHour).padStart(2, "0")}:00`;
    const maxB = Math.max(1, ...d.hourBuckets);
    const miniBars = d.hourBuckets
      .map(
        (v, h) =>
          `<span class="wrapped-hour-bar ${h === d.peakHour ? "is-peak" : ""}" style="height:${Math.max(
            14,
            Math.round((v / maxB) * 100)
          )}%" title="${String(h).padStart(2, "0")}:00"></span>`
      )
      .join("");

    return `
      <div class="wrapped-slide wrapped-slide-center">
        <div class="wrapped-kicker">★ TU ARCANA MUSICAL</div>
        <div class="wrapped-tarot-card">
          <div class="wrapped-tarot-num">${escapeHtml(d.arcana.numeral)}</div>
          <div class="wrapped-tarot-name">${escapeHtml(d.arcana.name)}</div>
          <div class="wrapped-tarot-title">${escapeHtml(d.arcana.title)}</div>
          <p class="wrapped-tarot-desc">${escapeHtml(d.arcana.desc)}</p>
        </div>
        <div class="wrapped-hours-wrap">
          <div class="text-xs font-extrabold uppercase tracking-widest text-zinc-300 mb-2">Tu hora pico: <span class="text-[var(--persona-secondary)]">${peakFmt}</span></div>
          <div class="wrapped-hours-grid">${miniBars}</div>
        </div>
      </div>
    `;
  }

  // Slide 4: Final Summary Calling Card
  const topArtist = d.topArtists[0]?.name || "—";
  const topSong = d.topTracks[0]?.track?.title || "—";
  const topCover = d.topTracks[0]?.track?.thumbnail || "";

  return `
    <div class="wrapped-slide wrapped-slide-center">
      <div class="wrapped-kicker">★ TARJETA DE RESUMEN ${d.year}</div>
      <div class="wrapped-summary-card">
        <div class="flex items-center gap-4">
          ${topCover ? `<img src="${escapeHtml(topCover)}" alt="" class="wrapped-summary-cover" />` : ""}
          <div class="text-left min-w-0 flex-1">
            <div class="text-[11px] font-extrabold uppercase tracking-widest text-[var(--persona-secondary)]">VELVETBEAT • ${escapeHtml(d.userName)}</div>
            <div class="wrapped-summary-arcana">${escapeHtml(d.arcana.numeral)} • ${escapeHtml(d.arcana.name)}</div>
            <div class="text-xs text-zinc-300">${escapeHtml(d.arcana.title)}</div>
          </div>
        </div>
        <div class="wrapped-summary-grid">
          <div>
            <div class="wrapped-summary-lbl">Artista #1</div>
            <div class="wrapped-summary-val truncate">${escapeHtml(topArtist)}</div>
          </div>
          <div>
            <div class="wrapped-summary-lbl">Canción #1</div>
            <div class="wrapped-summary-val truncate">${escapeHtml(topSong)}</div>
          </div>
          <div>
            <div class="wrapped-summary-lbl">Tiempo</div>
            <div class="wrapped-summary-val">${d.totalMinutes} min</div>
          </div>
          <div>
            <div class="wrapped-summary-lbl">Reproducciones</div>
            <div class="wrapped-summary-val">${d.totalPlays}</div>
          </div>
        </div>
      </div>

      <button id="wrapped-create-playlist-btn" type="button" class="wrapped-cta-btn">
        ★ Guardar Playlist "Velvet Wrapped ${d.year}"
      </button>
    </div>
  `;
}

function renderWrappedUI() {
  const overlay = dom["wrapped-overlay"];
  const body = dom["wrapped-slide-body"];
  const progress = dom["wrapped-progress-bars"];
  const prevBtn = dom["wrapped-prev-btn"];
  const nextBtn = dom["wrapped-next-btn"];
  if (!overlay || !body || !wrappedState.data) return;

  if (progress) {
    progress.innerHTML = Array.from({ length: wrappedState.totalSlides })
      .map(
        (_, i) =>
          `<button type="button" data-wrapped-dot="${i}" class="wrapped-prog-seg ${
            i < wrappedState.slide ? "is-done" : i === wrappedState.slide ? "is-active" : ""
          }" aria-label="Diapositiva ${i + 1}"></button>`
      )
      .join("");

    progress.querySelectorAll("[data-wrapped-dot]").forEach((btn) => {
      btn.addEventListener("click", () => {
        wrappedState.slide = Number(btn.dataset.wrappedDot);
        renderWrappedUI();
      });
    });
  }

  body.innerHTML = renderSlideContent(wrappedState.slide, wrappedState.data);

  if (prevBtn) prevBtn.disabled = wrappedState.slide === 0;
  if (nextBtn) {
    nextBtn.textContent =
      wrappedState.slide >= wrappedState.totalSlides - 1 ? "Cerrar ★" : "Siguiente →";
  }

  // Bind clickable Top 5 songs
  body.querySelectorAll("[data-wrapped-play]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.wrappedPlay);
      const tracks = wrappedState.data.topTracks.map((x) => x.track);
      if (tracks[idx]) {
        playListFromIndex(tracks, idx, false);
        spawnElementBurst(btn, { count: 8, spread: 50 });
      }
    });
  });

  // Bind "Save Wrapped Playlist" button
  const saveBtn = document.getElementById("wrapped-create-playlist-btn");
  if (saveBtn) {
    saveBtn.addEventListener("click", async () => {
      const tracks = wrappedState.data.topTracks.map((x) => ({ ...x.track }));
      if (tracks.length === 0) return;
      const plName = `Velvet Wrapped ${wrappedState.data.year}`;
      const existing = state.library.playlists.find((p) => p.name === plName);
      if (existing) {
        existing.tracks = tracks;
      } else {
        state.library.playlists.push({
          id: `pl_wrapped_${Date.now()}`,
          name: plName,
          created_at: Math.floor(Date.now() / 1000),
          tracks,
          is_system: false,
        });
      }
      await saveLibraryNow();
      wrappedState.onLibraryChanged();
      spawnElementBurst(saveBtn, { count: 12, spread: 75 });
      spawnComicCallout(saveBtn, "★ GUARDADA!");
      showToast(`Playlist "${plName}" guardada en Tu Biblioteca`);
    });
  }
}

export function openWrappedModal() {
  wrappedState.data = computeWrappedData();
  wrappedState.slide = 0;
  wrappedState.open = true;
  triggerSlashTransition();
  dom["wrapped-overlay"]?.classList.remove("hidden");
  renderWrappedUI();
}

export function closeWrappedModal() {
  wrappedState.open = false;
  dom["wrapped-overlay"]?.classList.add("hidden");
}

export function nextWrappedSlide() {
  if (!wrappedState.open) return;
  if (wrappedState.slide >= wrappedState.totalSlides - 1) {
    closeWrappedModal();
    return;
  }
  wrappedState.slide += 1;
  renderWrappedUI();
}

export function prevWrappedSlide() {
  if (!wrappedState.open || wrappedState.slide <= 0) return;
  wrappedState.slide -= 1;
  renderWrappedUI();
}

export function isWrappedOpen() {
  return wrappedState.open;
}
