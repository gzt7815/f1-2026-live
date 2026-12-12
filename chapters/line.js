(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const score = window.RacingScore,
    pages = window.SeasonBook;
  const view = $("#view"),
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
  let frontier = clamp(Number(saved.frontier) || 0, 0, 1);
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
    assets,
    lastPose = "";
  let travelPosition = 0;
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
  // Stations are bookmarks. Only the connecting shot uses track coordinates.
  const chapters = [
    [3, "Prologue", "Winter testing", "January – February"],
    [8, "Act I", "The promise", "March – June"],
    [17, "Act II", "The first cracks", "June – July"],
    [24, "Act III", "The long way back", "August – October"],
    [33, "Act IV", "The last word", "October – December"],
    [45, "Epilogue", "Abu Dhabi", "December"],
  ];
  const chapterOf = (n) => chapters.findLastIndex(([start]) => n >= start);
  const marks = score.marks;
  const station = (n) => marks.find((m) => m.page === n);
  const routeMark = (i) => marks[clamp(i - 1, 0, marks.length - 1)];
  const last = marks.length + 1;
  const numbered = (n) => String(n).padStart(2, "0");
  const ramp = (v, a, b) => smooth(clamp((v - a) / (b - a), 0, 1));
  const slate = make("div", "chapter-slate");
  slate.setAttribute("aria-hidden", "true");
  view.append(slate);
  const article = make("article", "spread");
  const rail = make("nav", "chapters");
  rail.setAttribute("aria-label", "Season chapters");
  const meter = make("span", "folio-count");
  foreground.removeAttribute("aria-hidden");
  foreground.append(article);
  trackControls.querySelector("p").remove();
  trackControls.prepend(rail);
  trackControls.querySelector("#accessible-passage").textContent = "Read story";
  const jumps = chapters.map(([n, act, name], i) => {
    const b = make("button", "chapter-jump");
    b.type = "button";
    b.title = act + " · " + name;
    b.setAttribute("aria-label", b.title);
    b.append(
      make("span", "long-label", act),
      make("span", "short-label", ["Start", "I", "II", "III", "IV", "End"][i]),
    );
    b.addEventListener("click", () => moveTo(coordFor(station(n))));
    rail.append(b);
    return b;
  });
  rail.after(meter);
  const recap = make("button", "replay-lap", "Replay pullback");
  recap.addEventListener("click", () => {
    arrivalTime = null;
    pullback = 0;
    requestPaint();
  });
  view.append(recap);
  recap.hidden = true;
  const closing = $("#lap-caption");
  $("#finish-plates")?.remove();
  const isPair = (n) => [4, 39, 40, 48].includes(n);
  const portraits = [8, 10, 11, 16, 18, 20, 24, 26, 28, 31, 41, 46];
  // Height per unit of width from the original prints, before image decode.
  const proportions = [
    [0.431],
    [0.7625, 0.7625],
    [0.6667, 0.6665],
    [0.4049, 0.2337, 0.4048],
    [0.351, 0.4043, 0.4316, 0.3647, 0.3962],
    [1.235],
    [0.3831, 0.5645],
    [1.1977],
    [1.2803, 0.4383],
    [0.3831, 0.5645],
    [0.4496],
    [0.3831, 0.5645],
    [0.6282, 0.544],
    [1.2805, 0.4895],
    [0.4165],
    [1.2803, 0.577],
    [0.3831, 0.5645],
    [1.2805, 0.4798],
    [0.6351, 1.1473],
    [0.3831, 0.5645],
    [0.6282, 0.544],
    [1.2355],
    [0.3831, 0.5645],
    [1.2805, 0.3948],
    [0.3831, 0.5645],
    [1.2805, 0.577],
    [0.3831, 0.5645],
    [0.3831, 0.5645],
    [1.2801, 0.4286],
    [0.4668, 0.4316, 0.44, 0.3962],
    [0.4165],
    [0.3831, 0.5641],
    [0.3831, 0.5641],
    [0.677],
    [0.3831, 0.5645],
    [0.4266],
    [0.9344, 0.9344],
    [1.0305, 1.0305, 1.0305],
    [1.2805, 0.444],
    [0.4633],
    [0.6351, 1.1473],
    [0.3831, 0.5641],
    [0.4435],
    [1.1976],
    [0.5552],
    [1.1785, 1.1789, 1.1789],
    [0.5258],
  ];
  const shots = new Map();
  function warm(i) {
    const p = byPage(routeMark(i).page);
    if (!shots.has(p.n)) {
      const el = new Image();
      el.decoding = "async";
      el.src = p.images[0].src;
      shots.set(p.n, el);
    }
    return shots.get(p.n);
  }
  function showSpread(i) {
    const n = routeMark(i).page;
    if (article.dataset.page === String(n)) return;
    const p = byPage(n),
      ci = chapterOf(n);
    const [start, act, name, dates] = chapters[ci];
    const lead = n === start,
      portrait = portraits.includes(n);
    const paper = fieldAt(station(n).x);
    article.dataset.page = n;
    article.className =
      "spread " +
      p.kind +
      (lead ? " opener" : "") +
      (portrait ? " vertical" : "") +
      (isPair(n) ? " group" : "");
    article.style.setProperty("--accent", paper.accent);
    article.style.color = paper.ink;
    const gallery = make("div", "art");
    const photos = photosFor(p);
    const primary = [12, 19, 25, 29, 35].includes(n) ? 1 : 0;
    function photo(index, cls) {
      const b = make("button", cls);
      b.type = "button";
      const img = make("img");
      img.src = photos[index].src;
      img.alt = photos[index].alt;
      img.draggable = false;
      b.setAttribute("aria-label", "Enlarge · " + img.alt);
      b.append(img);
      b.addEventListener("click", () =>
        window.SeasonPhotos.open(photos, index, b),
      );
      return b;
    }
    if (isPair(n)) photos.forEach((_, k) => gallery.append(photo(k, "plate")));
    else gallery.append(photo(primary, "plate"));
    const heights = proportions[n - 3];
    const stacked = p.kind === "race" && !portrait && photos.length === 2;
    article.classList.toggle("diptych", stacked);
    let ratio = heights[primary];
    if (stacked) {
      const second = photo(1 - primary, "plate extra");
      gallery.append(second);
      gallery.firstChild.style.flexGrow = ratio;
      second.style.flexGrow = heights[1 - primary];
      ratio += heights[1 - primary];
    }
    if (isPair(n)) ratio = photos.length === 3 ? 0.645 : heights[0] * 0.49;
    article.style.setProperty("--art-height", String(ratio));
    const text = make("div", "story-copy"),
      headline = make("div", "byline-block"),
      prose = make("div", "passage");
    const label = lead
      ? act + "   /   " + dates
      : p.round
        ? p.kicker
        : n === 49
          ? "Roger Gong   /   December"
          : p.kicker || name;
    const h = make("h2");
    const title = make("button", "read-title", p.title);
    title.addEventListener("click", () => openPassage(n));
    h.append(title);
    headline.append(make("div", "rubric", label), h);
    const words = score.items.find((t) => t.kind === "words" && t.page === n);
    const lines = {
      9: "Pole, victory and a silver one-two. Russell had the season he wanted, for one weekend at least.",
      34: "Max won the race. Kimi won the world at 20 years and 68 days.",
      39: p.quotes.join("  "),
      40: "Shanghai, Mexico City, Las Vegas. Two drivers’ ambitions, one garage.",
      45: "Hadjar on pole. Verstappen down to sixth, then back on softs. One lap from the flag, the lead changed.",
      48: "Gasly at Monza. Hadjar at Yas Marina. Two first poles, and one last near miss for Piastri.",
    };
    const body = lines[n] || (p.kind === "race" ? words.text : p.body[0]);
    prose.append(make("p", "extract", body));
    if (p.round) {
      const winner = make("div", "race-result");
      winner.append(
        make("span", "place", "P1"),
        make("span", "winner", p.podium[0]),
        make("span", "race-date", p.date),
      );
      prose.append(winner);
    }
    if (!isPair(n) && photos.length > 1) {
      const more = make("div", "more-photos");
      photos.forEach((_, k) => {
        if (k !== primary) more.append(photo(k, "thumbnail"));
      });
      more.append(
        make(
          "span",
          "more-label",
          photos.length === 2 ? "More from this story" : "More views",
        ),
      );
      prose.append(more);
    }
    text.append(headline, prose);
    article.replaceChildren(gallery, text);
    jumps.forEach((b, k) => {
      b.setAttribute("aria-current", k === ci ? "step" : "false");
      const end = chapters[k + 1]?.[0] || 50;
      b.style.setProperty(
        "--read",
        clamp((n - chapters[k][0] + 1) / (end - chapters[k][0]), 0, 1),
      );
    });
    meter.textContent =
      numbered(n - start + 1) +
      " / " +
      numbered((chapters[ci + 1]?.[0] || 50) - start);
    $("#location").textContent = act + "  /  " + name;
    $("#status").textContent = act + " · " + p.title;
    $("#accessible-passage").setAttribute(
      "aria-label",
      "Read story · " + p.title,
    );
    warm(i + 1);
    warm(i - 1);
    for (const key of shots.keys())
      if (Math.abs(key - n) > 3 && !chapters.some((c) => c[0] === key))
        shots.delete(key);
    if (n >= 48) prepareFinale();
    fitCopy();
  }
  function fitCopy() {
    if (!article.firstChild || !article.clientWidth) return;
    const copy = article.querySelector(".story-copy");
    const title = copy.querySelector(".read-title");
    article.removeAttribute("data-fit");
    title.style.fontSize = "";
    const base = parseFloat(getComputedStyle(title).fontSize);
    const overflow = () =>
      copy.scrollHeight > copy.clientHeight + 3 ||
      copy.scrollWidth > copy.clientWidth + 3 ||
      title.scrollWidth > title.clientWidth + 1 ||
      copy.offsetTop + copy.offsetHeight > article.clientHeight + 2 ||
      article.firstChild.clientHeight <
        Math.min(105, article.clientHeight * 0.27);
    for (let step = 0; step < 3 && overflow(); step++) {
      article.dataset.fit = step + 1;
      title.style.fontSize = "";
      for (let size = base; size >= 21 && overflow(); size -= 2)
        title.style.fontSize = size + "px";
    }
  }
  function coordFor(m) {
    return pixel(m.x) - W * (small ? 0.045 : 0.15);
  }
  const point = (i) =>
    i <= 0 ? 0 : i >= last ? limit : coordFor(routeMark(i));
  function closest(position) {
    let best = 0;
    for (let i = 1; i <= last; i++)
      if (Math.abs(point(i) - position) < Math.abs(point(best) - position))
        best = i;
    return best;
  }
  function currentMark(position = cam) {
    return routeMark(closest(position));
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
    limit = pixel(score.end) - W * 0.5 + W * (small ? 1.85 : 1.46);
    factor = small ? 1.28 : 1.62;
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
    fitCopy();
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
    transition = null;
  const finaleFrames = [3, 8, 17, 24, 33, 45, 49];
  function prepareFinale() {
    for (const n of finaleFrames) warm(n - 2);
  }
  function memories(reveal) {
    // Each image stays on its own lap station as the camera retreats.
    const { at, zoom } = shot;
    const opacity = ramp(reveal, 0.24, 0.52) * (1 - ramp(reveal, 0.72, 0.94));
    track.save();
    for (const n of finaleFrames) {
      const d = clamp(
        coordFor(station(n)) + carAnchor(limit),
        camera.gate,
        camera.finish,
      );
      const p = at(d),
        image = shots.get(n);
      const width = Math.min(W * 0.5, H * 0.66) * Math.pow(zoom, 0.53);
      if (loaded(image) && opacity > 0) {
        const height = (width * image.naturalHeight) / image.naturalWidth;
        const x = p.x - width / 2,
          y = p.y - height / 2;
        const clearance = Math.min(x, W - x - width, y - 54, H - y - height);
        const carGap =
          Math.hypot(p.x - shot.ax, p.y - shot.ay) -
          Math.max(width, height) * 0.56;
        track.globalAlpha =
          opacity * ramp(clearance, 0, 30) * ramp(carGap, 0, 45);
        if (track.globalAlpha > 0) track.drawImage(image, x, y, width, height);
      }
      track.globalAlpha = ramp(reveal, 0.58, 0.94);
      track.fillStyle = "#f78069";
      track.beginPath();
      track.arc(p.x, p.y, small ? 3 : 4, 0, Math.PI * 2);
      track.fill();
    }
    track.restore();
  }
  function paint(time) {
    raf = 0;
    if (mode !== "route") return;
    const tr = transition;
    const t = tr ? clamp((time - tr.time) / tr.duration, 0, 1) : 1;
    if (tr) {
      travelPosition = mix(point(tr.a), point(tr.b), smooth(t));
      if (t >= 1) window.scrollTo(0, travelPosition / factor);
      if (t >= 1) {
        transition = null;
      }
    }
    cam = tr ? travelPosition : clamp(scrollY * factor, 0, limit);
    if (openingVisit && cam > 1) leaveOpening();
    const i = tr ? (t < 0.5 ? tr.a : tr.b) : closest(cam);
    const cover = i === 0,
      flag = i === last;
    const cut = tr?.cut,
      forward = !tr || tr.b > tr.a;
    const phase = tr
      ? t < 0.5
        ? 1 - ramp(t, 0, cut ? 0.36 : 0.49)
        : ramp(t, cut ? 0.61 : 0.51, 1)
      : 1;
    const away = 1 - phase;
    const field = i === 0 ? score.fields[0] : fieldAt(routeMark(i).x);
    const stockAt = (k) =>
      k === 0 ? score.fields[0] : fieldAt(routeMark(k).x);
    const paper = tr
      ? "color-mix(in srgb, " +
        stockAt(tr.a).paper +
        " " +
        (100 - 100 * ramp(t, 0.23, 0.77)) +
        "%, " +
        stockAt(tr.b).paper +
        ")"
      : field.paper;
    mast.style.opacity = tr && cut ? 1 - 0.9 * away : 1;
    if (tr && cut && tr.b !== last && tr.b !== 0) {
      const chapter = chapters[chapterOf(routeMark(tr.b).page)];
      slate.hidden = false;
      slate.textContent = chapter[1] + "     /     " + chapter[2];
      slate.style.opacity = ramp(t, 0.12, 0.34) * (1 - ramp(t, 0.63, 0.86));
      slate.style.transform = "translateX(" + (0.5 - t) * 8 + "vw)";
    } else slate.hidden = true;
    view.style.backgroundColor = paper;
    view.style.setProperty("--ink", field.ink);
    view.style.setProperty("--tone", field.accent);
    mast.style.setProperty("--brand-ink", field.ink);
    mast.style.setProperty("--mast-ink", field.ink);
    trackControls.style.color = field.ink;
    trackControls.style.setProperty("--track-paper", paper);
    view.classList.toggle("on-cover", cover);
    pit.inert = !cover;
    pit.style.visibility = cover ? "visible" : "hidden";
    pit.style.opacity = phase;
    window.SeasonCover.setVisible(cover && library.hidden);
    trackControls.hidden = cover || flag;
    trackControls.style.opacity = cut ? phase : 1;
    foreground.hidden = cover || flag;
    foreground.inert = !!transition || cover || flag;
    if (!cover && !flag) {
      showSpread(i);
      const s = (forward ? 1 : -1) * (t < 0.5 ? -1 : 1);
      article.style.transform = away
        ? "translate3d(0," + away * s * 5 + "%,0)"
        : "";
      article.style.opacity = phase;
      article.firstChild.style.transform = away
        ? "translateY(" + away * s * -3 + "%)"
        : "";
      article.lastChild.style.transform = away
        ? "translateY(" + away * s * 8 + "%)"
        : "";
      const mask = away * (cut ? 114 : 42);
      const x = 100 - mask;
      article.style.clipPath =
        away && cut
          ? s < 0
            ? "polygon(0 0," + x + "% 0," + (x + 14) + "% 100%,0 100%)"
            : "polygon(" +
              mask +
              "% 0,100% 0,100% 100%," +
              (mask - 14) +
              "% 100%)"
          : "";
    }
    const anchor = carAnchor();
    const finalShot = flag && !transition;
    if (finalShot) {
      if (arrivalTime === null) {
        arrivalTime = time;
        prepareFinale();
      }
      pullback = motion.matches ? 1 : ramp(time - arrivalTime, 130, 4480);
      $("#location").textContent = "Silverstone";
    } else if (!flag) {
      arrivalTime = null;
      pullback = 0;
    }
    if (cover) {
      article.removeAttribute("data-page");
      $("#location").textContent = "Personal edition";
    }
    if (flag) article.removeAttribute("data-page");
    const onTrack = flag || cover || !!cut;
    const intensity = flag ? phase : cover ? 1 : away;
    $("#ink").style.opacity = flag ? intensity : cut ? away : 0;
    if (onTrack) {
      shot = camera.frame(cam + anchor, anchor, pullback);
      paintTrack();
      if (flag) memories(pullback);
      drawVehicle(anchor);
      if (!cover) machine.style.opacity = intensity;
    } else machine.style.visibility = "hidden";
    closing.hidden = !flag || pullback < 0.946;
    closing.style.opacity = ramp(pullback, 0.946, 1) * phase;
    closing.style.transform =
      "translateY(" + (1 - ramp(pullback, 0.946, 1)) * 18 + "px)";
    view.classList.toggle("lap-revealed", flag);
    ending.hidden = !flag || pullback < 0.97;
    recap.hidden = ending.hidden || motion.matches;
    if (finalShot && pullback >= 0.995) {
      finished = true;
      frontier = 1;
    }
    lastPosition = point(i) / limit;

    if (!transition && activeHash !== "#finish") writeSoon();
    if (transition || (finalShot && pullback < 1)) requestPaint();
  }
  function requestPaint() {
    if (!raf && mode === "route") raf = requestAnimationFrame(paint);
  }
  function moveTo(cameraPosition, animated = true) {
    const a = closest(cam),
      b = closest(cameraPosition);
    stop();
    const cut =
      a === 0 ||
      b === 0 ||
      b === last ||
      a === last ||
      chapterOf(routeMark(a).page) !== chapterOf(routeMark(b).page);
    if (animated && !motion.matches && a !== b) {
      const duration = b === last ? 920 : cut ? 860 : 440;
      transition = { a, b, cut, time: performance.now(), duration };

      warm(b);
    } else {
      cam = point(b);
      lastPosition = cam / limit;
      window.scrollTo(0, cam / factor);
    }
    requestPaint();
  }
  function stop() {
    if (transition) {
      cam = point(closest(cam));
      window.scrollTo(0, cam / factor);
      transition = null;
      requestPaint();
    }
  }
  function moveBy(direction) {
    const from = transition ? transition.b : closest(cam);
    const to = clamp(from + direction, 0, last);
    if (to === from) return;
    if (openingVisit) leaveOpening();
    if (activeHash === "#finish") hashSet("#read");
    if (!to) {
      navigate("#cover");
      return;
    }
    moveTo(point(to));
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
      track.textAlign = "center";
      track.fillText("Hamilton Straight", clamp(p.x, 66, W - 66), p.y - 36);
      track.textAlign = "start";
    }
    track.globalAlpha = 1;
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
    if (rest.open) rest.close();
    moveBy(direction);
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
  function readLocation(keepFocus = false) {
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
    if (b.id === "ending") {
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
      if (!e.repeat) moveBy(dirs[e.key]);
    }
    if (e.key === "Home" || e.key === "End") {
      if (e.key === "Home") {
        e.preventDefault();
        navigate("#cover");
        return;
      }
      e.preventDefault();
      moveTo(e.key === "Home" ? 0 : limit, false);
    }
    if (e.key === "Enter" && !ending.hidden) {
      ending.click();
    }
  });
  // Consume one trackpad gesture per spread, including the inertial tail.
  let sum = 0,
    wheelAt = -Infinity,
    consumed = false;
  view.addEventListener(
    "wheel",
    (e) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        window.visualViewport?.scale > 1.01 ||
        document.querySelector("dialog[open]")
      )
        return;
      const d =
        (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) *
        (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1);
      if (!d) return;
      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      if (now - wheelAt > 135 || d * sum < 0) {
        sum = 0;
        consumed = false;
      }
      wheelAt = now;
      sum += d;
      if (consumed || Math.abs(sum) < 28 || transition) return;
      consumed = true;
      moveBy(Math.sign(sum));
    },
    { passive: false },
  );
  let touch = null;
  view.addEventListener(
    "touchstart",
    (e) => {
      touch = e.touches.length === 1 ? e.touches[0] : null;
    },
    { passive: true },
  );
  view.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length !== 1) touch = null;
    },
    { passive: true },
  );
  view.addEventListener("touchcancel", () => {
    touch = null;
  });
  view.addEventListener(
    "touchend",
    (e) => {
      const from = touch;
      touch = null;
      if (!from || transition || window.visualViewport?.scale > 1.01) return;
      const dx = from.clientX - e.changedTouches[0].clientX,
        dy = from.clientY - e.changedTouches[0].clientY;
      const d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      if (Math.abs(d) > 34) {
        if (e.cancelable) e.preventDefault();
        lastGesture = performance.now();
        moveBy(Math.sign(d));
      }
    },
    { passive: false },
  );
  addEventListener(
    "scroll",
    () => {
      if (mode === "route" && !transition) requestPaint();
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
    const index = transition?.b ?? closest(cam);
    stop();
    arrange();
    moveTo(point(index), false);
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
    if (mode === "route" && limit) lastPosition = point(closest(cam)) / limit;
    save();
  }
  addEventListener("pagehide", suspend);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
  });
  motion.addEventListener("change", () => {
    stop();
    selectCar(selected);
    if (mode === "route") {
      arrange();
      requestPaint();
    }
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
