import { dom, escapeHtml, invoke, state } from "./state.js";

/** Parses standard LRC timestamps like `[01:23.45] Line text`. */
export function parseLrc(lrcText) {
  if (!lrcText) return [];
  const lines = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lrcText.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(regex)];
    if (matches.length === 0) continue;
    const text = rawLine.replace(regex, "").trim();
    if (!text) continue;

    for (const m of matches) {
      const mins = parseInt(m[1], 10) || 0;
      const secs = parseInt(m[2], 10) || 0;
      const fracStr = (m[3] || "0").padEnd(3, "0").slice(0, 3);
      const ms = parseInt(fracStr, 10) || 0;
      lines.push({ time: mins * 60 + secs + ms / 1000, text });
    }
  }

  lines.sort((a, b) => a.time - b.time);
  return lines;
}

export async function loadLyricsForTrack(track) {
  if (!track || !track.id) {
    state.lyricsTrackId = null;
    state.lyricsSynced = [];
    state.lyricsPlain = "";
    state.lyricsLastActiveIdx = -1;
    renderLyricsViews();
    return;
  }

  if (state.lyricsTrackId === track.id && !state.lyricsLoading) {
    return;
  }

  const reqTrackId = track.id;
  state.lyricsTrackId = reqTrackId;
  state.lyricsLoading = true;
  state.lyricsSynced = [];
  state.lyricsPlain = "";
  state.lyricsLastActiveIdx = -1;
  renderLyricsViews();

  try {
    const res = await invoke("get_lyrics", {
      title: track.title || "",
      artist: track.artist || "",
      durationSecs: track.duration_secs || null,
    });
    if (state.lyricsTrackId !== reqTrackId) return;

    state.lyricsLoading = false;
    if (res && res.found) {
      state.lyricsSynced = parseLrc(res.synced_lyrics || "");
      state.lyricsPlain = res.plain_lyrics || "";
    }
  } catch {
    if (state.lyricsTrackId !== reqTrackId) return;
    state.lyricsLoading = false;
  }

  renderLyricsViews();
}

function buildLyricsHtml(isImmersive) {
  const lineClass = isImmersive ? "immersive-lyric-line" : "lyric-line";

  if (!state.lyricsTrackId) {
    return `<div class="text-sm text-zinc-400 text-center py-10">Reproduce una canción para ver su letra aquí.</div>`;
  }

  if (state.lyricsLoading) {
    return `
      <div class="space-y-3 py-6 px-2 animate-pulse">
        <div class="h-4 bg-white/10 rounded w-3/4 mx-auto"></div>
        <div class="h-4 bg-white/10 rounded w-5/6 mx-auto"></div>
        <div class="h-4 bg-white/10 rounded w-2/3 mx-auto"></div>
        <div class="h-4 bg-white/10 rounded w-4/5 mx-auto"></div>
        <div class="text-xs text-zinc-400 text-center pt-2">Buscando letra...</div>
      </div>
    `;
  }

  if (state.lyricsSynced.length > 0) {
    return state.lyricsSynced
      .map(
        (line, idx) =>
          `<div data-lyric-idx="${idx}" data-lyric-time="${line.time}" class="${lineClass}">${escapeHtml(line.text)}</div>`
      )
      .join("");
  }

  if (state.lyricsPlain) {
    return `<div class="whitespace-pre-line text-sm leading-relaxed text-zinc-200 px-2 py-2">${escapeHtml(
      state.lyricsPlain
    )}</div>`;
  }

  return `
    <div class="text-center py-10 px-4 space-y-1.5">
      <div class="text-sm font-semibold text-zinc-300">No encontramos la letra de esta canción</div>
      <div class="text-xs text-zinc-500">Puede ser una pista instrumental o un título poco común.</div>
    </div>
  `;
}

function bindLyricClickJump(container) {
  if (!container) return;
  container.querySelectorAll("[data-lyric-time]").forEach((el) => {
    el.addEventListener("click", () => {
      const t = Number(el.dataset.lyricTime);
      const audio = dom["audio-player"];
      if (audio && Number.isFinite(t) && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.max(0, Math.min(audio.duration, t));
      }
    });
  });
}

export function renderLyricsViews(currentTrack = null) {
  if (dom["lyrics-track-header"] && currentTrack) {
    dom["lyrics-track-header"].textContent = `${currentTrack.title} — ${currentTrack.artist}`;
  }

  if (dom["lyrics-content"]) {
    dom["lyrics-content"].innerHTML = buildLyricsHtml(false);
    bindLyricClickJump(dom["lyrics-content"]);
  }

  if (dom["immersive-lyrics-content"]) {
    dom["immersive-lyrics-content"].innerHTML = buildLyricsHtml(true);
    bindLyricClickJump(dom["immersive-lyrics-content"]);
  }

  state.lyricsLastActiveIdx = -1;
}

export function syncLyricsHighlight(currentTime) {
  if (state.lyricsSynced.length === 0) return;
  if (state.rightDrawerMode !== "lyrics" && !(state.immersiveOpen && state.immersiveShowLyrics)) {
    return;
  }

  let activeIdx = -1;
  for (let i = 0; i < state.lyricsSynced.length; i++) {
    if (currentTime + 0.15 >= state.lyricsSynced[i].time) {
      activeIdx = i;
    } else {
      break;
    }
  }

  if (activeIdx === state.lyricsLastActiveIdx) return;
  state.lyricsLastActiveIdx = activeIdx;

  const updateContainer = (container) => {
    if (!container) return;
    const prev = container.querySelector(".active");
    if (prev) prev.classList.remove("active");
    if (activeIdx >= 0) {
      const el = container.querySelector(`[data-lyric-idx="${activeIdx}"]`);
      if (el) {
        el.classList.add("active");
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  };

  if (state.rightDrawerMode === "lyrics") {
    updateContainer(dom["lyrics-content"]);
  }
  if (state.immersiveOpen && state.immersiveShowLyrics) {
    updateContainer(dom["immersive-lyrics-content"]);
  }
}
