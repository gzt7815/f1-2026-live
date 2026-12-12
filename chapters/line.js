/* Opening film. The five physical emitters, their lens spill, and every point
   of the approved Verstappen portrait share the same canvas coordinates. */
(() => {
  "use strict";
  const pit = document.querySelector("#pit");
  const canvas = document.querySelector("#portrait-grain");
  let context = null;
  try { context = canvas.getContext("2d"); } catch {}
  const root = document.documentElement;
  const view = pit.closest("#view");
  const mast = view.querySelector(".mast");
  const skipButton = view.querySelector("#skip-opening");
  const title = document.querySelector("#title");
  const footer = pit.querySelector(".cover-foot");
  const rows = Array.from(title.querySelectorAll(".title-row"));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let plate = window.CoverPlate;
  let samples = "";
  try {
    samples = atob(plate.samples);
    if (samples.length !== plate.width * plate.height || !plate.palette.length)
      throw new Error("Incomplete portrait plate");
  } catch {
    plate = { width: 1, height: 1, palette: [] };
    context = null;
    samples = "";
  }
  const strikes = [220, 615, 1010, 1405, 1800];
  const lightsOut = 2410;
  const lastFrame = lightsOut + 3070;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const ease = (v) => {
    v = clamp(v);
    return v * v * (3 - 2 * v);
  };
  const blend = (a, b, t) => a + (b - a) * t;
  const colors = plate.palette.map((hex) =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
  );
  let seed = 314159;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Retain the order within a colour for efficient canvas painting. All geometry is local to the cover.
  const groups = colors.map(() => []);
  for (let i = 0; i < samples.length; i++) {
    const colour = samples.charCodeAt(i),
      light = i % 5;
    const angle = random() * Math.PI * 2,
      radius = Math.sqrt(random());
    groups[colour].push({
      u: ((i % plate.width) + 0.22 + 0.56 * random()) / plate.width,
      v: (Math.floor(i / plate.width) + 0.22 + 0.56 * random()) / plate.height,
      light,
      dx: Math.cos(angle) * radius,
      dy: Math.sin(angle) * radius,
      lag: random(),
      weight: random(),
      spin: random() - 0.5,
    });
  }
  let width = 0,
    height = 0,
    rect,
    letters,
    small,
    frame = 0,
    startTime = null,
    time = lastFrame,
    visible = true;
  let aim = null,
    pose = null,
    skip = null;
  const signal = {};
  let visibleGroups = [];
  function layout() {
    width = pit.clientWidth;
    height = pit.clientHeight;
    if (!width || !height) return;
    small = width <= 650;
    // Fill every edge with one continuous photographic field. Keep the face and raised arm
    // in view as the same original composition is reframed for landscape and portrait.
    const landscape = width > height;
    const coverScale =
      Math.max(width / 1866, height / 2261) * (landscape ? 1.1 : 1);
    const w = 1866 * coverScale,
      h = 2261 * coverScale;
    rect = {
      x: (width - w) * (landscape ? 0.035 : 0.48),
      y: (height - h) * 0.47,
      w,
      h,
    };
    const cell = w / plate.width;
    pit.classList.toggle("cover-canvas-ready", Boolean(context));
    visibleGroups = groups.map((group) =>
      group.filter((dot) => {
        const x = rect.x + dot.u * w,
          y = rect.y + dot.v * h;
        return (
          x >= -cell && x <= width + cell && y >= -cell && y <= height + cell
        );
      }),
    );
    const coverBox = pit.getBoundingClientRect();
    const titleBox = title.getBoundingClientRect();
    letters = {
      x: titleBox.left - coverBox.left,
      y: titleBox.top - coverBox.top,
      w: Math.max(1, titleBox.width),
      h: titleBox.height,
    };
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    signal.pitch = Math.min(width * 0.164, height * 0.185, 167);
    signal.radius = signal.pitch * 0.292;
    signal.y = height * (small ? 0.445 : 0.452);
    schedule();
  }
  function schedule() {
    if (visible && !frame) frame = requestAnimationFrame(draw);
  }
  function lampX(i) {
    return width * 0.5 + (i - 2) * signal.pitch;
  }
  function circle(c, x, y, radius, fill) {
    c.fillStyle = fill;
    c.beginPath();
    c.arc(x, y, radius, 0, Math.PI * 2);
    c.fill();
  }

  // A cold steel gantry emerges in a low track-side exposure. The warm light
  // is local to the glass and its lens spill; the screen itself never flashes.
  function gantry(t) {
    const dt = t - lightsOut;
    const fade = 1 - ease(dt / 485);
    if (!fade) return;
    const c = context, y = signal.y;
    // A small camera push stops before the held five-light frame: the
    // last geometry is exactly the emitter geometry used by the flight.
    const p = signal.pitch * (.934 + .066 * ease(t / 1960));
    const lit = strikes.map(strike => dt < 0 ? ease((t - strike) / 114) : 0);
    const charge = lit.reduce((sum, n) => sum + n, 0) / strikes.length;
    c.save();
    c.globalAlpha = fade;
    const world = c.createRadialGradient(width * .5, y, p * .22,
      width * .5, y, Math.max(width * .61, height * .67));
    world.addColorStop(0, "#242326");
    world.addColorStop(.42, "#15161a");
    world.addColorStop(1, "#08090b");
    c.fillStyle = world;
    c.fillRect(0, 0, width, height);

    const floor = c.createLinearGradient(0, y + p * .48, 0, height);
    floor.addColorStop(0, "#11121600");
    floor.addColorStop(.43, "#17161a80");
    floor.addColorStop(1, "#08080cb0");
    c.fillStyle = floor;
    c.fillRect(0, y + p * .48, width, height);

    // The edges of the staging lane give scale and converge below the rig.
    const lane = c.createLinearGradient(0, y + p * .54, 0, height);
    lane.addColorStop(0, "#72778100");
    lane.addColorStop(.72, "#72778143");
    lane.addColorStop(1, "#7277810b");
    c.strokeStyle = lane;
    c.lineWidth = 1;
    for (const side of [-1, 1]) {
      c.beginPath();
      c.moveTo(width * .5 + side * p * .76, y + p * .54);
      c.lineTo(width * .5 + side * width * .5, height);
      c.stroke();
    }
    // A broad but unlit support spans the full lane. The centre hardware is
    // brighter than the ends so the dark frame still has a clear silhouette.
    const beam = c.createLinearGradient(0, 0, width, 0);
    beam.addColorStop(0, "#101114");
    beam.addColorStop(.22, "#222429");
    beam.addColorStop(.50, "#303237");
    beam.addColorStop(.78, "#222429");
    beam.addColorStop(1, "#101114");
    c.fillStyle = beam;
    c.fillRect(0, y - p * .43, width, p * .54);
    c.fillStyle = "#6a71754d";
    c.fillRect(0, y - p * .43, width, 1);
    c.fillStyle = "#0a0b0de0";
    c.fillRect(0, y + p * .11, width, Math.max(2, p * .035));

    for (let i = 0; i < strikes.length; i++) {
      c.save();
      const x = width * .5 + (i - 2) * p;
      c.translate(x, y);
      c.scale(p, p);
      const power = lit[i];
      const body = c.createLinearGradient(0, -.55, 0, .53);
      body.addColorStop(0, "#55575c");
      body.addColorStop(.065, "#303136");
      body.addColorStop(.18, "#26272c");
      body.addColorStop(.72, "#17181b");
      body.addColorStop(1, "#0d0e10");
      c.fillStyle = body;
      c.strokeStyle = "#55565c";
      c.lineWidth = .0065;
      c.beginPath();
      c.moveTo(-.425, -.38);
      c.lineTo(-.355, -.495);
      c.lineTo(.355, -.495);
      c.lineTo(.425, -.38);
      c.lineTo(.425, .395);
      c.lineTo(.354, .492);
      c.lineTo(-.354, .492);
      c.lineTo(-.425, .395);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = "#131417";
      c.fillRect(-.353, -.416, .706, .043);
      c.fillStyle = "#75767b4d";
      c.fillRect(-.336, -.417, .672, .006);
      for (const ax of [-1, 1]) for (const ay of [-1, 1]) {
        circle(c, ax * .348, ay * .315, .018, "#0e0f11");
        circle(c, ax * .347, ay * .319, .010, "#56595e");
      }

      // Recessed machine-cut lens with a LED grid, not a flat red disc.
      const rim = c.createLinearGradient(0, -.35, 0, .35);
      rim.addColorStop(0, "#09090a");
      rim.addColorStop(.57, "#161519");
      rim.addColorStop(1, "#515154");
      circle(c, 0, 0, .349, "#191a1c");
      circle(c, 0, 0, .335, rim);
      circle(c, 0, 0, .313, "#0c0a0c");
      const glass = c.createRadialGradient(-.064, -.075, .012, 0, 0, .292);
      glass.addColorStop(0, "#302226");
      glass.addColorStop(.58, "#20191c");
      glass.addColorStop(1, "#110e11");
      circle(c, 0, 0, .292, glass);

      if (power) {
        c.globalAlpha = fade * power;
        const flare = c.createRadialGradient(0, 0, .15, 0, 0, .72 + charge * .13);
        flare.addColorStop(0, "#ff312280");
        flare.addColorStop(.38, "#ec2a2247");
        flare.addColorStop(.71, "#a81b1419");
        flare.addColorStop(1, "#8d1b1100");
        circle(c, 0, 0, .86, flare);

        const burn = c.createRadialGradient(-.038, -.026, .004, 0, 0, .292);
        burn.addColorStop(0, "#ff6955");
        burn.addColorStop(.45, "#f73d30");
        burn.addColorStop(.76, "#dc2422");
        burn.addColorStop(.93, "#aa1c1c");
        burn.addColorStop(1, "#6d1415");
        circle(c, 0, 0, .292, burn);
        c.globalAlpha = fade;
      }

      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.hypot(dx, dy);
        if (dist > 4.55) continue;
        const falloff = 1 - .32 * (dist / 4.55);
        circle(c, dx * .057, dy * .057, .023, "#15101433");
        if (power) {
          c.globalAlpha = fade * power * falloff;
          circle(c, dx * .057, dy * .057, .0157, "#ff7b66");
          c.globalAlpha = fade;
        }
      }
      c.restore();
      // Small silk-screened unit numbers are part of the hardware, not a HUD.
      c.textAlign = "center";
      c.font = "600 " + Math.max(7, p * .066) + "px Titillium, system-ui";
      c.fillStyle = power > .6 ? "#d69589" : "#98999c";
      c.fillText("0" + (i + 1), x, y + p * .432);
    }
    if (charge) {
      const streak = c.createLinearGradient(width * .5 - p * 2.85, 0,
        width * .5 + p * 2.85, 0);
      streak.addColorStop(0, "#db281400");
      streak.addColorStop(.22, "#ed3d232a");
      streak.addColorStop(.72, "#f44c2b3b");
      streak.addColorStop(1, "#db281400");
      c.globalAlpha = fade * Math.pow(charge, 1.4) * .67;
      c.fillStyle = streak;
      c.fillRect(width * .5 - p * 2.85, y - 1, p * 5.7, 2);
    }
    c.restore();
  }

  function field(t) {
    const c = context;
    c.clearRect(0, 0, width, height);
    gantry(t);
    if (t < lightsOut + 36) return;
    const tint = ease((t - lightsOut - 100) / 1180);
    const dt = t - lightsOut;
    const headRadius = signal.radius;
    const cell = rect.w / plate.width;
    const settled = t >= lightsOut + 1870;
    const reach = Math.min(width, height) * 0.18;
    for (let k = 0; k < groups.length; k++) {
      const rgb = colors[k],
        luma = (rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722) / 255;
      const tone = Math.pow(luma, 0.78) * 255;
      const channel = (n) =>
        Math.round(
          blend(
            n === 0 ? 245 : n === 1 ? 89 : 62,
            Math.min(255, 10 + (0.37 * tone + 0.63 * rgb[n]) * 1.23),
            tint,
          ),
        );
      c.fillStyle =
        "rgb(" + channel(0) + " " + channel(1) + " " + channel(2) + ")";
      for (const dot of visibleGroups[k]) {
        const tx = rect.x + dot.u * rect.w,
          ty = rect.y + dot.v * rect.h;
        let x = tx,
          y = ty;
        const foot = ease((ty / height - 0.67) / 0.29);
        const ink =
          (0.77 + 0.23 * ease(tx / width)) *
          (1 - foot * (small ? 0.47 : 0.42 * (1 - ease(tx / width))));
        const bodyAlpha = ink * (0.63 + 0.36 * Math.sqrt(luma));
        const bodySize = Math.max(
          0.85,
          cell * (0.25 + 0.52 * Math.sqrt(luma)) * (0.93 + dot.weight * 0.12),
        );
        let alpha = bodyAlpha,
          size = bodySize;
        if (settled) {
          if (aim) {
            const dx = tx - aim.x,
              dy = ty - aim.y;
            const strength = clamp(1 - (dx * dx + dy * dy) / (reach * reach));
            x += dx * strength * 0.083;
            y += dy * strength * 0.083;
            alpha = Math.min(1, alpha + strength * 0.24);
            size *= 1 + strength * 0.14;
          }
        } else {
          const sx = lampX(dot.light) + dot.dx * headRadius * .88;
          const sy = signal.y + dot.dy * headRadius * .88;
          const u = clamp((dt - 36 - dot.lag * 103) / (1190 + dot.lag * 529));
          const sweep = ease(u);
          const arc = Math.sin(Math.PI * u);
          // First the lens opens outward from each emitter; then the exact
          // colours of the photograph take over without a cut or an overlay.
          const blow = Math.pow(1 - Math.exp(-u * 9), 1.20) * Math.pow(1 - u, 2.16);
          const vx = (dot.dx * .37 + dot.spin * .11 + (dot.light - 2) * .048) * width;
          const vy = (dot.dy * .54 - dot.dx * .09) * height;
          x = blend(sx, tx, sweep) + blow * vx;
          y = blend(sy, ty, sweep) + blow * vy - arc * (.07 + .08 * dot.weight) * height;
          alpha = blend((.26 + .5 * dot.weight) * ease(u / .065), bodyAlpha, tint);
          size = blend(Math.max(.7, headRadius * .033), bodySize, sweep);
          // Sparse short optical trails, restricted to the first part of
          // flight. They provide velocity without adding another light event.
          if (u > .032 && u < .24 && dot.weight > .966) {
            const cut = .10 * (1 - u / .24);
            c.globalAlpha = alpha * .31 * ease((u - .032) / .04);
            c.strokeStyle = c.fillStyle;
            c.lineWidth = Math.max(.65, size * .54);
            c.beginPath();
            c.moveTo(x - vx * cut, y - vy * cut);
            c.lineTo(x, y);
            c.stroke();
          }
        }
        if (alpha < 0.015) continue;
        c.globalAlpha = alpha;
        c.fillRect(x - size * 0.5, y - size * 0.5, size, size);
      }
    }
    c.globalAlpha = 1;
  }
  const carSize = (w) => Math.min(w * (w <= 650 ? 0.132 : 0.052), 77);
  function parked(w = width, h = height) {
    const compact = w <= 650;
    const unblockedY = footer.offsetTop - carSize(w) * (470 / 1600) - 8;
    return {
      x: w * (compact ? 0.859 : 0.895),
      y: Math.min(h * (compact ? 0.798 : 0.853), unblockedY),
    };
  }
  function choreograph(t) {
    const progress = clamp((t - lightsOut - 990) / 1700),
      park = parked();
    const cross = ease(progress / 0.7),
      turn = ease((progress - 0.68) / 0.32);
    const sx = letters.x - 32,
      sy = letters.y + letters.h * 0.15;
    const endX = letters.x + letters.w * 1.07,
      endY = letters.y + letters.h * 0.9;
    const x = blend(blend(sx, endX, cross), park.x, turn);
    const y =
      blend(blend(sy, endY, cross), park.y, turn) -
      Math.sin(turn * Math.PI) * height * 0.045;
    const a = Math.atan2(endY - sy, endX - sx);
    pose = {
      x,
      y,
      angle: blend(a, 0, ease((progress - 0.58) / 0.42)),
      alpha: ease(progress / 0.13),
      size: carSize(width),
    };
    // Each edge follows the car's actual sweep. Row masks retain the printed glyph shapes.
    rows.forEach((row, i) => {
      const nose = (blend(sx, endX, cross) - letters.x + 12) / letters.w;
      const delay = i * 0.085;
      const reveal = clamp((nose - delay) / (1.01 - delay));
      const pull = 1 - ease(reveal);
      // The aperture follows the nose while the type moves through it, like printed
      // lines being pulled into register. The four approved outlines stay intact.
      row.style.clipPath =
        "inset(0 " + (100 * (1 - reveal)).toFixed(2) + "% 0 0)";
      row.firstElementChild.style.transform = pull
        ? "translate(" +
          (-9 * pull).toFixed(2) +
          "%," +
          ((41 + i * 6) * pull).toFixed(2) +
          "%)"
        : "";
    });
    const deck = ease((t - lightsOut - 1860) / 780),
      credit = ease((t - lightsOut - 2140) / 650);
    view.style.setProperty("--cover-mast", String(credit));
    pit.style.setProperty("--deck", String(deck));
    pit.style.setProperty("--controls", String(credit));
    const phase =
      t < lightsOut
        ? "signals"
        : t < lightsOut + 1450
          ? "flight"
          : t < lastFrame
            ? "portrait"
            : "ready";
    if (pit.dataset.phase !== phase) pit.dataset.phase = phase;
    window.dispatchEvent(new Event("season-cover-pose"));
  }
  function revealControls() {
    const moveFocus = document.activeElement === skipButton;
    skip?.abort();
    pit.classList.remove("exposing");
    footer.inert = mast.inert = false;
    if (moveFocus) footer.querySelector("#depart").focus({ preventScroll: true });
  }

  function draw(now) {
    frame = 0;
    if (!visible || !width || !rect) return;
    if (startTime !== null) {
      time = Math.max(0, Math.min(lastFrame, now - startTime));
      choreograph(time);
    } else if (!pose) choreograph(lastFrame);
    if (context) field(time);
    if (startTime !== null && time < lastFrame) schedule();
    else if (startTime !== null) {
      startTime = null;
      revealControls();
    }
  }
  function finish() {
    root.classList.remove("grid-arrival");
    startTime = null;
    time = lastFrame;
    revealControls();
    if (rect) choreograph(time);
    schedule();
  }
  function skipOnIntent(e) {
    const onSkip = e.target instanceof Element && e.target.closest("#skip-opening");
    if (onSkip && (e.type !== "keydown" || e.key !== "Escape")) return;
    if (e.type === "keydown") {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
      } else if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown",
        "PageUp", "Home", "End", " "].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    }
    if (e.type === "wheel" && (e.ctrlKey || e.metaKey)) return;
    finish();
  }
  function start(replay) {
    const first = root.classList.contains("grid-arrival");
    pit.classList.toggle("stipple-fallback", !context);
    layout();
    if ((!replay && !first) || !context || reduce.matches) {
      finish();
      return;
    }
    root.classList.remove("grid-arrival");
    try {
      sessionStorage.setItem("rg.racing-line.2026.1.lights", "1");
    } catch {}
    skip?.abort();
    skip = new AbortController();
    const moveFocus = mast.contains(document.activeElement) || footer.contains(document.activeElement);
    pit.classList.add("exposing");
    footer.inert = mast.inert = true;
    if (moveFocus) skipButton.focus({ preventScroll: true });
    time = 0;
    startTime = performance.now();
    choreograph(0);
    field(0);
    for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
      addEventListener(type, skipOnIntent, {
        capture: true,
        passive: type !== "keydown",
        signal: skip.signal,
      });
    schedule();
  }
  function point(e) {
    if (
      !visible ||
      reduce.matches ||
      startTime !== null ||
      e.pointerType === "touch"
    )
      return;
    const box = pit.getBoundingClientRect();
    aim = { x: e.clientX - box.left, y: e.clientY - box.top };
    schedule();
  }
  document
    .querySelector("#view")
    .addEventListener("pointermove", point, { passive: true });
  document.querySelector("#view").addEventListener("pointerleave", () => {
    aim = null;
    schedule();
  });
  const fit = () => {
    layout();
    if (rect && startTime === null) choreograph(lastFrame);
  };
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(fit);
    for (const el of [pit, title, footer]) observer.observe(el);
  } else addEventListener("resize", fit, { passive: true });
  reduce.addEventListener("change", (event) => {
    if (event.matches) finish();
  });
  window.SeasonCover = {
    start,
    skip: finish,
    getPose: () => pose,
    getDock: parked,
    setVisible(value) {
      if (visible === value) return;
      visible = value;
      if (visible) {
        layout();
        schedule();
      } else if (startTime !== null) finish();
    },
  };
})();

(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const score = window.RacingScore,
    pages = window.SeasonBook;
  const view = $("#view"),
    world = $("#world"),
    foreground = $("#foreground"),
    pit = $("#pit"),
    machine = $("#machine");
  const track = $("#ink").getContext("2d"),
    carCanvas = machine.querySelector("canvas");
  const carContext = carCanvas.getContext("2d");
  const rest = $("#rest"),
    detail = $("#detail"),
    library = $("#library"),
    ending = $("#ending");
  const trackControls = $("#track-controls");
  const mast = view.querySelector(".mast");
  const brand = mast.querySelector(".site-brand");
  const shelf = $("#shelf");
  const panels = $("#collection-panels");
  const passageReturn = $("#passage-return");
  const collectionTabs = new Map([...$("#shelves").querySelectorAll("a")].map(a => [a.hash, a]));
  const showPanel = window.createCollectionPanels(panels, visitPanelItem);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const carNames = ["rosso-qvist", "argent-f226", "midnight-tevy"];
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const key = "rg.racing-line.2026.1";
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(key)) || {};
  } catch {}
  let selected = carNames.includes(saved.car) ? saved.car : carNames[0];
  let finished = saved.finished === true;
  let lastPosition = Number.isFinite(saved.position) ? saved.position : 0;
  let frontier = clamp(Number(saved.frontier) || 0, 0, 1),
    pendingLanding = false;
  let mode = "route",
    W = 0,
    H = 0,
    U = 0,
    origin = 0,
    dock = null,
    mergeX = 0,
    limit = 0,
    factor = 1,
    cam = 0;
  let small = false,
    raf = 0,
    writeTimer = 0,
    current,
    controlField,
    mastInk,
    lastActive = "",
    assets,
    lastPose = "";
  let travelEase = 110,
    launchTime = null,
    goingTo = null,
    travelPosition = 0,
    lastFrame = 0;
  let openingVisit = true, reelVisit = false, snapCamera = true;
  let activeHash = location.hash;
  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  view.addEventListener("click", (e) => {
    if (
      e.target.closest("button,a,#track-controls") ||
      document.querySelector("dialog[open]") ||
      e.detail === 0 ||
      cam < W * 0.48 ||
      performance.now() - lastGesture < 400
    )
      return;
    moveBy(e.clientX < W * 0.28 ? -1 : 1);
  });
  let lastGesture = -Infinity;
  const byPage = (n) => pages[n - 1];
  const bodyFrameFor = (image) => {
    const original = window.SeasonBodyFrames?.[image.src];
    if (!original) return image;
    const [src, width, height, source, alt] = original;
    return { ...image, src, aspect: width / height, source, alt };
  };
  const photoAspect = ({ aspect, box: [left, top, right, bottom] }) =>
    aspect ?? (right - left) / (bottom - top);
  const chapters = score.marks.filter(m => [8, 17, 24, 33].includes(m.page));
  // Four different moves through one world. Widths are measured in viewport
  // lengths; rates and headings are functions of distance, never elapsed time.
  const chapterShots = {
    8:  { name: "lift",    lead: [1.07, 1.04], peak: .60, bank: .023,
      zoom: [.122, .153], slide: -.071, crane: -.129, paper: .92, fold: [.12, .88] },
    17: { name: "widen",   lead: [1.24, 1.12], peak: .51, bank: -.055,
      zoom: [.370, .217], slide: -.105, crane: .085, deskCrane: .052, paper: -1.43, fold: [.10, .88] },
    24: { name: "traverse",lead: [1.15, 1.10], peak: .56, bank: .089,
      zoom: [.127, .150], slide: -.176, crane: -.045, paper: .47, fold: [.12, .85] },
    33: { name: "settle",  lead: [1.12, 1.09], peak: .44, bank: -.027,
      zoom: [.132, .144], slide: .139, crane: -.055, paper: 2.45, fold: [.11, .86] },
  };
  const chapterEnvelope = (u, peak) => u < peak ? smooth(u / peak) : smooth((1 - u) / (1 - peak));
  let fittedMonaco = null;
  function chapterHandoff() {
    return openingVisit || pullback ? null : chapterLensAt(cam, fittedMonaco);
  }
  function chapterLensAt(position, monacoCue) {
    if (position < origin || motion.matches) return null;
    const device = small ? 1 : 0;
    for (const chapter of chapters) {
      const cue = chapter.page === 17 && monacoCue ? monacoCue : chapterShots[chapter.page];
      const station = coordFor(chapter);
      const width = W * cue.lead[device];
      const t = (position - station + width) / width;
      if (t <= 0 || t >= 1) continue;
      const lens = chapterEnvelope(t, cue.peak);
      // The dolly starts turning before the folio catches up; all channels
      // share a zero slope at both ends, so pausing or reversing is seamless.
      const lead = chapterEnvelope(t, Math.max(.23, cue.peak - (cue.name === "traverse" ? .23 : .16)));
      const settle = chapterEnvelope(t, Math.min(.78, cue.peak + (cue.name === "settle" ? .23 : .16)));
      const tone = smooth(clamp((t - cue.fold[0]) / (cue.fold[1] - cue.fold[0]), 0, 1));
      const mobileTilt = small ? .64 : 1;
      return {
        chapter, angle: cue.paper, tone,
        // Let the contact print read as a separate layer through the catch.
        // Scale and position stay locked to the world; only the shadow changes.
        lift: smooth(clamp((t - .43) / .32, 0, 1)) * smooth(clamp((1 - t) / .25, 0, 1)),
        depth: .092 * Math.sin(Math.PI * tone),
        bank: cue.bank * mobileTilt * (cue.name === "traverse" ? lead - .61 * settle : lens),
        zoom: 1 - cue.zoom[device] * lens,
        dx: W * cue.slide * (small ? .74 : 1) * lead,
        dy: H * (small ? cue.crane * .53 : cue.deskCrane ?? cue.crane) * settle,
      };
    }
    return null;
  }
  function chapterLabel() {
    const reading = cam + W * (small ? .045 : .15);
    const current = chapters.findLast(m => pixel(m.x) <= reading);
    return current ? "Act " + ["I","II","III","IV"][chapters.indexOf(current)] : null;
  }
  function fitMonacoHandoff() {
    // On wide screens different real photographs can occupy the last two
    // Monaco slots. Frame their shared vertical passage using the actual mounts.
    if (small || W / H < 1.65) return null;
    const chapter = chapters.find(m => m.page === 17);
    const cue = chapterShots[17];
    const outgoing = nodes.filter(n => n.item.page === 16 && !n.element.hidden && n.layoutBounds);
    const incoming = nodes.find(n => n.item.page === 17 && !n.element.hidden && n.layoutBounds);
    if (!outgoing.length || !incoming) return null;
    const t = cue.peak, position = coordFor(chapter) - W * cue.lead[0] * (1 - t);
    const anchor = carAnchor(position);
    const lead = chapterEnvelope(t, Math.max(.23, t - .16));
    const settle = chapterEnvelope(t, Math.min(.76, t + .16));
    function edges(zoom, crane) {
      const projection = camera.frame(position + anchor, anchor, 0, {
        zoom, bank: cue.bank, dx: W * cue.slide * lead, dy: H * crane * settle,
      });
      function span(n) {
        const {x,y,w} = n.layoutBounds, h = n.element.offsetHeight;
        const heights = [[x,y], [x+w,y], [x,y+h], [x+w,y+h]]
          .map(([x,y]) => projection.project({x,y}).y);
        return [Math.min(...heights), Math.max(...heights)];
      }
      return [Math.min(...outgoing.map(n => span(n)[0])), span(incoming)[1]];
    }
    const baseZoom = 1 - cue.zoom[0];
    const [top, bottom] = edges(baseZoom, cue.deskCrane);
    if (Math.min(H - top, bottom) >= H * .105) return null;
    const gap = (top - bottom) / H;
    const zoom = Math.min(baseZoom, baseZoom * .80 / Math.max(.80, gap));
    const [above, below] = edges(Math.max(.54, zoom), 0);
    const crane = clamp((H - above - below) / (2 * H * settle), -.12, .18);
    return {...cue, zoom: [1 - Math.max(.54, zoom), cue.zoom[1]], deskCrane: crane};
  }
  const fieldAt = (x) =>
    score.fields.reduce(
      (field, next) => (next.x <= x ? next : field),
      score.fields[0],
    );
  function save() {
    clearTimeout(writeTimer);
    writeTimer = 0;
    try {
      const other = JSON.parse(localStorage.getItem(key));
      if (other) {
        finished ||= other.finished === true;
        frontier = Math.max(frontier, clamp(Number(other.frontier) || 0, 0, 1));
        if (openingVisit || mode === "collection") saved = other;
      }
    } catch {}
    // Viewing the title sequence is independent of the reader's bookmark.
    if (mode === "route" && !openingVisit && !reelVisit && limit && location.hash === activeHash &&
        history.state?.passageReturn !== "line") {
      if (history.state?.linePosition !== lastPosition) {
        try {
          history.replaceState({ ...history.state, linePosition: lastPosition, lineHash: activeHash }, "");
        } catch {}
      }
      saved = { ...saved, position: lastPosition, page: currentMark(lastPosition * limit).page, at: location.hash };
    }
    Object.assign(saved, { car: selected, frontier, finished });
    try { localStorage.setItem(key, JSON.stringify(saved)); } catch {}
  }
  function writeSoon() {
    if (!writeTimer) writeTimer = setTimeout(save, 150);
  }
  // All landmarks, the ink and the vehicle use the same world coordinate.
  function lineY(x) {
    const p = (x - origin) / U;
    const points = score.bends;
    let lo = 0,
      hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (points[mid].x < p) lo = mid + 1;
      else hi = mid;
    }
    const right = points[lo],
      left = points[Math.max(0, lo - 1)];
    const t =
      right === left
        ? 0
        : smooth(clamp((p - left.x) / (right.x - left.x), 0, 1));
    const base = mix(left.height, right.height, t);
    const bend = small ? mix(0.53, base, 0.74) : base;
    return H * bend;
  }
  function roadY(x) {
    const t = smooth(clamp(x / origin, 0, 1));
    return mix(H * (small ? 0.638 : 0.555), lineY(x), t);
  }
  // The parking place and the first Barcelona apex are the two ends of one lane.
  // Both ends have horizontal tangents, so the join to the original road is smooth.
  function racingY(x) {
    if (x >= mergeX) return roadY(x);
    const t = smooth(clamp((x - dock.x) / (mergeX - dock.x), 0, 1));
    return mix(dock.y, roadY(mergeX), t);
  }
  function pixel(x) {
    return origin + x * U;
  }
  function carAnchor(position = cam) {
    const t = smooth(clamp(position / (origin * 1.22), 0, 1));
    return mix(dock.x, W * (small ? 0.28 : 0.307), t);
  }
  function coordFor(mark) {
    return clamp(pixel(mark.x) - W * (small ? 0.045 : 0.15), 0, limit);
  }
  function currentMark(position = cam) {
    const x = (position + carAnchor(position) - origin) / U;
    return score.marks.reduce(
      (a, b) => (b.x <= x + 0.09 ? b : a),
      score.marks[0],
    );
  }
  // The large crossing plates reach farther into the road. Every solid print
  // sits above the car and line, while the pale photographic impressions sit below.
  const crossings = new Set([
    3, 4, 8, 9, 11, 14, 17, 18, 22, 24, 26, 27, 30, 33, 34, 37, 40, 43, 44, 46,
  ]);
  const nodes = score.items.map((item) => {
    const page = byPage(item.page),
      element = make(
        item.kind === "photo" ? "figure" : "div",
        "item " + item.kind + " " + (item.style || ""),
      );
    const field = fieldAt(item.x);
    element.style.color = field.ink;
    element.style.setProperty("--accent", field.accent);
    let image = null,
      data = null;
    if (item.kind === "date") {
      element.append(make("i", "", item.title));
    } else if (item.kind === "photo") {
      data = bodyFrameFor(page.images[item.index]);
      image = make("img");
      image.alt = data.alt || page.title;
      image.draggable = false;
      image.decoding = "async";
      element.append(image);
      if (item.caption) element.append(make("figcaption", "", item.caption));
    } else {
      if (item.label) element.append(make("small", "", item.label));
      if (item.title) {
        const heading = make("h2", "", item.title);
        if (item.style === "race") {
          heading.classList.add("race-stop");
          heading.addEventListener("click", (e) => {
            e.stopPropagation();
            if (performance.now() - lastGesture > 400) openPassage(item.page);
          });
        }
        if (!["voice", "stat"].includes(item.style)) {
          heading.setAttribute("aria-label", item.title);
          heading.replaceChildren();
          for (const word of item.title.split(" ")) {
            const clip = make("span", "word-mask");
            clip.setAttribute("aria-hidden", "true");
            clip.append(make("span", "word-ink", word));
            heading.append(clip, " ");
          }
        }
        element.append(heading);
      }
      if (item.text) element.append(make("p", "body", item.text));
    }
    if (image) {
      element.addEventListener("click", (e) => {
        if (performance.now() - lastGesture > 400 && cam > W * 0.5) {
          e.stopPropagation();
          stop();
          suspend();
          window.SeasonPhotos?.open(photosFor(page), item.index);
        }
      });
    }
    const crosses = image && crossings.has(item.page) && item.index === 0;
    (image ? foreground : world).append(element);
    const reveals = [...element.querySelectorAll(".word-ink")];
    return {
      item,
      element,
      image,
      data,
      crosses,
      reveals,
      heading: element.querySelector("h2"),
      lastTitlePhase: null,
      left: 0,
      width: 0,
    };
  });
  const textNodes = nodes.filter((node) => node.item.kind === "words");
  const actPrints = new Map(nodes.filter(n => n.image && n.item.index === 0 &&
    chapters.some(chapter => chapter.page === n.item.page)).map(n => [n.item.page, n.element]));
  let liftedPrint = null, readingStock = "";
  const impressions = score.impressions.map(({ x, src, composition }) => {
    const el = make("img", "impression " + composition);
    el.alt = "";
    el.decoding = "async";
    world.insertBefore(el, world.querySelector(".item"));
    return { el, x, src, spot: composition.startsWith("spot "), depth: "" };
  });
  // The grain is optically behind the folio. Only these feathered imprints
  // lag slightly within the common camera, never the lead photos or the car.
  function paintEditorialDepth(handoff, inkAt) {
    const print = handoff ? actPrints.get(handoff.chapter.page) : null;
    if (liftedPrint !== print) {
      liftedPrint?.classList.remove("folio-raised");
      liftedPrint?.style.removeProperty("--print-lift");
      print?.classList.add("folio-raised");
      liftedPrint = print;
    }
    if (print) print.style.setProperty("--print-lift", handoff.lift.toFixed(3));
    const onReading = !openingVisit && !pullback && cam > origin && limit - cam > W * 1.5;
    const enabled = onReading && !motion.matches;
    // The existing reserved scrollbar gutter wears the same stock, without
    // resizing either canvas or affecting the cover, Collection or final run.
    const stock = onReading ? inkAt(W - 1, H * .50).paper : "";
    if (stock !== readingStock) {
      const root = document.documentElement;
      if (stock) root.style.setProperty("--reading-stock", stock);
      else root.style.removeProperty("--reading-stock");
      if (Boolean(stock) !== Boolean(readingStock)) root.toggleAttribute("data-reading-stock", Boolean(stock));
      readingStock = stock;
    }
    const readingInset = W * (small ? .045 : .15);
    for (const impression of impressions) {
      const { el, x, src, spot } = impression;
      const station = pixel(x);
      const distance = Math.abs(station - cam);
      el.style.visibility = distance < W * 2.1 ? "" : "hidden";
      if (distance < W * 2.1) {
        if (!el.hasAttribute("src")) el.src = src;
      } else if (distance > W * 4 && el.hasAttribute("src")) {
        el.removeAttribute("src");
      }
      // Keep small registration marks pinned; the large ghost prints alone
      // belong to the deeper plane. The distance curve has no idle motion.
      const u = (cam + readingInset - station) / W;
      const onSheet = enabled && !spot ? smooth(clamp(1 - Math.abs(u) / 1.28, 0, 1)) : 0;
      const root = u * onSheet * W * (small ? .090 : .123);
      const drift = onSheet ? `translate(${root.toFixed(2)}px,${(root * -.32).toFixed(2)}px)` : "";
      if (drift !== impression.depth) {
        if (drift) el.style.setProperty("--impression-drift", drift);
        else el.style.removeProperty("--impression-drift");
        impression.depth = drift;
      }
    }
  }
  // Park each photograph in an unused slot on the same continuous canvas.
  // All mounts share one affine projection: disjoint world rectangles remain
  // disjoint at every scroll position, including where the route doubles back.
  function placePrints(textTop, textBottom) {
    // The photograph has to fit in the actual clear reading area, including
    // the fixed navigation, short displays and the chapter lens.
    const padX=W*(small?.041:.046);
    const padY=Math.max(H*.088,textTop+4), floor=Math.min(H*.905,textBottom-4);
    const air=Math.max(8,Math.min(W,H)*.020);
    const intersects=(x,y,w,h,r)=>x<r.x+r.w+air&&x+w>r.x-air&&y<r.y+r.h+air&&y+h>r.y-air;
    const reserved=textNodes.map(n=>{
      const e=n.element,scale=parseFloat(e.style.scale)||1,hh=e.offsetHeight*scale;
      return {x:n.mount.x+n.left,y:n.mount.y+e.offsetTop+(e.style.bottom?e.offsetHeight-hh:0),w:n.width*scale,h:hh};
    });
    const shots=nodes.filter(n=>n.image);
    const isLead=n=>n.item.index===0&&Math.abs(pixel(n.item.x)-n.station)<W*.69;
    const isAct=n=>chapters.some(m=>m.page===n.item.page);
    const frameAt=(station,preferred)=>{
      const park=clamp(station-W*(small?.045:.15),W*.84,limit-W*.28);
      const m=camera.mount(park+W*(small?.045:.15));
      const lens=chapterLensAt(park,null),anchor=carAnchor(park);
      const projection=lens&&camera.frame(park+anchor,anchor,0,lens);
      return {park,x:m.x+park,y:m.y,shift:Math.abs(station-preferred)/W,projection};
    };
    const ordered=[...shots].sort((a,b)=>(isAct(b)-isAct(a))||(isLead(b)-isLead(a))||a.item.x-b.item.x);
    for (const n of ordered) {
      const e=n.element,photo=n.image;
      const aspect = photoAspect(n.data);
      const lead=isLead(n), act=isAct(n), portrait=aspect<1.0;
      const baseX=n.mount.x+n.left, baseY=n.mount.y+e.offsetTop;
      const desired=lead?n.station:pixel(n.item.x);
      const sideBySide = act && (n.item.page === 8 || n.item.page === 24);
      const xCap=small?.91:sideBySide?.408:act?.58:lead?.64:.54;
      const yCap=small?(portrait?.49:.37):act?(portrait?.60:.54):(portrait?.56:.47);
      const preferredW=Math.min(W*xCap,H*yCap*aspect);
      const note=n.item.caption ? (small ? 20 : 22) : 0;
      let choice=null;
      const offsets=act?[0,-.18,.20,-.40,.42]:[0,-.20,.22,-.43,.47,-.68,.72,-.96,1.02,-1.26,1.33,-1.7,1.74,2.02,-2.02,-2.38,2.45];
      const frames=offsets.map(o=>frameAt(desired+o*W,desired));
      for(const scale of [1,.96,.90,.84,.78,.72,.65,.58,.51]){
        const w=preferredW*scale, photoHeight=w/aspect,h=photoHeight+note;
        for(const f of frames){
          if(act && f.shift > .01 && choice?.scale>=.84) continue;
          const xl=f.x+padX, xr=f.x+W-padX-w;
          const yt=f.y+padY, yb=f.y+floor-h;
          if (xr<xl||yb<yt) continue;
          const near=reserved.filter(r=>intersects(xl,yt,xr-xl+w,yb-yt+h,r));
          const desireX=act?baseX:clamp(baseX,xl,xr);
          const desireY=act?baseY:clamp(baseY,yt,yb);
          const xs=[desireX,xl,xr,(xl+xr)/2];
          const ys=[desireY,yt,yb,(yt+yb)/2];
          for(const r of near){
            if(r.x>=xl-air-w&&r.x<=xr+w+air)xs.push(r.x-w-air-.5,r.x+r.w+air+.5);
            if(r.y>=yt-air-h&&r.y<=yb+h+air)ys.push(r.y-h-air-.5,r.y+r.h+air+.5);
          }
          const uniqX=[...new Set(xs.map(z=>clamp(z,xl,xr)))],uniqY=[...new Set(ys.map(z=>clamp(z,yt,yb)))];
          for(const x of uniqX) for(const y of uniqY){
            if(near.some(r=>intersects(x,y,w,h,r)))continue;
            if(f.projection && [[x,y],[x+w,y],[x+w,y+h],[x,y+h]].some(([px,py])=>{
              const point=f.projection.project({x:px,y:py});
              return point.x<padX*.52||point.x>W-padX*.52||
                point.y<padY||point.y>floor;
            })) continue;
            const side=n.item.lane==="upper"?0.28:.60;
            const ask=act?3:lead?.67:.51;
            const cost=(1-scale)*13+f.shift*ask+
              Math.abs(x-baseX)/W*(act?.92:.30)+
              Math.abs(y-baseY)/H*(act?1.08:.38)+
              Math.abs((y-f.y+h/2)/H-side)*.12;
            if(!choice||cost<choice.cost)choice={x,y,w,h,photoHeight,park:f.park,scale,cost};
          }
        }
        if(choice&&choice.scale>=.90&&choice.cost<.80) break;
      }
      // Content is never cut or piled up when an exceptionally narrow
      // viewport cannot fit everything. It stays in its original race reader.
      n.photoPark=choice?.park??null;
      e.dataset.folio=String(n.item.page)+"."+String(n.item.index+1);
      e.dataset.park=choice?String(choice.park):"";
      e.dataset.scale=choice?choice.scale.toFixed(2):"";
      if(!choice){e.hidden=true;continue;}
      e.hidden=false;
      Object.assign(e.style,{left:choice.x+"px",top:choice.y+"px",bottom:"",width:choice.w+"px",height:choice.photoHeight+"px",translate:"none"});
      n.inkSample={x:choice.x+choice.w/2,y:choice.y+choice.photoHeight/2};
      n.layoutBounds={x:choice.x,y:choice.y,w:choice.w,h:choice.h};
      reserved.push(n.layoutBounds);
      photo.style.objectFit="contain";
    }
  }
  function arrange() {
    W = view.clientWidth;
    H = view.clientHeight;
    if (!W || !H) return;
    small = W < 650;
    U = small ? W * 1.36 : Math.min(W * 0.90, H * 1.43);
    origin = W * (small ? 1.06 : 1.035);
    dock = window.SeasonCover.getDock(W, H);
    mergeX = pixel(score.bends[0].x);
    const storyEnd = Math.max(1, pixel(score.end) - W * 0.5);
    // A clear run from the last print to the timing line on Hamilton Straight.
    limit = storyEnd + W * (small ? 1.85 : 1.46);
    factor = small ? 1.28 : 1.62;
    $("#runway").style.height = Math.ceil(limit / factor) + H + "px";
    const dpr = Math.min(devicePixelRatio || 1, 2);
    $("#ink").width = Math.round(W * dpr);
    $("#ink").height = Math.round(H * dpr);
    track.setTransform(dpr, 0, 0, dpr, 0, 0);
    camera = window.createLapCamera({
      width: W, height: H, gate: mergeX, finish: limit + carAnchor(limit), dock,
      entryY: racingY, carAnchor, reduced: motion.matches
    });
    impressions.forEach(({ el, x }) => {
      el.style.left = pixel(x) + "px";
    });
    // Measure the navigation even when the cover is in front of the racing line.
    const controlsHidden = trackControls.hidden;
    trackControls.hidden = false;
    const textTop = Math.max(H * 0.098, mast.offsetTop + mast.offsetHeight + 8);
    const textBottom = Math.min(H * 0.945, trackControls.offsetTop - 8);
    trackControls.hidden = controlsHidden;
    const chaptersByPage = new Map(chapters.map(m => [m.page,m]));
    nodes.forEach((node) => {
      const { item, element, data } = node;
      const act = chaptersByPage.get(item.page);
      if (act) {
        // At an act's neutral camera position, keep the folio, print and
        // excerpt in their own lanes. These pieces remain on the lap world.
        const park = pixel(act.x) - W*(small ? .045 : .15);
        const margin = W*(small ? .075 : .085);
        let x = margin, y, power;
        const openSide=act.page===8||act.page===24;
        if(data){
          const aspect = photoAspect(data);
          x=small?W*.05:W*(openSide?.53:.39);
          y=H*(small?.36:openSide?.22:.325);
          power=Math.min(W*(small?.91:.58),H*(small?.49:.60)*aspect);
          element.style.height=(power/aspect)+"px";
        }else if(item.style==="act"){
          y=H*(small?.135:openSide?.15:.105);
          power=W*(small?.88:openSide?.43:.78);
        }else{
          y=H*(small?.795:openSide?.57:.51);
          power=W*(small?.87:openSide?.365:.28);
        }
        node.left=park+x;
        node.width=power;
        element.style.left=node.left+"px";
        element.style.top=y+"px";
        element.style.bottom="";
        element.style.width=power+"px";
        return;
      }
      if (item.kind === "date") {
        node.left = pixel(item.x);
        element.style.left = node.left + "px";
        node.width = element.offsetWidth;
        return;
      }
      let width = item.size * U;
      if (data) {
        const next = nodes.find(
          (n) => n.item.x > item.x && n.item.lane === item.lane,
        );
        const available = next ? (next.item.x - item.x - 0.038) * U : W;
        width = Math.min(
          width * (node.crosses ? 1.3 : 1.13),
          available,
          W * (small ? 0.90 : 0.908),
        );
      }
      const closingCopy = small && item.style === "end";
      // Keep the epilogue with its photograph, before the car reaches the flag.
      const left = closingCopy
          ? Math.max(pixel(item.x), storyEnd + W * 0.05)
          : pixel(item.x),
        upper = item.lane === "upper";
      if (small && item.kind === "words") {
        const next = nodes.find(
          (n) => n.item.x > item.x && n.item.lane === item.lane,
        );
        width = Math.min(
          Math.max(width, Math.min(U * 0.81, item.size * U * 1.14)),
          next ? (next.item.x - item.x - 0.028) * U : W,
        );
      }
      if (closingCopy) width = Math.min(width, W * 0.9);
      const samples = [0, 0.25, 0.5, 0.75, 1].map((pos) =>
        roadY(left + width * pos),
      );
      const midY = node.crosses
        ? samples[2]
        : upper
          ? Math.min(...samples)
          : Math.max(...samples);
      const gap =
        H * (node.crosses ? -0.05 : data ? 0.025 : small ? 0.06 : 0.068);
      const edge = clamp(midY + (upper ? -gap : gap), textTop, textBottom);
      if (data) {
        const aspect = photoAspect(data);
        const room = upper ? edge - textTop : textBottom - edge;
        const h = Math.min(
          width / aspect,
          H * item.height * (node.crosses ? 1.48 : 1.21),
          Math.max(1, room - (item.caption ? 22 : 0)),
        );
        width = h * aspect;
        element.style.height = h + "px";
      }
      node.left = left;
      node.width = width;
      element.style.width = width + "px";
      element.style.left = left + "px";
      element.style.top = "";
      element.style.bottom = "";
      if (item.style === "stat" && item.page === 34) {
        const teamPhoto = nodes.find(
          (n) => n.item.page === 34 && n.item.kind === "photo",
        );
        const photoBottom = H - parseFloat(teamPhoto.element.style.bottom);
        const spaceAbove = photoBottom - parseFloat(teamPhoto.element.style.height) - H * 0.04;
        if (small && spaceAbove >= textTop + 48) {
          element.style.left = teamPhoto.left + "px";
          node.left = teamPhoto.left;
          node.width = W * 0.9;
          element.style.width = node.width + "px";
          element.style.bottom = H - spaceAbove + "px";
        } else {
          element.style.top = Math.min(Math.max(edge, photoBottom + 20), textBottom - 36) + "px";
        }
      } else if (upper)
        element.style.bottom = H - edge + (item.caption ? 12 : 0) + "px";
      else element.style.top = edge + "px";
    });
    // Fit the complete block after line wrapping, keeping its edge nearest the track fixed.
    const fits = textNodes.map(({ element, width }) => {
      const above = element.style.bottom !== "";
      const room = above
        ? H - parseFloat(element.style.bottom) - textTop
        : textBottom - parseFloat(element.style.top);
      const intendedRoom = element.classList.contains("act") ? H*(small ? .195 : .306) : room;
      const scale = clamp(Math.min(
        intendedRoom / Math.max(1, element.offsetHeight),
        width / Math.max(1, element.scrollWidth),
      ), 0, 1);
      return { element, above, scale };
    });
    fits.forEach(({ element, above, scale }) => {
      element.style.transformOrigin = above ? "left bottom" : "left top";
      element.style.scale = scale < 0.999 ? String(scale) : "";
    });
    const marksByPage = new Map(
      score.marks.map((mark) => [mark.page, pixel(mark.x)]),
    );
    for (const node of nodes) {
      node.station = marksByPage.get(node.item.page) ?? pixel(node.item.x);
      const mount = camera.mount(node.station);
      node.mount = mount;
      node.inkSample = {
        x: mount.x + node.left + node.width / 2,
        y: mount.y + node.element.offsetTop + node.element.offsetHeight / 2,
      };
      node.element.style.translate = mount.x+"px "+mount.y+"px";
    }
    placePrints(textTop, textBottom);
    fittedMonaco = fitMonacoHandoff();
    for (const imprint of impressions) {
      const mount = camera.mount(pixel(imprint.x));
      imprint.el.style.translate = mount.x+"px "+mount.y+"px";
    }
  }

  function requestImage(src) {
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    img.onload = () => {
      lastPose = "";
      requestPaint();
    };
    return img;
  }
  function selectCar(id) {
    if (!carNames.includes(id)) return;
    selected = id;
    lastPose = "";
    assets = requestImage("assets/cars/" + id + "-running.webp");
    document
      .querySelectorAll("[data-car]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.car === id)),
      );
    writeSoon();
    requestPaint();
  }
  const loaded = (i) => i && i.complete && i.naturalWidth;
  let camera,
    shot,
    pullback = 0,
    arrivalTime = null,
    arrivalZoom = 0;
  const caption = $("#lap-caption");
  const finishMemory = $("#finish-memory");
  // The elapsed beats, camera opening, etched line and paper tint all use
  // the same flag-arrival clock. The last two shots breathe after the sprint.
  const memoryShots = [...finishMemory.querySelectorAll("img")].map(img => {
    const [ms, x, y, tilt, gain] = img.dataset.beat.split(" ").filter(Boolean).map(Number);
    img.style.setProperty("--plate-gain", gain);
    return { img, ms, x, y, tilt, state: "idle" };
  });
  const plateau = memoryShots.length - 1;
  const release = memoryShots[plateau].ms;
  const finishDuration = release + 1100;
  const finishCue = (from, to) =>
    clamp((pullback * finishDuration - from) / (to - from), 0, 1);
  let memoryInFlight = 0, memoryFront = -1, memoryFrom = -1,
    memoryCrossAt = 0, memoryCrossSpan = 0, memoryProgress = -1;
  let printed = [];

  function requestFinishMemories() {
    // Use an edited mobile encode instead of sourcing full-size album images.
    // The first two shots and the resting plate have priority on a cold visit.
    const quality = W * Math.min(devicePixelRatio, 1.65) > 850 ? "wide" : "compact";
    const preferred = motion.matches ? [memoryShots[plateau]]
      : [memoryShots[0], memoryShots[1], memoryShots[plateau], ...memoryShots.slice(2, plateau)];
    for (const plate of preferred) {
      if (memoryInFlight >= 4) break;
      if (plate.state !== "idle") continue;
      const { img } = plate;
      plate.state = "loading";
      memoryInFlight++;
      img.fetchPriority = plate === memoryShots[0] || plate === memoryShots[1] ||
        plate === memoryShots[plateau] ? "high" : "auto";
      img.src = img.dataset[quality];
      const settle = ready => {
        plate.state = ready ? "ready" : "failed";
        memoryInFlight--;
        if (reelVisit || (mode === "route" && cam > limit - W * 5.5))
          requestFinishMemories();
        requestPaint();
      };
      img.decode().then(() => settle(true), () => settle(false));
    }
  }

  function resetFinishMemories() {
    for (const i of printed) {
      memoryShots[i].img.removeAttribute("data-print");
      memoryShots[i].img.style.opacity = "0";
    }
    printed = [];
    memoryFront = memoryFrom = -1;
    memoryCrossAt = memoryCrossSpan = 0;
    memoryProgress = -1;
  }

  function paintFinishMemories(time) {
    if (reelVisit || cam > limit - W * 5.5) requestFinishMemories();
    const p = pullback;
    const elapsed = p * finishDuration;
    // Stay off the whole montage on an unqualified End shortcut.
    const allowed = p > 0 && (reelVisit || finished || frontier > .995);
    view.classList.toggle("finish-memory-live", allowed);
    if (!allowed) {
      resetFinishMemories();
      finishMemory.hidden = true;
      delete finishMemory.dataset.shot;
      return false;
    }
    // Reversing away from the gate clears an outstanding dissolve. On the
    // actual run-in and on direct replays the clock stays strictly monotonic.
    if (elapsed + 4 < memoryProgress) resetFinishMemories();
    memoryProgress = elapsed;
    const take = motion.matches ? plateau : memoryShots.findLastIndex(plate => plate.ms <= elapsed);
    const mixAt = () => memoryCrossSpan
      ? smooth(clamp((time - memoryCrossAt) / memoryCrossSpan, 0, 1)) : 1;
    let weight = mixAt();
    if (weight >= .999) memoryFrom = -1;
    const ready = memoryShots[take].state === "ready";
    if (motion.matches) {
      memoryFront = ready ? plateau : -1;
      memoryFrom = -1;
      weight = 1;
    } else if (take !== memoryFront && ready && memoryFrom < 0) {
      memoryFrom = memoryFront;
      memoryFront = take;
      memoryCrossAt = time;
      const interval = (memoryShots[take+1]?.ms ?? finishDuration) - memoryShots[take].ms;
      memoryCrossSpan = memoryFrom >= 0 ? clamp(interval * .54, 122, 248) : 0;
      weight = mixAt();
    } else if (memoryFront < 0 && take > 0) {
      // The first eligible frame might have missed its cue on a cold visit.
      // Hold the latest actual print, never replace it with a blank plate.
      memoryFront = memoryShots.findLastIndex((plate, i) => i < take && plate.state === "ready");
    }
    const layers = [];
    if (memoryFrom >= 0 && weight < 1) layers.push([memoryFrom, 1-weight]);
    if (memoryFront >= 0) layers.push([memoryFront, weight]);
    for (const i of printed) if (!layers.some(layer => layer[0] === i)) {
      memoryShots[i].img.removeAttribute("data-print");
      memoryShots[i].img.style.opacity = "0";
    }
    const envelope = smooth(finishCue(0, 450));
    const tail = smooth(finishCue(release - 1250, finishDuration - 90));
    const luminance = mix(.64, .23, tail) * envelope;
    for (const [i, opacity] of layers) {
      const { img, ms, x, y, tilt } = memoryShots[i];
      const next = memoryShots[i+1]?.ms ?? finishDuration;
      const drift = i === plateau ? 1 : smooth(clamp((elapsed-ms)/(next-ms+180),0,1));
      const dx = x + (i === plateau ? 0 : (i % 2 ? .63 : -.63) * drift);
      const dy = y - (i === plateau ? 0 : .78 * drift);
      const scale = i === plateau ? 1.047 : 1.018 + .023 * drift;
      img.toggleAttribute("data-print", true);
      img.style.opacity = String(luminance * opacity);
      img.style.transform = `translate3d(${-50 + dx}%,${-50 + dy}%,0) scale(${scale}) rotate(${tilt}rad)`;
    }
    printed = layers.map(layer => layer[0]);
    finishMemory.hidden = !layers.length;
    if (memoryFront >= 0) finishMemory.dataset.shot = memoryShots[memoryFront].img.dataset.shot;
    else delete finishMemory.dataset.shot;
    // When the final image decodes after the clock, finish the dissolve rather
    // than snapping to a new watermark or leaving a stale intermediate.
    return memoryFrom >= 0 && weight < .999;
  }

  function setShot(time, anchor) {
    const atFlag = cam >= limit - 2 && (reelVisit || finished || frontier > 0.995);
    if (atFlag) {
      if (arrivalTime === null) {
        arrivalTime = time;
        arrivalZoom = pullback;
      }
      const elapsed = clamp((time - arrivalTime - 145) / finishDuration, 0, 1);
      pullback = motion.matches ? 1 : mix(arrivalZoom, 1, elapsed);
    } else {
      arrivalTime = null;
      pullback = motion.matches
        ? 0
        : Math.min(pullback, smooth(clamp(1 - (limit - cam) / (W * 0.84), 0, 1)));
    }
    // Open the lens under the first print. The camera's zoom is logarithmic,
    // so the circuit must start fitting early enough to read behind the reel.
    const reveal = finishCue(285, release + 390);
    const optic = mix(1 - (1 - reveal) ** 2.18, smooth(reveal), .23);
    shot = camera.frame(cam + anchor, anchor, optic, chapterHandoff());
    return atFlag && pullback < 1;
  }
  function drawVehicle(anchor) {
    const coverPose = window.SeasonCover.getPose();
    if (!coverPose) return;
    const departure = smooth(clamp(cam / (origin * 0.86), 0, 1));
    const size = mix(
      mix(
        coverPose.size,
        Math.min(W * (small ? 0.19 : 0.102), H * 0.31),
        departure,
      ),
      small ? 15 : 20,
      smooth(finishCue(315, release + 390)),
    );
    const x = cam === 0 ? coverPose.x : shot.ax;
    const y = cam === 0 ? coverPose.y : shot.ay;
    const angle = cam === 0 ? coverPose.angle : shot.bearing(cam + anchor);
    machine.style.visibility =
      coverPose.alpha || departure ? "visible" : "hidden";
    machine.style.opacity = String(mix(coverPose.alpha, 1, departure));
    // The same optical scale applies to the car and the surrounding spreads.
    // The closing lap has its own existing size curve.
    machine.style.width = size * (chapterHandoff()?.zoom ?? 1) + "px";
    machine.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${angle}rad)`;
    if (lastPose === selected || !loaded(assets)) return;
    carContext.clearRect(0, 0, 800, 470);
    carContext.drawImage(assets, 0, 0, 800, 470);
    lastPose = selected;
  }
  const rgb = (hex) => {
    const color = parseInt(hex.slice(1), 16);
    return [color >> 16, (color >> 8) & 255, color & 255];
  };
  const rgbCss = (channels) => `rgb(${channels.join(",")})`;
  const relativeLight = (channels) => channels.reduce((light, value, i) => {
    const v = value / 255;
    return light + [0.2126, 0.7152, 0.0722][i] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  }, 0);
  const contrastWith = (first, second) => (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
  function paintPaper(handoff) {
    if(handoff){
      const newer=fieldAt(handoff.chapter.x);
      const older=score.fields[score.fields.indexOf(newer)-1];
      const {angle,tone,depth}=handoff;
      if (tone === 0 || tone === 1) {
        const stock = tone ? newer : older;
        view.style.background = stock.paper;
        return () => stock;
      }
      // Treat the colour change as ambient paper light: no edge travels
      // across the type or prints. The slight shading follows the approach.
      const start = rgb(older.paper), end = rgb(newer.paper);
      const shade = t => start.map((v, i) => Math.round(mix(v, end[i], clamp(t, 0, 1))));
      const a = tone - depth, b = tone + depth;
      view.style.background = `linear-gradient(${90+angle*180/Math.PI}deg,${rgbCss(shade(a))},${rgbCss(shade(b))})`;
      const c=Math.cos(angle),s=Math.sin(angle),breadth=Math.abs(W*c)+Math.abs(H*s);
      const oldInk = relativeLight(rgb(older.ink)), newInk = relativeLight(rgb(newer.ink));
      return (x,y) => {
        const point = clamp(.5+((x-W/2)*c+(y-H/2)*s)/breadth, 0, 1);
        const paper = shade(mix(a, b, point)), light = relativeLight(paper);
        const oldRatio = contrastWith(light, oldInk), newRatio = contrastWith(light, newInk);
        const stock = oldRatio > newRatio ? older : newer;
        const ink = Math.max(oldRatio, newRatio) >= 4.5 ? stock.ink
          : contrastWith(light, 0) > contrastWith(light, 1) ? "#000000" : "#ffffff";
        const accent = contrastWith(light, relativeLight(rgb(stock.accent))) >= 4.5 ? stock.accent : ink;
        return { paper: rgbCss(paper), ink, accent };
      };
    }
    const runIn = smooth(clamp(1 - (limit - cam) / (W * 0.93), 0, 1));
    if (runIn || pullback) {
      const field = score.fields.at(-1);
      const charcoal = [23, 26, 30], red = [174, 18, 34];
      const tone = smooth(finishCue(5300, finishDuration - 80));
      const lift = smooth(finishCue(0, 1140));
      const start = rgb(field.paper);
      const stock = charcoal.map((c, i) => mix(start[i], c, Math.max(lift, .72 * runIn)));
      const paint = red.map((c, i) => Math.round(mix(stock[i], c, tone)));
      view.style.background = rgbCss(paint);
      document.documentElement.style.setProperty("--run-in-paper", view.style.backgroundColor);
      return () => field;
    }
    document.documentElement.style.removeProperty("--run-in-paper");
    const margin = W*(small ? .045 : .15);
    const readingPosition = cam+margin;
    const nextIndex = score.fields.findIndex(f => pixel(f.x)>readingPosition);
    const current = score.fields[nextIndex<0 ? score.fields.length-1 : Math.max(0,nextIndex-1)];
    const next = score.fields[nextIndex];
    const gap = next ? pixel(next.x)-readingPosition : Infinity;
    const transitionLength = W*.56;
    if (gap>=transitionLength || !next || current===next) {
      view.style.background=current.paper;
      return () => current;
    }
    // The edge of a new paper stock crosses the view on the approach to its
    // first spread. Its normal is fixed to the track at that chapter boundary.
    const angle=camera.directionAt(pixel(next.x)+carAnchor(cam)-margin);
    const xAxis=Math.cos(angle),yAxis=Math.sin(angle);
    const breadth=Math.abs(W*xAxis)+Math.abs(H*yAxis);
    const cutoff=smooth(gap/transitionLength);
    const stop=(cutoff*100).toFixed(3)+"%";
    view.style.background=`linear-gradient(${90+angle*180/Math.PI}deg,${current.paper} ${stop},${next.paper} ${stop})`;
    return (x,y) => .5+((x-W/2)*xAxis+(y-H/2)*yAxis)/breadth < cutoff ? current : next;
  }
  function paintTrack() {
    const { distance, zoom, at, path, reveal } = shot;
    track.clearRect(0, 0, W, H);
    const radius = (Math.hypot(W, H) * 1.5) / zoom;
    const begin = Math.max(camera.dock.x, distance - radius);
    const end = Math.min(camera.finish, distance + radius);
    track.lineCap = "round";
    track.lineJoin = "round";
    const arrivalInk = smooth(clamp(cam / (W * 0.09), 0, 1));
    const mapBlend = smooth(finishCue(285, 1360));
    const traceBeat = finishCue(250, release + 315);
    const trace = mix(traceBeat, smooth(traceBeat), .24);
    const traced = mix(camera.gate, camera.finish, trace);
    function stroke(a, b, ink, past) {
      if (b <= a) return;
      track.strokeStyle = ink;
      track.globalAlpha = arrivalInk * (1 - mapBlend) * (past ? 0.88 : 0.43);
      track.lineWidth = past ? 1.55 + reveal * 0.65 : 1.05;
      track.setLineDash(past ? [] : [2, 5]);
      track.lineDashOffset = -(a % 7);
      path(track, a, b);
    }
    if (mapBlend > 0) {
      // A faint proof of the whole shape sits under the bright, advancing
      // pencil. Both are the very same surveyed centreline as the read.
      track.globalAlpha = .29 * mapBlend;
      track.lineWidth = 1.1;
      track.strokeStyle = "#f9b6a4";
      path(track, camera.gate, camera.finish);
      track.globalAlpha = .29 * mapBlend;
      track.lineWidth = 4.6;
      track.strokeStyle = "#f67b70";
      path(track, camera.gate, traced);
      const tint = smooth(finishCue(990, 8500));
      track.globalAlpha = mapBlend * .92;
      track.lineWidth = 1.75 + reveal * .5;
      track.strokeStyle = `rgb(255,${Math.round(mix(161, 232, tint))},${Math.round(mix(137, 214, tint))})`;
      path(track, camera.gate, traced);
    }
    if (mapBlend < 1)
      score.fields.forEach((f, i) => {
        const a = Math.max(begin, i ? pixel(f.x) : begin);
        const b = Math.min(
          end,
          i + 1 < score.fields.length ? pixel(score.fields[i + 1].x) : end,
        );
        stroke(a, Math.min(distance, b), f.accent, true);
        stroke(Math.max(a, distance), b, f.ink, false);
      });
    track.setLineDash([]);
    // Both edges follow the same local normal at every block boundary.
    // The stripe changes sides with the signed curvature, including at chicanes.
    if (mapBlend < 1) {
      track.lineCap = "butt";
      for (const kerb of camera.kerbs) {
        if (kerb.end < begin || kerb.start > end) continue;
        const step = (kerb.end - kerb.start) / kerb.blocks;
        const ink = fieldAt(((kerb.start + kerb.end) / 2 - origin) / U);
        const offset = (small ? 9 : 13) * zoom * kerb.side;
        const edge = (d) => {
          const point = at(d);
          const angle = shot.bearing(d);
          return [point.x - Math.sin(angle) * offset, point.y + Math.cos(angle) * offset];
        };
        for (let i = 0; i < kerb.blocks; i++) {
          const d = kerb.start + i * step;
          track.beginPath();
          track.moveTo(...edge(d));
          track.lineTo(...edge(d + step * 0.48));
          track.lineTo(...edge(d + step * 0.96));
          track.lineWidth = (small ? 3.2 : 4) * zoom;
          track.strokeStyle = i % 2 ? ink.accent : ink.ink;
          track.globalAlpha = (i % 2 ? 0.85 : 0.47) * (1 - mapBlend);
          track.stroke();
        }
      }
      track.lineCap = "round";
    }
    // The flag line is visible before the camera pulls away.
    if (mapBlend < 1 && end >= camera.finish) {
      const p = at(camera.finish);
      track.save();
      track.translate(p.x, p.y);
      track.rotate(shot.bearing(camera.finish));
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 2; col++) {
          track.fillStyle = (row + col) % 2 ? "#f1e6d8" : "#26242b";
          track.globalAlpha = 0.82 * (1 - mapBlend);
          track.fillRect((col - 1) * 3, (row - 4) * 3, 3, 3);
        }
      }
      track.restore();
    }
    if (reveal > 0.52) {
      const detail = smooth(clamp((reveal - 0.52) / 0.4, 0, 1));
      track.strokeStyle = "#f5ede3";
      track.lineWidth = 1.5;
      for (const t of [0.19, 0.66]) {
        if (trace <= t) continue;
        const d = camera.gate + t * (camera.finish - camera.gate),
          p = at(d);
        track.globalAlpha = detail * smooth(clamp((trace - t) / .08, 0, 1));
        track.save();
        track.translate(p.x, p.y);
        track.rotate(shot.bearing(d));
        track.beginPath();
        track.moveTo(-5, -3);
        track.lineTo(1, 0);
        track.lineTo(-5, 3);
        track.stroke();
        track.restore();
      }
      const p = at(camera.finish);
      track.globalAlpha = detail * smooth(finishCue(release - 480, release + 500));
      track.save();
      track.translate(p.x, p.y);
      track.rotate(shot.bearing(camera.finish));
      track.beginPath();
      track.moveTo(0, -10);
      track.lineTo(0, 10);
      track.stroke();
      track.restore();
      track.globalAlpha = smooth(finishCue(release, finishDuration - 60));
      track.fillStyle = "#e3d9ce";
      track.font = "12px system-ui,sans-serif";
      track.fillText("Hamilton Straight", p.x + 8, p.y - 12);
    }
    track.globalAlpha = 1;
  }
  function paint(time) {
    raf = 0;
    if (mode !== "route") return;
    if (goingTo !== null) {
      const dt = clamp(time - lastFrame, 0, 40);
      travelPosition =
        launchTime === null
          ? mix(travelPosition, goingTo, 1 - Math.exp(-dt / travelEase))
          : goingTo * smooth(clamp((time - launchTime) / 940, 0, 1));
      const next = travelPosition;
      if (Math.abs(goingTo - next) < 1.2) {
        scrollTo(0, goingTo);
        goingTo = null;
        launchTime = null;
      } else scrollTo(0, next);
    }
    const dt = clamp(time-lastFrame, 8, 42);
    lastFrame = time;
    const scrollCam = clamp(window.scrollY * factor, 0, limit);
    const diff = scrollCam-cam;
    const settle = snapCamera || motion.matches || goingTo !== null || Math.abs(diff)<.28 || Math.abs(diff)>W*2.1;
    cam = settle ? scrollCam : mix(cam,scrollCam,1-Math.exp(-dt/42));
    snapCamera = false;
    const followingInput = !settle;
    if (openingVisit && cam > 1) leaveOpening();
    recordTravel(cam);
    const anchor = carAnchor();
    const animatingFinish = setShot(time, anchor);
    const activeChapterLabel=chapterLabel();
    const handoff = chapterHandoff();
    const inkAt = paintPaper(handoff);
    const field = pullback
      ? score.fields.at(-1)
      : inkAt(W * 0.15, H * 0.94);
    if (field !== controlField) {
      controlField = field;
      trackControls.style.color = field.ink;
      trackControls.style.setProperty("--track-paper", field.paper);
    }
    const mastPaper = pullback ? field : inkAt(W * 0.12,H * .04);
    mast.style.setProperty("--brand-ink",mastPaper.ink);

    const rightInk = pullback
      ? field.ink
      : inkAt(W * 0.93, H * 0.04).ink;
    if (rightInk !== mastInk) {
      mastInk = rightInk;
      mast.style.setProperty("--mast-ink", rightInk);
    }
    const memoryStillDissolving = paintFinishMemories(time);
    const sceneAlpha = 1 - smooth(finishCue(0, 1360));
    world.style.opacity = foreground.style.opacity = String(sceneAlpha);
    foreground.inert = world.inert = sceneAlpha < 0.05;
    pit.style.transform = "translate3d(" + -cam + "px,0,0)";
    pit.style.opacity = String(1-smooth(clamp((cam/W-.635)/.24,0,1)));
    window.SeasonCover.setVisible(cam < W && library.hidden);
    view.classList.toggle("on-cover", cam < W * 0.61);
    pit.inert = cam > W * 0.47;
    pit.style.visibility = cam > W + 8 ? "hidden" : "visible";
    const visibleLeft = cam - W * 1.1,
      visibleRight = cam + W * 2.1;
    world.style.transform = foreground.style.transform = shot.cssMatrix;
    paintEditorialDepth(handoff, inkAt);
    nodes.forEach((n) => {
      const nearby =
        (n.image ? n.photoPark!==null&&n.photoPark>cam-W*1.75&&n.photoPark<cam+W*2.1 :
          n.left+n.width>visibleLeft&&n.left<visibleRight) && sceneAlpha > 0.001;
      if (nearby !== n.visible) {
        n.element.style.visibility = nearby ? "" : "hidden";
        n.visible = nearby;
      }
      if (nearby) {
        const centre = shot.project(n.inkSample);
        const stock = inkAt(centre.x, centre.y);
        if (stock !== n.inkStock) {
          n.element.style.color = stock.ink;
          n.element.style.setProperty("--accent", stock.accent);
          n.inkStock = stock;
        }
        if (n.heading) {
          // At rest, a word sits at its printed position. Reversing the camera
          // retraces exactly the same entrance, including the order of its masks.
          const isAct=n.item.style==="act";
          const phase = motion.matches || isAct ? 1
            : clamp((cam + W * 0.99 - n.left) / (W * 0.74), 0, 1);
          if (phase !== n.lastTitlePhase) {
            const chapter = n.item.style === "act";
            const remaining = 1 - smooth(phase);
            n.heading.style.transform = remaining
              ? "translateX(" +
                ((chapter ? 0.42 : 0.24) * remaining).toFixed(3) +
                "em)"
              : "";
            n.reveals.forEach((word, i) => {
              const delay =
                ((chapter ? 0.38 : 0.3) * i) / Math.max(1, n.reveals.length - 1);
              const rest = 1 - smooth(clamp((phase - delay) / (1 - delay), 0, 1));
              const dx = chapter ? (i % 2 ? 0.65 : -0.46) * rest : -0.35 * rest;
              const dy =
                (n.item.lane === "lower" && !chapter ? -0.75 : 1.04) * rest;
              word.style.transform = rest
                ? "translate(" + dx.toFixed(3) + "em," + dy.toFixed(3) + "em)"
                : "";
            });
            if (!n.reveals.length) {
              n.heading.style.opacity = String(0.62 + 0.38 * smooth(phase));
              n.heading.style.clipPath = remaining
                ? "inset(0 " + (remaining * 34).toFixed(2) + "% 0 0)"
                : "";
            }
            if (chapter)
              n.element.style.setProperty("--rule", String(smooth(phase)));
            n.lastTitlePhase = phase;
          }
        }
      }
      if (!n.image) return;
      if (n.photoPark!==null&&Math.abs(n.photoPark-cam)<W*2.7&&sceneAlpha>0.001) {
        if (!n.image.hasAttribute("src")) {
          n.image.src = n.data.src;
          n.image.decode().catch(() => {});
        }
      } else if (
        n.image.hasAttribute("src") &&
        (n.photoPark===null||Math.abs(n.photoPark-cam)>W*4)
      ) {
        n.image.removeAttribute("src");
      }
    });
    paintTrack();
    drawVehicle(anchor);
    current = currentMark();
    const where = pullback >= release / finishDuration ? "Silverstone · British Grand Prix" : reelVisit ? "The final camera" :
      cam < W * 0.54 ? "Personal edition" : activeChapterLabel ? activeChapterLabel + " / " + current.name : current.name;
    if (where !== lastActive) {
      $("#location").textContent = where;
      $("#status").textContent = where;
      const p = byPage(current.page);
      $("#accessible-passage").setAttribute("aria-label", "Read this stop · " + (p.race || p.title));
      lastActive = where;
    }
    // A deep link or End key can visit the finish without completing the first drive.
    pendingLanding = false;
    const qualified = reelVisit || finished || frontier > 0.995;
    const captionInk = smooth(finishCue(release - 420, finishDuration - 100));
    caption.hidden = captionInk === 0;
    caption.style.opacity = String(captionInk);
    view.classList.toggle("lap-revealed", pullback * finishDuration > release - 380);
    ending.hidden = cam < limit - 2 || (qualified && pullback < 0.995);
    ending.style.color = score.fields.at(-1).ink;
    if (!ending.hidden) {
      ending.style.top = qualified ? "" : roadY(cam + W * 0.72) + "px";
      ending.style.backgroundColor = qualified ? "transparent" : score.fields.at(-1).paper;
    }
    const finishLabel = reelVisit ? "Back to the collection"
      : finished || frontier > 0.995 ? "Open your collection" : "Continue your first drive";
    if (ending.firstChild.textContent.trim() !== finishLabel)
      ending.firstChild.textContent = finishLabel + " ";
    lastPosition = cam / limit;
    writeSoon();
    if (goingTo !== null || animatingFinish || memoryStillDissolving || followingInput) requestPaint();
  }
  function requestPaint() {
    if (!raf && mode === "route") raf = requestAnimationFrame(paint);
  }
  function moveTo(camera, animated = true) {
    const y = clamp(camera, 0, limit) / factor;
    launchTime =
      animated &&
      !motion.matches &&
      scrollY === 0 &&
      camera > 0 &&
      camera <= origin
        ? performance.now()
        : null;
    if (animated && !motion.matches) {
      travelPosition = scrollY;
      travelEase = Math.abs(y - scrollY) * factor > W * 0.7 ? 220 : 108;
      goingTo = y;
      lastFrame = performance.now();
    } else {
      goingTo = null;
      snapCamera = true;
      lastPosition = clamp(camera / limit, 0, 1);
      window.scrollTo(0, y);
    }
    requestPaint();
  }
  function stop() {
    launchTime = null;
    goingTo = null;
  }
  function moveBy(direction) {
    const from =
      goingTo === null || launchTime !== null ? window.scrollY : goingTo;
    moveTo(from * factor + direction * W * (small ? 0.72 : 0.65));
  }
  function pause() {
    if (mode !== "route" || document.querySelector("dialog[open]")) return;
    stop();
    suspend();
    const p = byPage(currentMark().page);
    $("#rest-title").textContent = cam < W * 0.54 ? "The cover" : p.title;
    $("#rest-kicker").textContent =
      cam < W * 0.54
        ? "Roger Gong  /  Personal edition"
        : currentMark().name +
          "  /  " +
          (score.marks.indexOf(currentMark()) + 1) +
          " of " +
          score.marks.length;
    $("#rest-body").textContent =
      cam < W * 0.54
        ? "Follow the season from winter testing."
        : p.body[0] || p.kicker;
    for (const control of rest.querySelectorAll('[data-command="spread"], [data-command="back"], [data-command="forward"]'))
      control.hidden = openingVisit;
    rest.showModal();
  }
  function passage(direction) {
    const stops = direction === 1 ? score.marks : [...score.marks].reverse();
    const position = goingTo === null || launchTime !== null ? cam : goingTo * factor;
    const mark = stops.find(m => direction * (coordFor(m) - position) > U * 0.11);
    if (rest.open) rest.close();
    if (openingVisit) leaveOpening();
    moveTo(mark ? coordFor(mark) : direction === 1 ? limit : 0);
  }
  function icon(name) {
    const symbol = make("span", "icon icon--" + name);
    symbol.setAttribute("aria-hidden", "true");
    return symbol;
  }
  function photosFor(page) {
    return page.images.map(bodyFrameFor).map(photo => ({
      src: photo.src, alt: photo.alt || page.title,
      source: photo.source ?? "spreads.html#p" + page.n,
      credit: photo.source ? "Original photo source" : "Original page " + page.n,
    }));
  }
  function passageHash(p) {
    return p.round ? "#round-" + pad(p.round) : "#p" + p.n;
  }
  function showDetail(n) {
    const p = byPage(n);
    $("#detail-title").textContent = p.title;
    $("#detail-label").textContent = [p.kicker || p.race || p.chapter, p.date].filter(Boolean).join(" · ");
    const body = $("#detail-body");
    body.replaceChildren();
    const photos = photosFor(p);
    if (photos.length) {
      const figure = make("figure", "passage-photo");
      const button = make("button", "passage-enlarge");
      button.type = "button";
      button.setAttribute("aria-label", "Enlarge photo · " + photos[0].alt);
      const photo = make("img");
      photo.alt = photos[0].alt;
      photo.src = photos[0].src;
      button.append(photo, icon("enlarge"));
      button.addEventListener("click", () => window.SeasonPhotos?.open(photos, 0, button));
      figure.append(button);
      body.append(figure);
    }
    for (const quote of p.quotes || [])
      body.append(make("blockquote", "", quote));
    if (p.attribution && p.quotes?.length)
      body.append(make("small", "", p.attribution));
    for (const text of p.body) body.append(make("p", "", text));
    if (p.podium)
      body.append(make("p", "", "Podium  ·  " + p.podium.join("  /  ")));
    const actions = make("div", "passage-links");
    if (p.round) {
      const album = make("a", "", "View Event Album ");
      album.href = "#collection/album/album-r" + pad(p.round);
      album.append(icon("next"));
      actions.append(album);
    }
    if (mode === "collection" && score.marks.some(mark => mark.page === n)) {
      const follow = make("button", "", "Follow the line from here ");
      follow.type = "button";
      follow.append(icon("next"));
      follow.addEventListener("click", () => startAt(n));
      actions.append(follow);
    }
    const a = make("a", "", "Read original page " + n + " ");
    a.href = "spreads.html#p" + n;
    a.append(icon("open"));
    actions.append(a);
    if (p.kind === "note") {
      const study = make("a", "", "Open engineering study ");
      study.href =
        "#collection/engineering/" +
        ({ 5: "power", 6: "aero", 7: "rear", 32: "macarena" }[n] || "power");
      study.append(icon("next"));
      actions.append(study);
    }
    body.append(actions);
    if (p.urls?.length) {
      const refs = make("details"),
        summary = make("summary", "", "Sources");
      refs.append(summary);
      for (const [label, url] of p.urls) {
        const a = make("a", "", label);
        a.href = url;
        refs.append(a, document.createElement("br"));
      }
      body.append(refs);
    }
    if (rest.open) rest.close();
    detail.showModal();
    detail.scrollTop = history.state?.passageY || 0;
  }
  function openPassage(n) {
    if (detail.open) return;
    suspend();
    navigate(passageHash(byPage(n)), { passageReturn: "line", linePosition: lastPosition });
  }
  function closePassage() {
    if (!detail.open) return;
    detail.close();
    if (history.state?.fromCollection || history.state?.passageReturn === "line") {
      history.back();
    } else {
      history.replaceState(null, "", "#collection");
      readLocation();
    }
  }
  function hashSet(hash) {
    if (location.hash !== hash) history.pushState(null, "", hash);
    activeHash = location.hash;
  }
  function navigate(hash, state, keepFocus = false) {
    if (location.hash !== hash) history.pushState(state ?? null, "", hash);
    readLocation(keepFocus);
  }
  function startAt(page) {
    navigate("#read", { startAt: page });
  }
  function showRoute(position) {
    lastPosition = clamp(position, 0, 1);
    mode = "route";
    library.hidden = true;
    $("#runway").hidden = false;
    updateReadingControls();
    arrange();
    moveTo(position * limit, false);
    view.focus({ preventScroll: true });
  }
  function collectionRoute(hash) {
    const [base, name, target, extra] = hash.split("/");
    const tab = name ? base + "/" + name : base;
    if (!collectionTabs.has(tab) || extra !== undefined ||
        (target !== undefined && !/^[a-z0-9-]+$/.test(target))) return null;
    return { tab, name, target };
  }
  const acts = [8, 17, 24, 33].map((n, i) => {
    const page = byPage(n);
    const races = pages.filter(p => p.kind === "race" && p.chapter === page.chapter);
    return { page, races, numeral: ["I", "II", "III", "IV"][i] };
  });
  const pad = n => String(n).padStart(2, "0");

  function leaveOpening() {
    openingVisit = false;
    hashSet("#read");
    updateReadingControls();
  }
  function updateReadingControls() {
    const shortcut = $("#shortcut-label");
    const title = openingVisit ? "Open Collection" : "Exit to Collection";
    if (shortcut.textContent !== title) shortcut.textContent = title;
    trackControls.hidden = openingVisit;
    const resume = openingVisit && !["#start", "#garage"].includes(activeHash) && saved.position > 0;
    $("#depart").firstChild.textContent = resume ? "Continue Reading " : "Follow the season ";
  }
  let folioTurn = null, folioTarget = null, folioSerial = 0;
  let folioOrigin = "";
  function readLocation(keepFocus = false) {
    const expected = location.hash;
    const hash = collectionAlias(expected);
    const fromCollection = mode === "collection";
    const toCollection = !!collectionRoute(hash);
    const toLap = hash === "#read" || hash === "#finish";
    const intoFolio = !fromCollection && !openingVisit && !detail.open &&
      (hash === "#collection" || hash === "#collection/story");
    const backToLap = fromCollection && toLap;
    const parkAtFlag = backToLap && hash === "#finish" && folioOrigin === hash &&
      pullback > .995;
    if (intoFolio) folioOrigin = activeHash;

    const serial = ++folioSerial;
    folioTurn?.skipTransition();
    folioTurn = null;
    folioTarget = null;
    const html = document.documentElement;
    delete html.dataset.folioTurn;
    delete html.dataset.folioMark;
    const update = () => {
      if (serial !== folioSerial || location.hash !== expected) return;
      applyLocation(keepFocus);
      if (parkAtFlag) pullback = 1;
      if (backToLap && raf) {
        // Paint the restored place before the incoming viewport is captured.
        cancelAnimationFrame(raf);
        paint(performance.now());
      }
    };
    if (motion.matches || !document.startViewTransition || !(intoFolio || backToLap) ||
        (window.visualViewport?.scale || 1) > 1.01) {
      update();
      return;
    }
    html.dataset.folioTurn = intoFolio ? "in" : "out";
    // A scrolled Collection should unfold from where the reader actually left it.
    // Its offscreen mast must not fly back into view as a shared element.
    if (!fromCollection || library.querySelector(".site-brand").getBoundingClientRect().top >= 0)
      html.dataset.folioMark = "";
    folioTarget = expected;
    const transition = document.startViewTransition(update);
    folioTurn = transition;
    transition.ready.catch(() => {}); // A resize or interrupted navigation can skip the effect.
    transition.finished.finally(() => {
      if (folioTurn !== transition) return;
      folioTurn = null;
      folioTarget = null;
      delete html.dataset.folioTurn;
      delete html.dataset.folioMark;
    }).catch(() => {});
  }
  function exitToCollection(hash = "#collection") {
    stop();
    suspend();
    navigate(hash);
  }
  function openCollection(hash = "#collection", keepFocus = false) {
    const { tab, name, target } = collectionRoute(hash);
    stop();
    mode = "collection";
    openingVisit = false;
    window.SeasonCover.setVisible(false);
    $("#runway").hidden = true;
    library.hidden = false;
    $("#lib-resume-label").textContent = saved.position > 0 ? "Continue Reading" : "Start from Barcelona";
    $("#lib-restart").hidden = !(saved.position > 0);
    collectionTabs.forEach((a, path) => {
      if (path === tab) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    shelf.hidden = Boolean(name && name !== "story");
    panels.hidden = !shelf.hidden;
    let panel = shelf;
    let anchor = null;
    if (shelf.hidden) {
      ({ panel, anchor } = showPanel(name, target));
    } else {
      shelf.replaceChildren();
      if (name === "story") storyIndex(shelf);
      else raceIndex(shelf);
    }
    const entry = history.state || {};
    const back = entry.backToPassage;
    passageReturn.hidden = !back || !shelf.hidden;
    if (!passageReturn.hidden) {
      passageReturn.href = back.hash;
      passageReturn.lastElementChild.textContent = back.label;
    }
    if (!keepFocus) {
      const focus = [...library.querySelectorAll(".lib-mast a,.lib-actions a,#shelves a"),
        ...panel.querySelectorAll("a")].find(a => a.getAttribute("href") === entry.focusLink);
      if (focus?.closest("details")) focus.closest("details").open = true;
      const heading = anchor?.querySelector("h2,h3,h4") || anchor || $("#lib-title");
      if (!focus && !heading.hasAttribute("tabindex")) heading.tabIndex = -1;
      (focus || heading).focus({ preventScroll: true });
    }
    const anchorY = anchor ? scrollY + anchor.getBoundingClientRect().top - $("#shelves").offsetHeight - 12 : 0;
    window.scrollTo(0, entry.shelfY ?? anchorY);
  }

  function plainClick(e) {
    return !e.defaultPrevented && e.button === 0 && !e.ctrlKey && !e.metaKey &&
      !e.shiftKey && !e.altKey;
  }

  function visitPanelItem(name, target) {
    const href = "#collection/" + name + "/" + target;
    if (href === location.hash) return;
    const back = history.state?.backToPassage;
    const shelfY = scrollY;
    history.replaceState({ ...history.state, shelfY }, "");
    const backToPassage = back?.steps ? { ...back, steps: back.steps + 1 } : back;
    navigate(href, { shelfY, backToPassage }, true);
  }

  library.addEventListener("click", e => {
    const a = e.target.closest("a");
    if (!a || !plainClick(e)) return;
    const href = a.getAttribute("href");
    if (!href) return;
    history.replaceState({ ...history.state, shelfY: scrollY, focusLink: href }, "");
    if (!href.startsWith("#") || href === location.hash) return;
    e.preventDefault();
    if (a === passageReturn) {
      const steps = history.state?.backToPassage?.steps;
      if (steps && history.length > steps) history.go(-steps);
      else navigate(href);
      return;
    }
    const fromCollection = location.hash;
    const destination = a.dataset.startAt ? { startAt: Number(a.dataset.startAt) } :
      a.closest("#shelves") ? { focusLink: href } :
      /^#(?:p\d+|round-\d+)$/.test(href) ? { fromCollection, shelfY: scrollY, focusLink: href } : null;
    navigate(href, destination);
  });
  detail.addEventListener("click", e => {
    const link = e.target.closest('a[href^="#collection/"]');
    if (!link || !plainClick(e)) return;
    e.preventDefault();
    const href = link.getAttribute("href");
    const label = href.startsWith("#collection/album/") ? "Back to race" : "Back to story";
    history.replaceState({ ...history.state, passageY: detail.scrollTop }, "");
    navigate(href, { backToPassage: { hash: location.hash, steps: 1, label } });
  });

  function indexLink(title, href, label) {
    const link = make("a", "index-row");
    link.href = href;
    link.append(make("span", "folio", label), make("span", "index-name", title));
    const arrow = icon(href.startsWith("#") ? "next" : "open");
    arrow.classList.add("index-arrow");
    link.append(arrow);
    return link;
  }
  function leadPlate(n, label, href) {
    const page = byPage(n), link = make("a", "lead-plate");
    link.href = href;
    const photo = make("img");
    photo.alt = page.images[0].alt || "";
    photo.src = page.images[0].src;
    const caption = make("div", "plate-caption");
    caption.append(make("span", "folio", label), make("h2", "", page.title));
    link.append(photo, caption);
    return link;
  }
  function storyIndex(shelf) {
    shelf.className = "editorial-pair";
    shelf.append(finished ? leadPlate(49, "Epilogue  /  Abu Dhabi", "#p49") :
      leadPlate(3, "Prologue  /  Winter testing", "#p3"));
    const list = make("div", "story-acts");
    list.append(indexLink(byPage(3).title, "#p3", "Prologue"));
    for (const { page, numeral } of acts)
      list.append(indexLink(page.title, "#p" + page.n, "Act " + numeral));
    list.append(indexLink("Original book", "spreads.html#p1", pages.length + " pages"), originalPageIndex());
    shelf.append(list);
  }
  function raceIndex(shelf) {
    shelf.className = "race-index";
    const bookmark = saved.position > 0 && limit ? saved.page || currentMark(saved.position * limit).page : null;
    for (const { page, races, numeral } of acts) {
      const section = make("section", "race-act"), head = make("header");
      head.append(make("span", "folio", "Act " + numeral), make("h2", "", page.title));
      const list = make("div", "race-rows");
      for (const race of races) {
        const row = indexLink(race.race, passageHash(race), pad(race.round));
        if (race.n === bookmark) {
          row.dataset.bookmark = "";
          row.setAttribute("aria-label", race.race + " · Reading bookmark");
          row.querySelector(".index-name").append(make("small", "bookmark-label", "Bookmark"));
        }
        list.append(row);
      }
      section.append(head, list);
      shelf.append(section);
    }
  }
  function originalPageIndex() {
    const details = make("details", "page-index");
    details.append(make("summary", "", "Original page index"));
    const list = make("ol");
    for (const p of pages) {
      const item = make("li");
      item.append(indexLink(p.title, "spreads.html#p" + p.n, pad(p.n)));
      list.append(item);
    }
    details.append(list);
    return details;
  }

  const legacy = {
    "silver-double": 36,
    "vegas-reaction": 38,
    "after-the-flag": 39,
    "red-on-red": 40,
    "qatar-radio": 42,
    "the-comeback": 43,
    finish: 45,
    "final-radio": 46,
    "finish-line": 47,
    margins: 48,
    "next-lights": 49,
    winter: 3,
    "bahrain-tests": 4,
    promise: 8,
    "melbourne-radio": 10,
    april: 13,
    cracks: 17,
    "scarlet-moments": 21,
    comeback: 24,
    "last-word": 33,
    finale: 44,
  };
  function collectionAlias(hash) {
    const aliases = {
      "#collection/races": "#collection", "#collection/reference": "#collection",
      "#album": "#collection/album", "#engineering": "#collection/engineering",
      "#archive": "#collection/results", "#results": "#collection/results",
      "#credits": "#collection/results/credits", "#radio": "#collection/radio",
      "#contributor": "#collection/contributor",
    };
    if (Object.hasOwn(aliases, hash)) return aliases[hash];
    if (/^#album-(?:r\d{2}|t0[1-3])$/.test(hash)) return "#collection/album/" + hash.slice(1);
    if (/^#(?:car|power|aero|rear|macarena|interactive-studies|note-(?:power|aero|rear|macarena))$/.test(hash))
      return "#collection/engineering/" + hash.slice(1);
    return hash;
  }
  function applyLocation(keepFocus = false) {
    if (rest.open) rest.close();
    if (detail.open) detail.close();
    activeHash = collectionAlias(location.hash);
    reelVisit = activeHash === "#finish";
    if (activeHash !== location.hash) history.replaceState(history.state, "", activeHash);
    const h = activeHash.slice(1);
    stop();
    const replay = h === "start" || h === "garage";
    if (replay || !h || h === "cover" || h === "top") {
      openingVisit = true;
      showRoute(0);
      window.SeasonCover.setVisible(true);
      if (replay) window.SeasonCover.start(true);
      return;
    }
    const route = collectionRoute(activeHash);
    if (route) {
      if (route.name === "album" && location.search) {
        const url = new URL(location.href);
        const from = url.searchParams.get("from");
        if (/^round-(?:0[1-9]|1[0-9]|2[0-3])$/.test(from)) {
          url.searchParams.delete("from");
          history.replaceState({
            ...history.state, backToPassage: { hash: "#" + from, steps: 0, label: "Back to race" },
          }, "", url);
        }
      }
      openCollection(activeHash, keepFocus);
      return;
    }
    const state = history.state || {};
    if (reelVisit) {
      openingVisit=false;
      pullback=0;
      arrivalTime=null;
      resetFinishMemories();
      showRoute(1);
      return;
    }
    if (h === "read") {
      openingVisit = false;
      const restored = state.lineHash === activeHash && Number.isFinite(state.linePosition);
      showRoute(restored ? state.linePosition : Number(saved.position) || 0);
      if (!restored && (state.startAt || !(saved.position > 0))) {
        const mark = score.marks.find(m => m.page === state.startAt) || score.marks[0];
        pendingLanding = Boolean(state.startAt);
        moveTo(coordFor(mark), false);
      }
      return;
    }
    const round = /^round-(\d+)$/.exec(h),
      number = /^p(\d{1,2})$/.exec(h);
    const n = number
      ? +number[1]
      : round
        ? pages.find((p) => p.round === +round[1])?.n
        : legacy[h];
    if (!byPage(n)) {
      history.replaceState(null, "", "#collection");
      activeHash = location.hash;
      openCollection();
      return;
    }
    if (state.passageReturn === "line") {
      openingVisit = false;
      showRoute(state.linePosition);
    } else {
      const from = collectionAlias(state.fromCollection || "");
      openCollection(collectionRoute(from) ? from : "#collection");
    }
    showDetail(n);
  }
  $("#shortcut").addEventListener("click", e => {
    if (!plainClick(e)) return;
    e.preventDefault();
    exitToCollection();
  });
  brand.addEventListener("click", e => {
    if (!plainClick(e)) return;
    e.preventDefault();
    suspend();
    navigate("#cover");
  });
  $("#skip-opening").addEventListener("click", () => window.SeasonCover.skip());
  $("#detail-close").addEventListener("click", closePassage);
  detail.addEventListener("cancel", e => {
    e.preventDefault();
    closePassage();
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.car) {
      selectCar(b.dataset.car);
      return;
    }
    const action = b.dataset.command;
    if (b.id === "pause") pause();
    if (b.id === "accessible-passage") openPassage(currentMark().page);
    if (b.id === "depart") {
      const resume = !["#start", "#garage"].includes(activeHash) && saved.position > 0;
      leaveOpening();
      moveTo(resume ? saved.position * limit : coordFor(score.marks[0]), !resume);
    }
    if (b.id === "ending" && cam >= limit - 14) {
      if(reelVisit) exitToCollection("#collection/story");
      else if (finished || frontier > 0.995) {
        finished = true;
        exitToCollection("#collection/story");
      } else moveTo(Math.max(0, frontier * limit - W * 0.1), false);
    }
    if (action === "continue") rest.close();
    if (action === "spread" && !openingVisit) openPassage(currentMark().page);
    if (action === "forward" || action === "back")
      passage(action === "forward" ? 1 : -1);
    if (action === "garage") {
      rest.close();
      suspend();
      navigate("#cover");
    }
    if (action === "collection") {
      rest.close();
      exitToCollection();
    }
  });
  addEventListener("keydown", (e) => {
    if (
      mode !== "route" ||
      document.querySelector("dialog[open]") ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    )
      return;
    if (e.key === "Escape") {
      e.preventDefault();
      pause();
      return;
    }
    if (e.target.closest("button,a,summary") && [" ", "Enter"].includes(e.key))
      return;
    const dirs = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
      PageDown: 1,
      PageUp: -1,
      " ": e.shiftKey ? -1 : 1,
    };
    if (e.key in dirs) {
      e.preventDefault();
      moveBy(dirs[e.key]);
    }
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      moveTo(e.key === "Home" ? 0 : limit, false);
    }
    if (e.key === "Enter" && !ending.hidden) {
      ending.click();
    }
  });
  view.addEventListener(
    "wheel",
    (e) => {
      if (
        !e.cancelable ||
        e.ctrlKey ||
        e.metaKey ||
      document.querySelector("dialog[open]") ||
        window.visualViewport?.scale > 1.01
      )
        return;
      const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!horizontal && !e.deltaY) return;
      stop();
      // Keep the browser's compositor-driven vertical input (including
      // trackpad inertia). Only map genuinely horizontal gestures to distance.
      if (horizontal) {
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? W : 1;
        e.preventDefault();
        window.scrollBy(0,unit*e.deltaX/factor);
        requestPaint();
      }
    },
    { passive: false },
  );
  let touch = null;
  view.addEventListener(
    "touchstart",
    (e) => {
      stop();
      touch =
        e.touches.length === 1
          ? {
              x: e.touches[0].clientX,
              y: e.touches[0].clientY,
              pos: scrollY,
              axis: "",
              last: performance.now(),
              previous: 0,
              speed: 0,
            }
          : null;
    },
    { passive: true },
  );
  view.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length !== 1) {
        touch = null;
        return;
      }
      if (!touch || window.visualViewport?.scale > 1.01) return;
      const dx = touch.x - e.touches[0].clientX,
        dy = touch.y - e.touches[0].clientY;
      if (!touch.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 7)
        touch.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
      if (touch.axis) lastGesture = performance.now();
      if (touch.axis === "x") {
        const now = performance.now();
        touch.speed = mix(
          touch.speed,
          (dx - touch.previous) / Math.max(8, now - touch.last),
          0.55,
        );
        touch.previous = dx;
        touch.last = now;
        if (e.cancelable) e.preventDefault();
        scrollTo(0, touch.pos + dx / factor);
        requestPaint();
      }
    },
    { passive: false },
  );
  view.addEventListener(
    "touchend",
    () => {
      if (
        touch?.axis === "x" &&
        !motion.matches &&
        performance.now() - touch.last < 80
      ) {
        moveTo(
          scrollY * factor + clamp(touch.speed * 115, -W * 0.47, W * 0.47),
        );
      }
      touch = null;
    },
    { passive: true },
  );
  function recordTravel(position) {
    if (!openingVisit && !reelVisit && !pendingLanding && limit && position <= frontier * limit + W * 1.85)
      frontier = Math.max(frontier, clamp(position / limit, 0, 1));
  }
  addEventListener(
    "scroll",
    () => {
      if (mode !== "route") return;
      // Native scroll events can interleave with image decode and animation frames.
      recordTravel(scrollY * factor);
      requestPaint();
    },
    { passive: true },
  );
  let lastWidth = 0,
    lastHeight = 0;
  const resizeObserver = new ResizeObserver(() => {
    if (
      mode !== "route" ||
      (view.clientWidth === lastWidth && view.clientHeight === lastHeight)
    )
      return;
    lastWidth = view.clientWidth;
    lastHeight = view.clientHeight;
    const pos = lastPosition;
    arrange();
    moveTo(pos * limit, false);
  });
  resizeObserver.observe(view);
  document.fonts.ready.then(() => {
    if (mode !== "route") return;
    arrange();
    requestPaint();
  });
  const syncLocation = () => {
    if (activeHash !== location.hash && folioTarget !== location.hash) readLocation();
  };
  addEventListener("popstate", syncLocation);
  addEventListener("hashchange", syncLocation);
  function suspend() {
    if (mode === "route" && limit)
      lastPosition = clamp((scrollY * factor) / limit, 0, 1);
    save();
  }
  addEventListener("pagehide", suspend);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
  });
  motion.addEventListener("change", () => {
    folioTurn?.skipTransition();
    stop();
    selectCar(selected);
    if(mode==="route") arrange();
  });
  addEventListener("season-cover-pose", () => {
    if (mode === "route" && W && cam < 1) drawVehicle(carAnchor());
  });
  if (!["#start", "#garage"].includes(location.hash)) window.SeasonCover.start(false);
  addEventListener("pageshow", e => {
    if (e.persisted && ["#start", "#garage"].includes(location.hash)) readLocation();
  });
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  selectCar(selected);
  arrange();
  readLocation();
})();
