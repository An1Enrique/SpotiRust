import { hexToRgb, state } from "./state.js";

const REDUCED_MOTION = () =>
  window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function getThemeTagline(themeId) {
  const map = {
    persona5: "★ TAKE YOUR BEAT ★",
    persona3: "★ DARK HOUR AUDIO ★",
    persona4: "★ MIDNIGHT CHANNEL ★",
    velvet: "★ VELVET ROOM ★",
    phantom_noir: "★ PHANTOM NOIR ★",
  };
  return map[themeId] || "★ TAKE YOUR BEAT ★";
}

/* ---------------- BOOT SPLASH ("TAKE YOUR BEAT") ---------------- */

export function playBootSplash() {
  const splash = document.getElementById("persona-boot-splash");
  if (!splash) return;
  if (REDUCED_MOTION()) {
    splash.classList.add("is-hidden");
    return;
  }

  setTimeout(() => {
    splash.classList.add("is-splitting");
  }, 560);

  setTimeout(() => {
    splash.classList.add("is-hidden");
  }, 1150);
}

/* ---------------- DIAGONAL VIEW SLASH CURTAIN ---------------- */

let slashTimer = null;

export function triggerSlashTransition() {
  if (REDUCED_MOTION()) return;
  const curtain = document.getElementById("persona-slash-curtain");
  if (!curtain) return;

  curtain.classList.remove("is-slashing");
  void curtain.offsetWidth;
  curtain.classList.add("is-slashing");

  clearTimeout(slashTimer);
  slashTimer = setTimeout(() => {
    curtain.classList.remove("is-slashing");
  }, 680);
}

/* ---------------- TACTILE CLICK SPARKS & COMIC CALLOUTS ---------------- */

export function spawnClickBurst(x, y, { count = 7, spread = 52 } = {}) {
  if (REDUCED_MOTION()) return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;

  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue("--accent").trim() || "#E60012";
  const secondary =
    getComputedStyle(document.body).getPropertyValue("--persona-secondary").trim() || "#FFE600";
  const palette = [accent, "#ffffff", secondary];

  for (let i = 0; i < count; i++) {
    const el = document.createElement("span");
    const isStar = i % 2 === 0;
    el.className = `persona-spark ${isStar ? "persona-spark-star" : "persona-spark-shard"}`;

    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const dist = spread * (0.55 + Math.random() * 0.65);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist;
    const rot = Math.round((Math.random() - 0.5) * 260);
    const size = Math.round(isStar ? 10 + Math.random() * 7 : 7 + Math.random() * 5);

    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    el.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    el.style.setProperty("--rot", `${rot}deg`);
    el.style.setProperty("--spark-size", `${size}px`);
    el.style.setProperty("--spark-color", palette[i % palette.length]);

    document.body.appendChild(el);
    setTimeout(() => el.remove(), 540);
  }
}

export function spawnElementBurst(el, options = {}) {
  if (!el || REDUCED_MOTION()) return;
  const rect = el.getBoundingClientRect();
  spawnClickBurst(rect.left + rect.width / 2, rect.top + rect.height / 2, options);
}

export function spawnComicCallout(elOrCoords, text) {
  if (REDUCED_MOTION() || !text) return;
  let x = window.innerWidth / 2;
  let y = window.innerHeight - 100;

  if (elOrCoords && typeof elOrCoords.getBoundingClientRect === "function") {
    const rect = elOrCoords.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top - 8;
  } else if (elOrCoords && Number.isFinite(elOrCoords.x) && Number.isFinite(elOrCoords.y)) {
    x = elOrCoords.x;
    y = elOrCoords.y;
  }

  const tag = document.createElement("div");
  tag.className = "persona-callout";
  tag.textContent = text;
  tag.style.left = `${Math.max(60, Math.min(window.innerWidth - 60, x))}px`;
  tag.style.top = `${Math.max(40, y)}px`;
  document.body.appendChild(tag);
  setTimeout(() => tag.remove(), 750);
}

/* ---------------- "NOW PLAYING" CUT-IN BANNER & COVER SLAM ---------------- */

let lastCutinTrackId = null;
let cutinTimer = null;

export function triggerTrackCutin(track) {
  if (!track || !track.id || track.id === lastCutinTrackId) return;
  lastCutinTrackId = track.id;

  // Slam cover & title in bottom player bar
  const coverWrap = document.getElementById("player-cover-wrap");
  const titleEl = document.getElementById("player-title");
  if (coverWrap) {
    coverWrap.classList.remove("track-slam");
    void coverWrap.offsetWidth;
    coverWrap.classList.add("track-slam");
  }
  if (titleEl) {
    titleEl.classList.remove("track-text-slam");
    void titleEl.offsetWidth;
    titleEl.classList.add("track-text-slam");
  }

  if (REDUCED_MOTION()) return;

  const banner = document.getElementById("persona-cutin-banner");
  const img = document.getElementById("cutin-cover");
  const title = document.getElementById("cutin-title");
  const artist = document.getElementById("cutin-artist");
  if (!banner || !title || !artist) return;

  title.textContent = track.title || "VelvetBeat";
  artist.textContent = track.artist || "VelvetBeat";
  if (img) {
    if (track.thumbnail) {
      img.src = track.thumbnail;
      img.classList.remove("hidden");
    } else {
      img.classList.add("hidden");
    }
  }

  banner.classList.remove("is-active");
  void banner.offsetWidth;
  banner.classList.add("is-active");

  clearTimeout(cutinTimer);
  cutinTimer = setTimeout(() => {
    banner.classList.remove("is-active");
  }, 2650);
}

/* ---------------- AMBIENT PERSONA BACKGROUND CANVAS ---------------- */

let bgRaf = null;
let particles = [];

function drawFivePointStar(ctx, cx, cy, outerR, innerR, rot) {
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

function drawButterfly(ctx, cx, cy, size, wingPhase, rot) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  const flap = 0.45 + 0.55 * Math.abs(Math.sin(wingPhase));
  // Left wing
  ctx.beginPath();
  ctx.ellipse(-size * 0.45 * flap, -size * 0.15, size * 0.55 * flap, size * 0.38, -0.35, 0, Math.PI * 2);
  ctx.ellipse(-size * 0.35 * flap, size * 0.25, size * 0.38 * flap, size * 0.28, 0.4, 0, Math.PI * 2);
  // Right wing
  ctx.ellipse(size * 0.45 * flap, -size * 0.15, size * 0.55 * flap, size * 0.38, 0.35, 0, Math.PI * 2);
  ctx.ellipse(size * 0.35 * flap, size * 0.25, size * 0.38 * flap, size * 0.28, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function initParticles(w, h) {
  const count = Math.min(26, Math.max(14, Math.floor((w * h) / 55000)));
  particles = Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    vx: (Math.random() - 0.5) * 0.38,
    vy: -0.18 - Math.random() * 0.45,
    size: 8 + Math.random() * 20,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.014,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.06 + Math.random() * 0.14,
    hollow: Math.random() > 0.48,
  }));
}

export function startAmbientPersonaCanvas() {
  const canvas = document.getElementById("persona-bg-canvas");
  if (!canvas || REDUCED_MOTION()) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (particles.length === 0) {
      initParticles(window.innerWidth, window.innerHeight);
    }
  };
  resize();
  window.addEventListener("resize", resize);

  let lastFrame = 0;
  const loop = (ts) => {
    bgRaf = requestAnimationFrame(loop);

    // Pause work when window hidden or immersive fullscreen visualizer is covering the app
    if (document.hidden || state.immersiveOpen) return;

    // Smooth ~40 FPS cap for ultra-low idle CPU usage
    if (ts - lastFrame < 24) return;
    lastFrame = ts;

    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const theme = document.body.dataset.personaTheme || "persona5";
    const accentHex =
      getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#E60012";
    const secHex =
      getComputedStyle(document.body).getPropertyValue("--persona-secondary").trim() || "#FFE600";
    const { r, g, b } = hexToRgb(accentHex);
    const sec = hexToRgb(secHex);
    const speedBoost = state.isPlaying ? 1.85 : 1;
    const t = ts * 0.001;

    // Subtle iconic diagonal Persona slash beams in the background
    ctx.save();
    if (theme === "persona5" || theme === "phantom_noir") {
      const drift = (t * 14 * speedBoost) % 240;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.055)`;
      ctx.beginPath();
      ctx.moveTo(w * 0.58 - drift * 0.2, 0);
      ctx.lineTo(w * 0.78 - drift * 0.2, 0);
      ctx.lineTo(w * 0.42 - drift * 0.2, h);
      ctx.lineTo(w * 0.22 - drift * 0.2, h);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = `rgba(255, 255, 255, 0.04)`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w * 0.85, 0);
      ctx.lineTo(w * 0.48, h);
      ctx.stroke();
    } else if (theme === "persona3") {
      // Soft glowing Tartarus lunar rings
      const pulse = 1 + Math.sin(t * 1.4 * speedBoost) * 0.04;
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.1)`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(w * 0.82, h * 0.18, 170 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w * 0.82, h * 0.18, 235 / pulse, 0, Math.PI * 2);
      ctx.stroke();
    } else if (theme === "persona4") {
      // Midnight Channel diagonal pop ribbons
      const bars = [
        `rgba(${r}, ${g}, ${b}, 0.06)`,
        `rgba(${sec.r}, ${sec.g}, ${sec.b}, 0.045)`,
        `rgba(0, 229, 255, 0.04)`,
      ];
      bars.forEach((col, i) => {
        ctx.fillStyle = col;
        const off = i * 44;
        ctx.beginPath();
        ctx.moveTo(w * 0.72 + off, 0);
        ctx.lineTo(w * 0.72 + off + 28, 0);
        ctx.lineTo(w * 0.36 + off + 28, h);
        ctx.lineTo(w * 0.36 + off, h);
        ctx.closePath();
        ctx.fill();
      });
    } else if (theme === "velvet") {
      // Velvet Room glowing golden arcane diamond frame
      ctx.strokeStyle = `rgba(${sec.r}, ${sec.g}, ${sec.b}, 0.08)`;
      ctx.lineWidth = 1.5;
      const cx = w * 0.78;
      const cy = h * 0.32;
      const rad = 140 + Math.sin(t * 1.2) * 10;
      ctx.beginPath();
      ctx.moveTo(cx, cy - rad);
      ctx.lineTo(cx + rad * 0.72, cy);
      ctx.lineTo(cx, cy + rad);
      ctx.lineTo(cx - rad * 0.72, cy);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();

    // Floating themed particles
    for (const p of particles) {
      p.x += p.vx * speedBoost;
      p.y += p.vy * speedBoost;
      p.rot += p.vrot * speedBoost;
      p.phase += 0.045 * speedBoost;

      if (p.y < -40) {
        p.y = h + 40;
        p.x = Math.random() * w;
      }
      if (p.x < -40) p.x = w + 40;
      if (p.x > w + 40) p.x = -40;

      const dynamicAlpha = p.alpha * (state.isPlaying ? 1.35 : 0.95);
      const useSec = p.hollow && (theme === "velvet" || theme === "persona4");
      const cr = useSec ? sec.r : r;
      const cg = useSec ? sec.g : g;
      const cb = useSec ? sec.b : b;

      ctx.save();
      if (theme === "persona5" || theme === "phantom_noir") {
        drawFivePointStar(ctx, p.x, p.y, p.size, p.size * 0.44, p.rot);
        if (p.hollow) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${(dynamicAlpha * 0.95).toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${dynamicAlpha.toFixed(3)})`;
          ctx.fill();
        }
      } else if (theme === "persona3") {
        // Sleek cyan triangles & lunar bubbles
        if (p.hollow) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.52, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(dynamicAlpha * 1.1).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        } else {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.beginPath();
          ctx.moveTo(0, -p.size * 0.65);
          ctx.lineTo(p.size * 0.58, p.size * 0.5);
          ctx.lineTo(-p.size * 0.58, p.size * 0.5);
          ctx.closePath();
          ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${dynamicAlpha.toFixed(3)})`;
          ctx.fill();
        }
      } else if (theme === "persona4") {
        // Pop-art tilted diamonds
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        const s = p.size * 0.68;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s, 0);
        ctx.closePath();
        if (p.hollow) {
          ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(dynamicAlpha * 1.15).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${dynamicAlpha.toFixed(3)})`;
          ctx.fill();
        }
      } else if (theme === "velvet") {
        // Velvet Room glowing butterflies
        ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${(dynamicAlpha * 1.2).toFixed(3)})`;
        drawButterfly(ctx, p.x, p.y, p.size * 0.72, p.phase * 1.8, Math.sin(p.phase) * 0.3);
      }
      ctx.restore();
    }
  };

  bgRaf = requestAnimationFrame(loop);
}

/* ---------------- GLOBAL INTERACTIVE CLICK SPARK LISTENER ---------------- */

export function initPersonaClickEffects() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(
      ".nav-btn, #btn-play-pause, #immersive-play-pause, #playlist-play-btn, .aeri-chip, .preset-card, .viz-mode-btn, [data-action='play-card']"
    );
    if (!btn) return;
    const isHero = btn.id === "btn-play-pause" || btn.id === "immersive-play-pause" || btn.id === "playlist-play-btn";
    spawnClickBurst(e.clientX, e.clientY, {
      count: isHero ? 10 : 6,
      spread: isHero ? 68 : 42,
    });
  });
}

/* ---------------- LIVE PERSONA CALENDAR & TIME-OF-DAY HUD ---------------- */

const DAY_NAMES_ES = ["DOM", "LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB"];

function getPersonaTimePhase(hour, theme) {
  if (hour === 0) {
    if (theme === "persona4") return "MIDNIGHT TV";
    if (theme === "velvet") return "VELVET HOUR";
    return "★ DARK HOUR";
  }
  if (hour >= 1 && hour < 6) return "LATE NIGHT";
  if (hour >= 6 && hour < 12) return "MORNING";
  if (hour >= 12 && hour < 17) return "AFTERNOON";
  if (hour >= 17 && hour < 21) return "EVENING";
  return "NIGHT";
}

export function refreshPersonaClockHud() {
  const dateEl = document.getElementById("persona-hud-date");
  const dayEl = document.getElementById("persona-hud-day");
  const phaseEl = document.getElementById("persona-hud-phase");
  const clockEl = document.getElementById("persona-hud-clock");
  if (!dateEl || !dayEl || !phaseEl || !clockEl) return;

  const now = new Date();
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  const theme = document.body.dataset.personaTheme || "persona5";

  dateEl.textContent = `${dd}/${mm}`;
  dayEl.textContent = DAY_NAMES_ES[now.getDay()] || "DAY";
  phaseEl.textContent = getPersonaTimePhase(now.getHours(), theme);
  clockEl.textContent = `${hh}:${min}`;
}

let clockInterval = null;

export function startPersonaClockHud() {
  refreshPersonaClockHud();
  if (clockInterval) clearInterval(clockInterval);
  clockInterval = setInterval(refreshPersonaClockHud, 15000);
}

/* ---------------- GIANT FLOATING STAGE WATERMARK ---------------- */

export function updateStageWatermark(viewName) {
  const el = document.getElementById("persona-stage-watermark");
  if (!el) return;
  const labels = {
    home: "VELVET",
    search: "SEARCH",
    playlist: "PLAYLIST",
    customize: "SYSTEM",
  };
  el.textContent = labels[viewName] || "VELVET";
  if (REDUCED_MOTION()) return;
  el.classList.remove("is-slamming");
  void el.offsetWidth;
  el.classList.add("is-slamming");
}

/* ---------------- SUBTLE 3D MENU CAMERA SWAY (PARALLAX) ---------------- */

export function initPersonaParallax() {
  if (REDUCED_MOTION() || window.innerWidth <= 768) return;
  let targetX = 0;
  let targetY = 0;
  let rafPending = false;

  const apply = () => {
    rafPending = false;
    document.documentElement.style.setProperty("--px", `${targetX.toFixed(1)}px`);
    document.documentElement.style.setProperty("--py", `${targetY.toFixed(1)}px`);
  };

  window.addEventListener(
    "mousemove",
    (e) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      targetX = nx * 16;
      targetY = ny * 10;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(apply);
      }
    },
    { passive: true }
  );
}

/* ---------------- REACTIVE PERSONA PROTAGONIST POSE STAGE ---------------- */

const THEME_PROTAGONIST_POSES = {
  persona5: {
    home: "./assets/poses/p5_pose_1.png",
    search: "./assets/poses/p5_pose_2.png",
    wrapped: "./assets/poses/p5_pose_3.png",
    system: "./assets/poses/p5_pose_2.png",
  },
  phantom_noir: {
    home: "./assets/poses/p5_pose_1.png",
    search: "./assets/poses/p5_pose_2.png",
    wrapped: "./assets/poses/p5_pose_3.png",
    system: "./assets/poses/p5_pose_2.png",
  },
  persona3: {
    home: "./assets/poses/p3_pose_1.png",
    search: "./assets/poses/p3_pose_2.png",
    wrapped: "./assets/poses/p3_pose_1.png",
    system: "./assets/poses/p3_pose_2.png",
  },
  persona4: {
    home: "./assets/poses/p4_pose_1.svg",
    search: "./assets/poses/p4_pose_2.svg",
    wrapped: "./assets/poses/p4_pose_1.svg",
    system: "./assets/poses/p4_pose_2.svg",
  },
  velvet: {
    home: "./assets/poses/velvet_pose_1.svg",
    search: "./assets/poses/velvet_pose_2.svg",
    wrapped: "./assets/poses/velvet_pose_1.svg",
    system: "./assets/poses/velvet_pose_2.svg",
  },
};

let currentProtagTheme = null;

export function setProtagonistTheme(themeId) {
  const key = THEME_PROTAGONIST_POSES[themeId] ? themeId : "persona5";
  const poses = THEME_PROTAGONIST_POSES[key];
  const stage = document.getElementById("persona-protag-stage");

  if (stage) {
    stage.querySelectorAll(".protag-pose-img").forEach((img) => {
      const slot = img.dataset.poseImg;
      const nextSrc = poses[slot] || poses.home;
      if (img.getAttribute("src") !== nextSrc) {
        img.setAttribute("src", nextSrc);
      }
      if (currentProtagTheme !== null && currentProtagTheme !== key && img.classList.contains("is-active") && !REDUCED_MOTION()) {
        img.classList.remove("is-slamming");
        void img.offsetWidth;
        img.classList.add("is-slamming");
      }
    });
  }

  const wrappedBg = document.querySelector(".wrapped-protag-bg");
  if (wrappedBg) {
    wrappedBg.setAttribute("src", poses.wrapped || poses.home);
  }

  currentProtagTheme = key;
}

const POSE_CALLOUTS = {
  home: "ACCIÓN",
  search: "BUSCAR",
  wrapped: "CONFIDENTE",
  system: "SISTEMA",
  library: "BIBLIOTECA",
};

let currentPoseKey = "home";

export function setProtagonistPose(poseKey) {
  const stage = document.getElementById("persona-protag-stage");
  if (!stage) return;

  const resolvedImgKey = poseKey === "library" ? "home" : poseKey;
  const calloutEl = document.getElementById("persona-protag-callout");

  if (calloutEl && POSE_CALLOUTS[poseKey]) {
    calloutEl.textContent = POSE_CALLOUTS[poseKey];
  }

  if (currentPoseKey !== resolvedImgKey) {
    currentPoseKey = resolvedImgKey;
    stage.dataset.activePose = resolvedImgKey;
    stage.querySelectorAll(".protag-pose-img").forEach((img) => {
      const isMatch = img.dataset.poseImg === resolvedImgKey;
      img.classList.toggle("is-active", isMatch);
      if (isMatch && !REDUCED_MOTION()) {
        img.classList.remove("is-slamming");
        void img.offsetWidth;
        img.classList.add("is-slamming");
      }
    });
    if (calloutEl && !REDUCED_MOTION()) {
      calloutEl.classList.remove("is-slamming");
      void calloutEl.offsetWidth;
      calloutEl.classList.add("is-slamming");
    }
  }
}

export function initProtagonistPoseStage() {
  const sidebar = document.getElementById("sidebar-shell");
  if (!sidebar) return;

  const bindPoseTrigger = (el, poseKey) => {
    if (!el) return;
    el.addEventListener("mouseenter", () => setProtagonistPose(poseKey));
    el.addEventListener("focus", () => setProtagonistPose(poseKey));
  };

  sidebar.querySelectorAll("[data-pose]").forEach((btn) => {
    bindPoseTrigger(btn, btn.dataset.pose);
  });

  const libBox = document.getElementById("sidebar-playlists");
  if (libBox) {
    libBox.addEventListener("mouseenter", () => setProtagonistPose("library"));
  }

  sidebar.addEventListener("mouseleave", () => {
    const viewPoseMap = {
      home: "home",
      search: "search",
      playlist: "home",
      customize: "system",
    };
    setProtagonistPose(viewPoseMap[state.currentView] || "home");
  });
}
