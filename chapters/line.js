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
  const collectionTabs = new Map(
    [...$("#shelves").querySelectorAll("a")].map((a) => [a.hash, a]),
  );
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
  let openingVisit = true;
  let activeHash = location.hash;
  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  view.addEventListener("click", (e) => {
    if (
      e.target.closest("button,a,#track-controls,#finish-plates") ||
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
    if (
      mode === "route" &&
      !openingVisit &&
      activeHash !== "#finish" &&
      limit &&
      location.hash === activeHash &&
      history.state?.passageReturn !== "line"
    ) {
      if (history.state?.linePosition !== lastPosition) {
        try {
          history.replaceState(
            {
              ...history.state,
              linePosition: lastPosition,
              lineHash: activeHash,
            },
            "",
          );
        } catch {}
      }
      saved = {
        ...saved,
        position: lastPosition,
        page: currentMark(lastPosition * limit).page,
        at: location.hash,
      };
    }
    Object.assign(saved, { car: selected, frontier, finished });
    try {
      localStorage.setItem(key, JSON.stringify(saved));
    } catch {}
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
    return score.marks.reduce(
      (a, b) =>
        Math.abs(coordFor(b) - position) < Math.abs(coordFor(a) - position)
          ? b
          : a,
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
      data = page.images[item.index];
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
  const impressions = score.impressions.map(({ x, src, composition }) => {
    const el = make("img", "impression " + composition);
    el.alt = "";
    el.decoding = "async";
    world.insertBefore(el, world.querySelector(".item"));
    return { el, x, src };
  });
  // Work in the original lap coordinates. Register each print to its bend using
  // the actual eye and vehicle position, including the camera's corner lead.
  const stops = [];
  const ratios = {
    3: [2.31993],
    4: [1.31148, 1.31148],
    5: [1.5, 1.5003],
    6: [2.46992, 4.27855, 2.47051],
    7: [2.84926, 2.47343, 2.31674, 2.74194, 2.52392],
    8: [0.80975],
    9: [2.61053, 1.77143],
    10: [0.83491],
    11: [0.78105, 2.28151],
    12: [2.61053, 1.77143],
    13: [2.22422],
    14: [2.61053, 1.77143],
    15: [1.59178, 1.8384],
    16: [0.78092, 2.04283],
    17: [2.40077],
    18: [0.78107, 1.73305],
    19: [2.61053, 1.77143],
    20: [0.78092, 2.08403],
    21: [1.5746, 0.87159],
    22: [2.61053, 1.77143],
    23: [1.59178, 1.8384],
    24: [0.80938],
    25: [2.61053, 1.77143],
    26: [0.78092, 2.5332],
    27: [2.61053, 1.77143],
    28: [0.78092, 1.73305],
    29: [2.61053, 1.77143],
    30: [2.61053, 1.77143],
    31: [0.78118, 2.33302],
    32: [2.14226, 2.31674, 2.27273, 2.52392],
    33: [2.40077],
    34: [2.61053, 1.77269],
    35: [2.61053, 1.77269],
    36: [1.47707],
    37: [2.61053, 1.77143],
    38: [2.34405],
    39: [1.07023, 1.07023],
    40: [0.97038, 0.97038, 0.97037],
    41: [0.78092, 2.2525],
    42: [2.1584],
    43: [1.5746, 0.87159],
    44: [2.61053, 1.77269],
    45: [2.25455],
    46: [0.83503],
    47: [1.80102],
    48: [0.84853, 0.84827, 0.84823],
    49: [1.90184],
  };
  const unitEase = (t) => smooth(clamp(t, 0, 1));
  function placePrints(top, bottom) {
    stops.length = 0;
    for (const mark of score.marks) {
      const n = mark.page;
      const main = { page: n, at: coordFor(mark), items: [] };
      stops.push(main);
      // Keep the second Bahrain test and the Mexico radio exchange on the same
      // lap, at their own positions on the existing score.
      let extra;
      if (n === 34 || n === 4 || (n === 40 && small)) {
        extra = {
          page: n,
          at: main.at + U * { 4: 0.71, 34: 1.4, 40: 1.04 }[n],
          items: [],
        };
        stops.push(extra);
      }
      for (const node of nodes.filter((a) => a.item.page === n)) {
        const { item } = node;
        let group =
          extra && item.x - mark.x > { 4: 0.45, 34: 0.8, 40: 1.0 }[n]
            ? extra
            : main;
        node.stop = group;
        node.element.dataset.page = n;
        group.items.push(node);
        node.lane = item.lane;
        if (n === 34 && item.style === "stat") node.lane = "upper";
        if (n === 40 && small && item.index === 2) {
          group.items.pop();
          extra.items.push(node);
          node.stop = extra;
        }
      }
    }
    const edge = W * (small ? 0.058 : 0.073);
    const gap = clamp(W * 0.023, 10, 36);
    const span = W - 2 * edge;
    const carSize = Math.min(W * (small ? 0.19 : 0.102), H * (H < 510 ? 0.135 : 0.19));
    for (const [k, g] of stops.entries()) {
      const anchor = carAnchor(g.at),
        f = camera.frame(g.at + anchor, anchor, 0);
      const angle = f.bearing(g.at + anchor);
      const clear =
        carSize *
          (0.28 * Math.abs(Math.cos(angle)) +
            0.51 * Math.abs(Math.sin(angle))) +
        Math.max(8, H * 0.016);
      const road = f.ay;
      g.from = stops[k - 1]?.at ?? 0;
      g.to = stops[k + 1]?.at ?? limit;
      g.x = f.project({ x: 0, y: 0 }).x;
      g.y = f.project({ x: 0, y: 0 }).y;
      const date = g.items.find((n) => n.item.kind === "date");
      let head = top;
      if (date) {
        date.element.style.left = edge + "px";
        date.element.style.top = top + "px";
        date.width = date.element.offsetWidth;
        date.left = g.at + edge;
        date.element.style.translate = -g.x + "px " + -g.y + "px";
        if (date.width) head += date.element.offsetHeight + 8;
      }
      for (const lane of ["upper", "lower"]) {
        const row = g.items.filter((n) => n.lane === lane);
        if (!row.length) continue;
        const upper = lane === "upper";
        const a = upper ? head : road + clear,
          b = upper ? road - clear : bottom;
        const room = Math.max(45, b - a);
        const pictures = row.filter((n) => n.image),
          copy = row.filter((n) => !n.image);
        const space = span - gap * (row.length - 1);
        const natural = (n) => ratios[n.item.page][n.item.index];
        const sideBySide = pictures.length && copy.length;
        const fraction = sideBySide
          ? small
            ? g.page === 21 || g.page === 43
              ? 0.31
              : 0.43
            : 0.51
          : 1;
        const aspectSum = pictures.reduce((s, n) => s + natural(n), 0);
        // Stack two wide frames in a tall phone lane when they would be too small side by side.
        if (
          small &&
          pictures.length === 2 &&
          pictures.every((n) => natural(n) > 1.4) &&
          room > 185
        ) {
          const fullWidth = Math.min(
            span,
            (room - 12) / pictures.reduce((sum, n) => sum + 1 / natural(n), 0),
          );
          let pos = upper
            ? b -
              (12 +
                pictures.reduce((sum, n) => sum + fullWidth / natural(n), 0))
            : a;
          for (const node of pictures) {
            const h = fullWidth / natural(node),
              x = (W - fullWidth) / 2,
              e = node.element;
            node.left = g.at + x;
            node.width = fullWidth;
            Object.assign(e.style, {
              left: x + "px",
              top: pos + "px",
              height: h + "px",
              width: fullWidth + "px",
              translate: -g.x + "px " + -g.y + "px",
            });
            node.inkSample = {
              x: x - g.x + fullWidth / 2,
              y: pos - g.y + h / 2,
            };
            node.box = { x, y: pos, w: fullWidth, h };
            pos += h + 12;
          }
          continue;
        }
        const ideal = Math.min(
          room - (pictures.some((n) => n.item.caption) ? 21 : 0),
          (space * fraction) / aspectSum,
        );
        for (const node of row) {
          const { element: e, item } = node;
          e.style.scale = "";
          e.style.bottom = "";
          e.style.translate = "";
          if (node.image) {
            const aspect = natural(node);
            const h = Math.max(
              10,
              Math.min(
                ideal,
                H * item.height * (node.crosses ? 1.48 : 1.21),
                row.length === 1
                  ? Math.max(
                      item.size * U * 1.25,
                      span * (small ? 0.95 : 0.55),
                    ) / aspect
                  : Infinity,
              ),
            );
            node.width = h * aspect;
            e.style.height = h + "px";
          } else {
            let cap = space;
            if (sideBySide) cap = space - Math.max(0, ideal) * aspectSum;
            if (copy.length > 1) cap *= item.style === "voice" ? 0.4 : 0.6;
            node.width = Math.min(
              cap,
              small ? span : Math.max(item.size * U, span * 0.56),
            );
          }
          e.style.width = node.width + "px";
        }
        const widths = row.map((n) => n.width);
        const extent =
          widths.reduce((s, w) => s + w, 0) + gap * (row.length - 1);
        let cursor = clamp(row[0].left - g.at, edge, W - edge - extent);
        if (extent > W * 0.74 || small) cursor = (W - extent) / 2;
        for (const [j, node] of row.entries()) {
          const { element: e, item } = node;
          const w = widths[j];
          if (!node.image) {
            const title = node.heading;
            if (title) {
              title.style.fontSize = "";
              if (sideBySide && small)
                title.style.fontSize =
                  (item.style === "study" ? 25 : 20) + "px";
              let font = parseFloat(getComputedStyle(title).fontSize);
              while (
                (e.scrollWidth > w + 1 || e.offsetHeight > room + 1) &&
                font > 18
              ) {
                font -= 1.5;
                title.style.fontSize = font + "px";
              }
            }
          }
          const scale = node.image
            ? 1
            : Math.min(
                1,
                w / Math.max(1, e.scrollWidth),
                room / Math.max(1, e.offsetHeight),
              );
          const h = e.offsetHeight * scale + (item.caption ? 20 : 0);
          const start = clamp(
            node.left - g.at,
            cursor,
            W - edge - (extent - (cursor - (W - extent) / 2)),
          );
          let x =
            row.length === 1
              ? cursor
              : clamp(
                  start,
                  cursor,
                  W -
                    edge -
                    widths.slice(j).reduce((s, v) => s + v, 0) -
                    gap * (row.length - j - 1),
                );
          let y = upper ? b - h : a;
          if (
            small &&
            node.image &&
            !sideBySide &&
            pictures.length === 1 &&
            room - h > 74
          ) {
            y += (upper ? -1 : 1) * Math.min((room - h) * 0.28, 45);
          }
          if (small && sideBySide && room > 206 && g.page === 17) {
            if (node.image) {
              const imageW = Math.min(span, (room - 79) * natural(node));
              const imageH = imageW / natural(node);
              e.style.width = imageW + "px";
              e.style.height = imageH + "px";
              node.width = imageW;
              node.stackedHeight = imageH;
            } else {
              e.style.width = span + "px";
              node.width = span;
              y = a + row[0].stackedHeight + 10;
            }
          }
          if (small && sideBySide && room > 206 && g.page === 17) x = edge;
          if (small && sideBySide && room > 206 && g.page === 17 && !node.image)
            e.style.fontSize = "16px";
          node.left = g.at + x;
          e.style.left = x + "px";
          e.style.top = y + "px";
          e.style.transformOrigin = "left top";
          e.style.scale = scale === 1 ? "" : String(scale);
          e.style.translate = -g.x + "px " + -g.y + "px";
          const ph = e.offsetHeight * scale;
          node.inkSample = {
            x: x - g.x + (node.width * scale) / 2,
            y: y - g.y + ph * 0.5,
          };
          node.box = { x, y, w: node.width * scale, h: ph };
          cursor = x + w + gap;
        }
      }
    }
  }
  function followPrints() {
    const eye = shot.project({ x: 0, y: 0 });
    for (const g of stops) {
      const offset = cam - g.at;
      const dist =
        Math.abs(offset) / (offset < 0 ? g.at - g.from : g.to - g.at);
      const isChapter = [8, 17, 24, 33, 45].includes(g.page);
      const close = 1 - unitEase((dist - 0.12) / 0.29);
      // Retain a small reading window without pinning the car or stopping the road.
      g.dx = (g.x - eye.x) * close * 0.78;
      g.dy = (g.y - eye.y) * close * 0.78;
      g.alpha = 1 - unitEase((dist - 0.3) / 0.39);
      if (g.page === 49 && offset > 0)
        g.alpha = 1 - unitEase((dist - 0.27) / 0.57);
      if (g.alpha === 0 && g.off) continue;
      g.off = !g.alpha;
      for (const n of g.items) {
        const e = n.element;
        e.style.opacity = g.alpha;
        e.style.pointerEvents = g.alpha < 0.52 ? "none" : "";
        if (g.alpha > 0) {
          e.style.translate = g.dx - g.x + "px " + (g.dy - g.y) + "px";
          if (isChapter && n.item.style === "act")
            e.style.setProperty(
              "--rule",
              String(unitEase((0.72 - dist) / 0.48)),
            );
        }
      }
    }
  }

  function arrange() {
    W = view.clientWidth;
    H = view.clientHeight;
    if (!W || !H) return;
    small = W < 650;
    U = small ? W * 1.19 : Math.min(W * 0.77, H * 1.32);
    origin = W * (small ? 1.06 : 1.035);
    dock = window.SeasonCover.getDock(W, H);
    mergeX = pixel(score.bends[0].x);
    const storyEnd = Math.max(1, pixel(score.end) - W * 0.5);
    limit = storyEnd + W * (small ? 1.85 : 1.46);
    factor = small ? 0.81 : 0.92;
    $("#runway").style.height = Math.ceil(limit / factor) + H + "px";
    const dpr = Math.min(devicePixelRatio || 1, 2);
    $("#ink").width = Math.round(W * dpr);
    $("#ink").height = Math.round(H * dpr);
    track.setTransform(dpr, 0, 0, dpr, 0, 0);
    camera = window.createLapCamera({
      width: W,
      height: H,
      gate: mergeX,
      finish: limit + carAnchor(limit),
      dock,
      entryY: racingY,
      carAnchor,
      reduced: motion.matches,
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
    for (const node of nodes) node.left = pixel(node.item.x);
    placePrints(textTop + 4, textBottom - 5);
    for (const imprint of impressions) {
      const mount = camera.mount(pixel(imprint.x));
      imprint.el.style.translate = mount.x + "px " + mount.y + "px";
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
  const plates = $("#finish-plates");
  // The final panorama can take its own time. Changing the reel never advances the lap.
  const frames = [
    [3, 0, "Barcelona", "26–30 January", "Before the lights."],
    [4, 0, "Bahrain I", "11–13 February", "Six days in the desert."],
    [4, 1, "Bahrain II", "18–20 February", "The last test before Melbourne."],
    ...pages
      .filter((p) => p.kind === "race")
      .map((p) => [
        p.n,
        [20, 26, 28, 31].includes(p.n) ? 1 : 0,
        score.marks.find((m) => m.page === p.n).name,
        p.date.replace(" 2026", ""),
        p.title,
      ]),
    [46, 0, "The final radio", "Abu Dhabi", byPage(46).quotes[0]],
    [47, 0, "Abu Dhabi", "6 December", "1.672 seconds."],
  ].map(([n, j, city, date, title]) => ({
    ...photosFor(byPage(n))[j],
    city,
    date,
    title,
    n,
  }));
  const feature = make("button", "reel-feature");
  const strip = make("div", "contact-strip");
  const reelControl = make("div", "reel-controls");
  const credit = make("figcaption"),
    cityLabel = make("strong"),
    moment = make("span");
  credit.append(cityLabel, moment);
  const prev = make("button"),
    next = make("button"),
    play = make("button", "reel-play");
  prev.setAttribute("aria-label", "Previous memory");
  next.setAttribute("aria-label", "Next memory");
  prev.append(icon("back"));
  next.append(icon("next"));
  const count = make("span", "reel-count");
  reelControl.append(count, prev, play, next);
  plates.replaceChildren(feature, credit, strip, reelControl);
  plates.setAttribute("aria-label", "The season in photographs");
  let frameIndex = 0,
    playing = !motion.matches,
    reelTimer = 0,
    ready = false,
    generation = 0;
  let pending = false;
  const thumbs = frames.map((f, i) => {
    const b = make("button", "negative");
    b.title = f.city + " · " + f.title;
    b.setAttribute("aria-label", b.title);
    const img = make("img");
    img.alt = "";
    img.decoding = "async";
    b.append(img);
    b.addEventListener("click", () => selectFrame(i, true));
    strip.append(b);
    return b;
  });
  function scheduleFrame() {
    clearTimeout(reelTimer);
    play.textContent = playing ? "Pause" : "Play";
    if (
      !playing ||
      !ready ||
      pending ||
      document.hidden ||
      mode !== "route" ||
      plates.hidden
    )
      return;
    reelTimer = setTimeout(() => {
      if (document.querySelector("dialog[open]")) return scheduleFrame();
      selectFrame((frameIndex + 1) % frames.length, false);
    }, 5000);
  }
  async function selectFrame(index, manual) {
    const id = ++generation;
    if (manual) playing = false;
    pending = true;
    scheduleFrame();
    const f = frames[index];
    const img = make("img");
    img.src = f.src;
    img.alt = f.alt;
    try {
      await img.decode();
    } catch {
      if (!img.naturalWidth) {
        if (id === generation) {
          pending = false;
          scheduleFrame();
        }
        return;
      }
    }
    if (id !== generation) return;
    pending = false;
    const dir = index >= frameIndex ? 1 : -1;
    frameIndex = index;
    const old = feature.lastElementChild;
    feature.replaceChildren(img);
    if (old && !motion.matches && old.src !== img.src) {
      const options = {
        duration: 960,
        easing: "cubic-bezier(.23,.67,.22,1)",
        fill: "both",
      };
      feature.prepend(old);
      old.animate(
        [
          { opacity: 1, transform: "translateX(0)" },
          { opacity: 0, transform: "translateX(" + -dir * 10 + "%)" },
        ],
        options,
      ).onfinish = () => old.remove();
      img.animate(
        [
          { opacity: 0, transform: "translateX(" + dir * 9 + "%)" },
          { opacity: 1, transform: "none" },
        ],
        options,
      );
    }
    feature.setAttribute("aria-label", "Enlarge · " + f.city);
    cityLabel.textContent = f.city;
    moment.textContent = f.title;
    count.textContent =
      String(index + 1).padStart(2, "0") +
      " / " +
      frames.length +
      "   ·   " +
      f.date;
    thumbs.forEach((b, i) =>
      b.setAttribute("aria-current", String(i === index)),
    );
    const chosen = thumbs[index];
    strip.scrollLeft =
      chosen.offsetLeft - strip.clientWidth / 2 + chosen.offsetWidth / 2;
    scheduleFrame();
  }
  function roll(dir) {
    selectFrame((frameIndex + dir + frames.length) % frames.length, true);
  }
  prev.onclick = () => roll(-1);
  next.onclick = () => roll(1);
  play.onclick = () => {
    playing = !playing;
    scheduleFrame();
  };
  feature.onclick = () => {
    playing = false;
    scheduleFrame();
    window.SeasonPhotos.open(frames, frameIndex, feature);
  };
  document.addEventListener("visibilitychange", scheduleFrame);
  plates.addEventListener("keydown", (e) => {
    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.stopPropagation();
      e.preventDefault();
      roll(e.key === "ArrowLeft" ? -1 : 1);
    }
  });
  let filmTouch = null;
  plates.addEventListener(
    "touchstart",
    (e) => {
      filmTouch = e.touches.length === 1 ? e.touches[0] : null;
    },
    { passive: true },
  );
  plates.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length !== 1) filmTouch = null;
      if (!filmTouch) return;
      const t = e.touches[0];
      if (
        Math.abs(t.clientX - filmTouch.clientX) >
        Math.abs(t.clientY - filmTouch.clientY)
      ) {
        touch = null;
        e.stopPropagation();
      }
    },
    { passive: true },
  );
  plates.addEventListener(
    "touchend",
    (e) => {
      if (!filmTouch) return;
      const dx = filmTouch.clientX - e.changedTouches[0].clientX;
      if (
        Math.abs(dx) > 30 &&
        Math.abs(dx) > Math.abs(filmTouch.clientY - e.changedTouches[0].clientY)
      ) {
        if (e.cancelable) e.preventDefault();
        roll(Math.sign(dx));
      }
      filmTouch = null;
    },
    { passive: false },
  );
  function showFinishPrints() {
    if (limit - cam < W * 2.5 && !thumbs[0].firstChild.hasAttribute("src")) {
      selectFrame(0, false);
      thumbs.forEach((b, i) => {
        b.firstChild.fetchPriority = "low";
        b.firstChild.src = frames[i].src;
      });
    }
    plates.hidden = pullback <= 0.87;
    plates.style.opacity = unitEase((pullback - 0.87) / 0.13);
    plates.inert = pullback < 0.98;
    const open = pullback >= 0.999;
    if (ready !== open) {
      ready = open;
      if (ready && thumbs[frameIndex]) {
        const chosen = thumbs[frameIndex];
        strip.scrollLeft =
          chosen.offsetLeft - strip.clientWidth / 2 + chosen.offsetWidth / 2;
      }
      scheduleFrame();
    }
  }

  function setShot(time, anchor) {
    const atFlag = cam >= limit - 2;
    if (atFlag) {
      if (arrivalTime === null) {
        arrivalTime = time;
        arrivalZoom = pullback;
      }
      const elapsed = clamp((time - arrivalTime - 430) / 6650, 0, 1);
      pullback = motion.matches ? 1 : mix(arrivalZoom, 1, smooth(elapsed));
    } else {
      arrivalTime = null;
      pullback = motion.matches
        ? 0
        : Math.min(
            pullback,
            smooth(clamp(1 - (limit - cam) / (W * 0.84), 0, 1)),
          );
    }
    shot = camera.frame(cam + anchor, anchor, pullback);
    return atFlag && pullback < 1;
  }
  function drawVehicle(anchor) {
    const coverPose = window.SeasonCover.getPose();
    if (!coverPose) return;
    const departure = smooth(clamp(cam / (origin * 0.86), 0, 1));
    const size = mix(
      mix(
        coverPose.size,
        Math.min(W * (small ? 0.19 : 0.102), H * (H < 510 ? 0.135 : 0.19)),
        departure,
      ),
      small ? 15 : 20,
      pullback,
    );
    const x = cam === 0 ? coverPose.x : shot.ax;
    const y = cam === 0 ? coverPose.y : shot.ay;
    const angle = cam === 0 ? coverPose.angle : shot.bearing(cam + anchor);
    machine.style.visibility =
      coverPose.alpha || departure ? "visible" : "hidden";
    machine.style.opacity = String(mix(coverPose.alpha, 1, departure));
    machine.style.width = size + "px";
    machine.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${angle}rad)`;
    if (lastPose === selected || !loaded(assets)) return;
    carContext.clearRect(0, 0, 800, 470);
    carContext.drawImage(assets, 0, 0, 800, 470);
    lastPose = selected;
  }
  function paintPaper() {
    const runIn = smooth(clamp(1 - (limit - cam) / (W * 0.93), 0, 1));
    if (runIn || pullback) {
      const field = score.fields.at(-1);
      const tone = 0.17 * runIn + 0.83 * smooth(pullback);
      const base = parseInt(field.paper.slice(1), 16);
      const red = [174, 18, 34];
      const rgb = red.map((channel, i) =>
        Math.round(mix((base >> (16 - 8 * i)) & 255, channel, tone)),
      );
      view.style.background = `rgb(${rgb.join(",")})`;
      document.documentElement.style.setProperty(
        "--run-in-paper",
        view.style.backgroundColor,
      );
      return () => field;
    }
    document.documentElement.style.removeProperty("--run-in-paper");
    const margin = W * (small ? 0.045 : 0.15);
    const readingPosition = cam + margin;
    const nextIndex = score.fields.findIndex(
      (f) => pixel(f.x) > readingPosition,
    );
    const current =
      score.fields[
        nextIndex < 0 ? score.fields.length - 1 : Math.max(0, nextIndex - 1)
      ];
    const next = score.fields[nextIndex];
    const gap = next ? pixel(next.x) - readingPosition : Infinity;
    const transitionLength = Math.min(W * 0.69, U * 0.64);
    if (gap >= transitionLength || !next || current === next) {
      view.style.background = current.paper;
      return () => current;
    }
    // The edge of a new paper stock crosses the view on the approach to its
    // first spread. Its normal is fixed to the track at that chapter boundary.
    const angle = camera.directionAt(pixel(next.x) + carAnchor(cam) - margin);
    const xAxis = Math.cos(angle),
      yAxis = Math.sin(angle);
    const breadth = Math.abs(W * xAxis) + Math.abs(H * yAxis);
    const cutoff = smooth(gap / transitionLength);
    const stop = (cutoff * 100).toFixed(3) + "%";
    const chapter = [8, 17, 24, 33].some(
      (n) => Math.abs(score.marks.find((m) => m.page === n).x - next.x) < 0.19,
    );
    const sweep =
      chapter && !motion.matches
        ? next.accent +
          " " +
          stop +
          ", " +
          next.accent +
          " calc(" +
          stop +
          " + 2px), "
        : "";
    view.style.background = `linear-gradient(${90 + (angle * 180) / Math.PI}deg,${current.paper} ${stop},${sweep}${next.paper} ${stop})`;
    return (x, y) =>
      0.5 + ((x - W / 2) * xAxis + (y - H / 2) * yAxis) / breadth < cutoff
        ? current
        : next;
  }
  function paintTrack() {
    const { distance, zoom, at, path, reveal } = shot;
    track.clearRect(0, 0, W, H);
    const radius = (Math.hypot(W, H) * 1.5) / zoom;
    const begin = reveal
      ? camera.gate
      : Math.max(camera.dock.x, distance - radius);
    const end = reveal
      ? camera.finish
      : Math.min(camera.finish, distance + radius);
    track.lineCap = "round";
    track.lineJoin = "round";
    const arrivalInk = smooth(clamp(cam / (W * 0.09), 0, 1));
    if (reveal > 0) {
      track.globalAlpha = 0.26 * reveal;
      track.lineWidth = 4.5;
      track.strokeStyle = "#f67b70";
      path(track, begin, end);
    }
    function stroke(a, b, ink, past) {
      if (b <= a) return;
      track.strokeStyle = ink;
      track.globalAlpha = arrivalInk * (past ? 0.88 : 0.43);
      track.lineWidth = past ? 1.55 + reveal * 0.65 : 1.05;
      track.setLineDash(past ? [] : [2, 5]);
      track.lineDashOffset = -(a % 7);
      path(track, a, b);
    }
    if (reveal) {
      const tint = smooth(clamp(reveal / 0.8, 0, 1));
      const ink = `rgb(255,${Math.round(mix(142, 232, tint))},${Math.round(mix(126, 214, tint))})`;
      stroke(begin, end, ink, true);
    } else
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
    if (reveal < 0.72) {
      track.lineCap = "butt";
      for (const kerb of camera.kerbs) {
        if (kerb.end < begin || kerb.start > end) continue;
        const step = (kerb.end - kerb.start) / kerb.blocks;
        const ink = fieldAt(((kerb.start + kerb.end) / 2 - origin) / U);
        const offset = (small ? 9 : 13) * zoom * kerb.side;
        const edge = (d) => {
          const point = at(d);
          const angle = shot.bearing(d);
          return [
            point.x - Math.sin(angle) * offset,
            point.y + Math.cos(angle) * offset,
          ];
        };
        for (let i = 0; i < kerb.blocks; i++) {
          const d = kerb.start + i * step;
          track.beginPath();
          track.moveTo(...edge(d));
          track.lineTo(...edge(d + step * 0.48));
          track.lineTo(...edge(d + step * 0.96));
          track.lineWidth = (small ? 3.2 : 4) * zoom;
          track.strokeStyle = i % 2 ? ink.accent : ink.ink;
          track.globalAlpha = (i % 2 ? 0.85 : 0.47) * (1 - reveal);
          track.stroke();
        }
      }
      track.lineCap = "round";
    }
    // The flag line is visible before the camera pulls away.
    if (!reveal && end >= camera.finish) {
      const p = at(camera.finish);
      track.save();
      track.translate(p.x, p.y);
      track.rotate(shot.bearing(camera.finish));
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 2; col++) {
          track.fillStyle = (row + col) % 2 ? "#f1e6d8" : "#26242b";
          track.globalAlpha = 0.82;
          track.fillRect((col - 1) * 3, (row - 4) * 3, 3, 3);
        }
      }
      track.restore();
    }
    if (reveal > 0.58) {
      track.globalAlpha = smooth(clamp((reveal - 0.58) / 0.42, 0, 1));
      track.strokeStyle = "#f5ede3";
      track.lineWidth = 1.5;
      for (const t of [0.19, 0.66]) {
        const d = camera.gate + t * (camera.finish - camera.gate),
          p = at(d);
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
      track.save();
      track.translate(p.x, p.y);
      track.rotate(shot.bearing(camera.finish));
      track.beginPath();
      track.moveTo(0, -10);
      track.lineTo(0, 10);
      track.stroke();
      track.restore();
      track.globalAlpha = smooth(clamp((reveal - 0.88) / 0.12, 0, 1));
      track.fillStyle = "#e3d9ce";
      track.font = "12px system-ui,sans-serif";
      track.fillText("Hamilton Straight", p.x + 8, p.y - 24);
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
          : goingTo * smooth(clamp((time - launchTime) / 1550, 0, 1));
      const next = travelPosition;
      if (Math.abs(goingTo - next) < 1.2) {
        scrollTo(0, goingTo);
        goingTo = null;
        launchTime = null;
      } else scrollTo(0, next);
    }
    lastFrame = time;
    cam = clamp(window.scrollY * factor, 0, limit);
    if (openingVisit && cam > 1) leaveOpening();
    if (activeHash === "#finish" && cam < limit - 2) hashSet("#read");
    recordTravel(cam);
    const anchor = carAnchor();
    const animatingFinish = setShot(time, anchor);
    const inkAt = paintPaper();
    const field = pullback ? score.fields.at(-1) : inkAt(W * 0.15, H * 0.94);
    if (field !== controlField) {
      controlField = field;
      trackControls.style.color = field.ink;
      trackControls.style.setProperty("--track-paper", field.paper);
    }
    mast.style.setProperty(
      "--brand-ink",
      pullback ? field.ink : inkAt(W * 0.12, H * 0.04).ink,
    );
    const rightInk = pullback ? field.ink : inkAt(W * 0.93, H * 0.04).ink;
    if (rightInk !== mastInk) {
      mastInk = rightInk;
      mast.style.setProperty("--mast-ink", rightInk);
    }
    const sceneAlpha = 1 - smooth(clamp(pullback / 0.62, 0, 1));
    world.style.opacity = foreground.style.opacity = String(sceneAlpha);
    foreground.inert = world.inert = sceneAlpha < 0.05;
    pit.style.transform = "translate3d(" + -cam * 1.24 + "px,0,0)";
    window.SeasonCover.setVisible(cam < W && library.hidden);
    view.classList.toggle("on-cover", cam < W * 0.61);
    pit.inert = cam > W * 0.47;
    pit.style.visibility = cam > W + 8 ? "hidden" : "visible";
    const visibleLeft = cam - W * 1.1,
      visibleRight = cam + W * 2.1;
    world.style.transform = foreground.style.transform = shot.cssMatrix;
    for (const { el, x, src } of impressions) {
      const distance = Math.abs(pixel(x) - cam);
      el.style.visibility = distance < W * 2.1 ? "" : "hidden";
      if (distance < W * 2.1) {
        if (!el.hasAttribute("src")) el.src = src;
      } else if (distance > W * 4 && el.hasAttribute("src"))
        el.removeAttribute("src");
    }
    followPrints();
    nodes.forEach((n) => {
      const nearby =
        n.left + n.width > visibleLeft &&
        n.left < visibleRight &&
        !n.stop.off &&
        sceneAlpha > 0.001;
      n.element.style.visibility = nearby ? "" : "hidden";
      if (nearby) {
        if (!n.inkSample) return;
        const centre = shot.project(n.inkSample);
        centre.x += n.stop.dx;
        centre.y += n.stop.dy;
        const stock = inkAt(centre.x, centre.y);
        if (stock !== n.inkStock) {
          n.element.style.color = stock.ink;
          n.element.style.setProperty("--accent", stock.accent);
          n.inkStock = stock;
        }
        if (n.heading) {
          // At rest, a word sits at its printed position. Reversing the camera
          // retraces exactly the same entrance, including the order of its masks.
          const phase = motion.matches
            ? 1
            : clamp(
                1 +
                  ((cam - n.stop.at) / Math.max(1, n.stop.at - n.stop.from)) *
                    1.75 +
                  0.29,
                0,
                1,
              );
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
                ((chapter ? 0.38 : 0.3) * i) /
                Math.max(1, n.reveals.length - 1);
              const rest =
                1 - smooth(clamp((phase - delay) / (1 - delay), 0, 1));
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
      if (n.left + n.width > visibleLeft && n.left < visibleRight) {
        if (!n.image.hasAttribute("src")) {
          n.image.src = n.data.src;
          n.image.decode().catch(() => {});
        }
      } else if (
        n.image.hasAttribute("src") &&
        (n.left + n.width < cam - W * 3 || n.left > cam + W * 4)
      ) {
        n.image.removeAttribute("src");
      }
    });
    paintTrack();
    // Let the fine map line pass behind the printed words.
    if (!pullback) {
      track.save();
      track.globalCompositeOperation = "destination-out";
      track.fillStyle = "#000";
      for (const n of textNodes) {
        if (n.stop.off || !n.box) continue;
        const g = n.stop,
          p = shot.project(n.inkSample),
          box = n.box;
        track.globalAlpha = g.alpha * 0.86;
        track.fillRect(
          p.x + g.dx - box.w / 2 - 3,
          p.y + g.dy - box.h / 2 - 3,
          box.w + 6,
          box.h + 6,
        );
      }
      track.restore();
    }
    drawVehicle(anchor);
    showFinishPrints();
    current = currentMark();
    const section = [8, 17, 24, 33].filter((n) => current.page >= n).length;
    const act =
      current.page >= 45
        ? "Epilogue"
        : section
          ? "Act " + ["I", "II", "III", "IV"][section - 1]
          : "Prologue";
    const where =
      pullback > 0.85
        ? "Silverstone · British Grand Prix"
        : cam < W * 0.54
          ? "Personal edition"
          : act + "   /   " + current.name;
    if (where !== lastActive) {
      $("#location").textContent = where;
      $("#status").textContent = where;
      const p = byPage(current.page);
      $("#accessible-passage").setAttribute(
        "aria-label",
        "Read this stop · " + (p.race || p.title),
      );
      lastActive = where;
    }
    // A deep link or End key can visit the finish without completing the first drive.
    pendingLanding = false;

    caption.hidden = pullback < 0.9;
    caption.style.opacity = String(smooth(clamp((pullback - 0.9) / 0.1, 0, 1)));
    view.classList.toggle("lap-revealed", pullback > 0.85);
    ending.hidden = cam < limit - 2 || pullback < 0.995;
    ending.style.color = score.fields.at(-1).ink;
    lastPosition = cam / limit;
    writeSoon();
    if (goingTo !== null || animatingFinish) requestPaint();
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
      travelEase = Math.abs(y - scrollY) * factor > W * 0.7 ? 355 : 260;
      goingTo = y;
      lastFrame = performance.now();
    } else {
      goingTo = null;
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
    for (const control of rest.querySelectorAll(
      '[data-command="spread"], [data-command="back"], [data-command="forward"]',
    ))
      control.hidden = openingVisit;
    rest.showModal();
  }
  function passage(direction) {
    const ordered = direction === 1 ? stops : [...stops].reverse();
    const position =
      goingTo === null || launchTime !== null ? cam : goingTo * factor;
    const mark = ordered.find((m) => direction * (m.at - position) > U * 0.07);
    if (rest.open) rest.close();
    if (openingVisit) leaveOpening();
    moveTo(mark ? mark.at : direction === 1 ? limit : 0);
  }
  function icon(name) {
    const symbol = make("span", "icon icon--" + name);
    symbol.setAttribute("aria-hidden", "true");
    return symbol;
  }
  function photosFor(page) {
    return page.images.map((photo) => ({
      src: photo.src,
      alt: photo.alt || page.title,
      source: "spreads.html#p" + page.n,
      credit: "Original page " + page.n,
    }));
  }
  function passageHash(p) {
    return p.round ? "#round-" + pad(p.round) : "#p" + p.n;
  }
  function showDetail(n) {
    const p = byPage(n);
    $("#detail-title").textContent = p.title;
    $("#detail-label").textContent = [p.kicker || p.race || p.chapter, p.date]
      .filter(Boolean)
      .join(" · ");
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
      button.addEventListener("click", () =>
        window.SeasonPhotos?.open(photos, 0, button),
      );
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
    if (mode === "collection" && score.marks.some((mark) => mark.page === n)) {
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
    navigate(passageHash(byPage(n)), {
      passageReturn: "line",
      linePosition: lastPosition,
    });
  }
  function closePassage() {
    if (!detail.open) return;
    detail.close();
    if (
      history.state?.fromCollection ||
      history.state?.passageReturn === "line"
    ) {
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
    if (
      !collectionTabs.has(tab) ||
      extra !== undefined ||
      (target !== undefined && !/^[a-z0-9-]+$/.test(target))
    )
      return null;
    return { tab, name, target };
  }
  const acts = [8, 17, 24, 33].map((n, i) => {
    const page = byPage(n);
    const races = pages.filter(
      (p) => p.kind === "race" && p.chapter === page.chapter,
    );
    return { page, races, numeral: ["I", "II", "III", "IV"][i] };
  });
  const pad = (n) => String(n).padStart(2, "0");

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
    const resume =
      openingVisit &&
      !["#start", "#garage"].includes(activeHash) &&
      saved.position > 0;
    $("#depart").firstChild.textContent = resume
      ? "Continue Reading "
      : "Follow the season ";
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
    ready = false;
    clearTimeout(reelTimer);
    openingVisit = false;
    window.SeasonCover.setVisible(false);
    $("#runway").hidden = true;
    library.hidden = false;
    $("#lib-resume-label").textContent =
      saved.position > 0 ? "Continue Reading" : "Start from Barcelona";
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
      const focus = [
        ...library.querySelectorAll(".lib-mast a,.lib-actions a,#shelves a"),
        ...panel.querySelectorAll("a"),
      ].find((a) => a.getAttribute("href") === entry.focusLink);
      if (focus?.closest("details")) focus.closest("details").open = true;
      const heading =
        anchor?.querySelector("h2,h3,h4") || anchor || $("#lib-title");
      if (!focus && !heading.hasAttribute("tabindex")) heading.tabIndex = -1;
      (focus || heading).focus({ preventScroll: true });
    }
    const anchorY = anchor
      ? scrollY +
        anchor.getBoundingClientRect().top -
        $("#shelves").offsetHeight -
        12
      : 0;
    window.scrollTo(0, entry.shelfY ?? anchorY);
  }

  function plainClick(e) {
    return (
      !e.defaultPrevented &&
      e.button === 0 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      !e.altKey
    );
  }

  function visitPanelItem(name, target) {
    const href = "#collection/" + name + "/" + target;
    if (href === location.hash) return;
    const back = history.state?.backToPassage;
    const shelfY = scrollY;
    history.replaceState({ ...history.state, shelfY }, "");
    const backToPassage = back?.steps
      ? { ...back, steps: back.steps + 1 }
      : back;
    navigate(href, { shelfY, backToPassage }, true);
  }

  library.addEventListener("click", (e) => {
    const a = e.target.closest("a");
    if (!a || !plainClick(e)) return;
    const href = a.getAttribute("href");
    if (!href) return;
    history.replaceState(
      { ...history.state, shelfY: scrollY, focusLink: href },
      "",
    );
    if (!href.startsWith("#") || href === location.hash) return;
    e.preventDefault();
    if (a === passageReturn) {
      const steps = history.state?.backToPassage?.steps;
      if (steps && history.length > steps) history.go(-steps);
      else navigate(href);
      return;
    }
    const fromCollection = location.hash;
    const destination = a.dataset.startAt
      ? { startAt: Number(a.dataset.startAt) }
      : a.closest("#shelves")
        ? { focusLink: href }
        : /^#(?:p\d+|round-\d+)$/.test(href)
          ? { fromCollection, shelfY: scrollY, focusLink: href }
          : null;
    navigate(href, destination);
  });
  detail.addEventListener("click", (e) => {
    const link = e.target.closest('a[href^="#collection/"]');
    if (!link || !plainClick(e)) return;
    e.preventDefault();
    const href = link.getAttribute("href");
    const label = href.startsWith("#collection/album/")
      ? "Back to race"
      : "Back to story";
    history.replaceState({ ...history.state, passageY: detail.scrollTop }, "");
    navigate(href, { backToPassage: { hash: location.hash, steps: 1, label } });
  });

  function indexLink(title, href, label) {
    const link = make("a", "index-row");
    link.href = href;
    link.append(
      make("span", "folio", label),
      make("span", "index-name", title),
    );
    const arrow = icon(href.startsWith("#") ? "next" : "open");
    arrow.classList.add("index-arrow");
    link.append(arrow);
    return link;
  }
  function leadPlate(n, label, href) {
    const page = byPage(n),
      link = make("a", "lead-plate");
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
    shelf.append(
      finished
        ? leadPlate(49, "Epilogue  /  Abu Dhabi", "#p49")
        : leadPlate(3, "Prologue  /  Winter testing", "#p3"),
    );
    const list = make("div", "story-acts");
    list.append(indexLink(byPage(3).title, "#p3", "Prologue"));
    for (const { page, numeral } of acts)
      list.append(indexLink(page.title, "#p" + page.n, "Act " + numeral));
    list.append(
      indexLink("Original book", "spreads.html#p1", pages.length + " pages"),
      originalPageIndex(),
    );
    shelf.append(list);
  }
  function raceIndex(shelf) {
    shelf.className = "race-index";
    const bookmark =
      saved.position > 0 && limit
        ? saved.page || currentMark(saved.position * limit).page
        : null;
    for (const { page, races, numeral } of acts) {
      const section = make("section", "race-act"),
        head = make("header");
      head.append(
        make("span", "folio", "Act " + numeral),
        make("h2", "", page.title),
      );
      const list = make("div", "race-rows");
      for (const race of races) {
        const row = indexLink(race.race, passageHash(race), pad(race.round));
        if (race.n === bookmark) {
          row.dataset.bookmark = "";
          row.setAttribute("aria-label", race.race + " · Reading bookmark");
          row
            .querySelector(".index-name")
            .append(make("small", "bookmark-label", "Bookmark"));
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
      "#collection/races": "#collection",
      "#collection/reference": "#collection",
      "#album": "#collection/album",
      "#engineering": "#collection/engineering",
      "#archive": "#collection/results",
      "#results": "#collection/results",
      "#credits": "#collection/results/credits",
      "#radio": "#collection/radio",
      "#contributor": "#collection/contributor",
    };
    if (Object.hasOwn(aliases, hash)) return aliases[hash];
    if (/^#album-(?:r\d{2}|t0[1-3])$/.test(hash))
      return "#collection/album/" + hash.slice(1);
    if (
      /^#(?:car|power|aero|rear|macarena|interactive-studies|note-(?:power|aero|rear|macarena))$/.test(
        hash,
      )
    )
      return "#collection/engineering/" + hash.slice(1);
    return hash;
  }
  let firstLocation = true,
    turning = null;
  function readLocation(keepFocus = false) {
    const next = collectionRoute(collectionAlias(location.hash));
    const leaving =
      mode === "collection" &&
      ["#read", "#cover", "#start", "#garage", "#finish", ""].includes(
        location.hash,
      );
    const change =
      !firstLocation && !keepFocus && (leaving || next) && !detail.open;
    firstLocation = false;
    const effect = leaving ? "return" : mode === "route" ? "collect" : "shelf";
    if (!change || motion.matches || !document.startViewTransition) {
      updateLocation(keepFocus);
      return;
    }
    turning?.skipTransition();
    document.documentElement.dataset.turn = effect;
    const t = document.startViewTransition(async () => {
      updateLocation(keepFocus);
      if (mode === "route") {
        if (raf) cancelAnimationFrame(raf);
        paint(performance.now());
      }
    });
    turning = t;
    t.finished.finally(() => {
      if (turning === t) {
        delete document.documentElement.dataset.turn;
        turning = null;
      }
    });
  }
  function updateLocation(keepFocus = false) {
    if (rest.open) rest.close();
    if (detail.open) detail.close();
    activeHash = collectionAlias(location.hash);
    if (activeHash !== location.hash)
      history.replaceState(history.state, "", activeHash);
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
          history.replaceState(
            {
              ...history.state,
              backToPassage: {
                hash: "#" + from,
                steps: 0,
                label: "Back to race",
              },
            },
            "",
            url,
          );
        }
      }
      openCollection(activeHash, keepFocus);
      return;
    }
    const state = history.state || {};
    if (h === "finish") {
      openingVisit = false;
      showRoute(1);
      return;
    }
    if (h === "read") {
      openingVisit = false;
      const restored =
        state.lineHash === activeHash && Number.isFinite(state.linePosition);
      showRoute(restored ? state.linePosition : Number(saved.position) || 0);
      if (!restored && (state.startAt || !(saved.position > 0))) {
        const mark =
          score.marks.find((m) => m.page === state.startAt) || score.marks[0];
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
  $("#shortcut").addEventListener("click", (e) => {
    if (!plainClick(e)) return;
    e.preventDefault();
    exitToCollection();
  });
  brand.addEventListener("click", (e) => {
    if (!plainClick(e)) return;
    e.preventDefault();
    suspend();
    navigate("#cover");
  });
  $("#skip-opening").addEventListener("click", () => window.SeasonCover.skip());
  $("#detail-close").addEventListener("click", closePassage);
  detail.addEventListener("cancel", (e) => {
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
      const resume =
        !["#start", "#garage"].includes(activeHash) && saved.position > 0;
      leaveOpening();
      moveTo(
        resume ? saved.position * limit : coordFor(score.marks[0]),
        !resume,
      );
    }
    if (b.id === "ending" && cam >= limit - 14) {
      finished = true;
      exitToCollection("#collection/story");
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
    if (!plates.hidden && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      roll(e.key === "ArrowLeft" ? -1 : 1);
      return;
    }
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
      const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1;
      const delta = units * (horizontal ? e.deltaX : e.deltaY);
      if (!delta) return;
      e.preventDefault();
      stop();
      window.scrollBy(0, delta);
      requestPaint();
    },
    { passive: false },
  );
  let touch = null;
  view.addEventListener(
    "touchstart",
    (e) => {
      stop();
      const t = e.touches[0];
      touch =
        e.touches.length === 1
          ? { x: t.clientX, y: t.clientY, pos: scrollY, axis: null }
          : null;
    },
    { passive: true },
  );
  view.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length !== 1 || window.visualViewport?.scale > 1.01)
        touch = null;
      if (!touch) return;
      const t = e.touches[0],
        dx = touch.x - t.clientX,
        dy = touch.y - t.clientY;
      if (!touch.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 5)
        touch.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (!touch.axis) return;
      if (e.cancelable) e.preventDefault();
      lastGesture = performance.now();
      scrollTo(0, touch.pos + (touch.axis === "x" ? dx : dy));
      requestPaint();
    },
    { passive: false },
  );
  view.addEventListener(
    "touchend",
    (e) => {
      if (touch?.axis && e.cancelable) e.preventDefault();
      touch = null;
    },
    { passive: false },
  );
  view.addEventListener("touchcancel", () => {
    touch = null;
  });

  function recordTravel(position) {
    if (
      !openingVisit &&
      !pendingLanding &&
      limit &&
      position <= frontier * limit + W * 1.85
    )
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
    if (activeHash !== location.hash) readLocation();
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
    stop();
    selectCar(selected);
    if (mode === "route") arrange();
  });
  addEventListener("season-cover-pose", () => {
    if (mode === "route" && W && cam < 1) drawVehicle(carAnchor());
  });
  if (!["#start", "#garage"].includes(location.hash))
    window.SeasonCover.start(false);
  addEventListener("pageshow", (e) => {
    if (e.persisted && ["#start", "#garage"].includes(location.hash))
      readLocation();
  });
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  selectCar(selected);
  arrange();
  readLocation();
})();
