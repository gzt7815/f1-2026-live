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
  let chapterMark = null;
  const chapterFlash = $(".chapter-flash");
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
  const chapters = score.marks.filter(m => [8, 17, 24, 33].includes(m.page));
  const chapterNumeral = ["01", "02", "03", "04"];
  function showChapter() {
    const reading = cam + W * (small ? .045 : .15);
    const current = chapters.findLast(m => pixel(m.x) <= reading);
    const nearest = motion.matches || pullback || openingVisit
      ? null : chapters.find(m => Math.abs(pixel(m.x) - reading) < W * .38);
    if (nearest !== chapterMark) {
      chapterMark = nearest;
      chapterFlash.hidden = !nearest;
      view.classList.toggle("chapter-crossing",Boolean(nearest));
      if (nearest) chapterFlash.firstElementChild.textContent = chapterNumeral[chapters.indexOf(nearest)];
    }
    if (nearest) {
      const t=clamp((reading-pixel(nearest.x))/(W*.76)+.5,0,1);
      chapterFlash.style.setProperty("--chapter-in", String(smooth(clamp(t/.32,0,1)) * (1-smooth(clamp((t-.68)/.32,0,1)))));
      chapterFlash.style.setProperty("--chapter-progress", String(smooth(t)));
    }
    return current ? "Act " + ["I","II","III","IV"][chapters.indexOf(current)] : null;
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
  // On these two-dimensional spreads a print at the next bend may sit over
  // the previous stop. Set its mount once, keeping ink and parking places
  // clear without moving a print relative to the road as the reader drives.
  function placePrints() {
    const clearance = W * (small ? 0.075 : 0.038);
    const reservations = score.marks.map(mark => {
      const parking = coordFor(mark);
      const c = camera.roadPoint(parking + carAnchor(parking));
      return { station: parking, x: c.x - clearance, y: c.y - clearance,
        w: 2 * clearance, h: 2 * clearance };
    });
    for (const n of textNodes) {
      const e = n.element;
      const scale = parseFloat(e.style.scale) || 1;
      const h = e.offsetHeight * scale;
      const top = n.mount.y + e.offsetTop + (e.style.bottom ? e.offsetHeight - h : 0);
      reservations.push({ station: n.station, x: n.mount.x + n.left - 4, y: top - 4,
        w: n.width * scale + 8, h: h + 8 });
    }
    for (const n of nodes.filter(n => n.image)) {
      // These mounts already reserve distinct title/photograph lanes.
      if (chapters.some(m=>m.page===n.item.page)) continue;
      const w = n.width, h = n.element.offsetHeight;
      const x = n.mount.x + n.left, y = n.mount.y + n.element.offsetTop;
      const nearby = reservations.filter(r => Math.abs(r.station - n.station) < W * 2.4 &&
        r.x + r.w > x - W * 0.55 && r.x < x + w + W * 0.55 &&
        r.y + r.h > y - H * 0.32 && r.y < y + h + H * 0.32);
      const overlap = (dx, dy) => nearby.reduce((total, r) => {
        const width = Math.max(0, Math.min(x + dx + w, r.x + r.w) - Math.max(x + dx, r.x));
        const height = Math.max(0, Math.min(y + dy + h, r.y + r.h) - Math.max(y + dy, r.y));
        return total + width * height / Math.min(r.w * r.h, w * h);
      }, 0);
      const atStop = n.station - W * (small ? .045 : .15);
      const screenX = n.left - atStop;
      const isHero = n.item.index === 0 && Math.abs(n.left - n.station) < W * .66;
      const padding = W * (small ? .036 : .048);
      const minX = padding - screenX, maxX = W - padding - screenX - w;
      const top = n.element.offsetTop;
      const minY = H * .075 - top, maxY = H * .93 - top - h;
      const safeX = v => isHero && minX <= maxX ? clamp(v,minX,maxX) : v;
      const safeY = v => isHero && minY <= maxY ? clamp(v,minY,maxY) : v;
      let moveX=safeX(0), moveY=safeY(0);
      const scoreMount = (dx,dy) => {
        const crop = Math.max(0, H * .065 - top - dy, top + dy + h - H * .945) / h;
        return 6 * overlap(dx,dy) + Math.hypot(dx/W,dy/H) + crop*2;
      };
      let best = scoreMount(moveX,moveY);
      if (!best) continue;
      const xs = [0], ys = [0];
      for (const r of nearby) {
        xs.push(r.x - x - w - 2, r.x + r.w - x + 2);
        ys.push(r.y - y - h - 2, r.y + r.h - y + 2);
      }
      for (const xCandidate of xs) for (const yCandidate of ys) {
        const dx=safeX(xCandidate), dy=safeY(yCandidate);
        if (Math.abs(dx) > W * 0.55 || Math.abs(dy) > H * 0.32) continue;
        const cost = scoreMount(dx,dy);
        if (cost < best) { best = cost; moveX = dx; moveY = dy; }
      }
      n.element.style.translate = (n.mount.x + moveX) + "px " + (n.mount.y + moveY) + "px";
      n.inkSample.x += moveX;
      n.inkSample.y += moveY;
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
        if(data){
          const [x0,y0,x1,y1]=data.box;
          const aspect=(x1-x0)/(y1-y0);
          x=small?margin:W*.535;
          y=H*(small?.412:.25);
          power=Math.min(W*(small?.85:.385),H*(small?.29:.48)*aspect);
          element.style.height=(power/aspect)+"px";
        }else if(item.style==="act"){
          y=H*(small?.195: act.page===8||act.page===24 ? .142 : .23);
          power=W*(small?.85:.425);
        }else{
          const print=nodes.find(n=>n.item.page===item.page&&n.image);
          const box=print.data.box, aspect=(box[2]-box[0])/(box[3]-box[1]);
          y=small?H*.412+Math.min(W*.85/aspect,H*.29)+Math.max(14,H*.033):H*.56;
          power=W*(small?.84:.345);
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
        const [x0, y0, x1, y1] = data.box,
          aspect = (x1 - x0) / (y1 - y0);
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
    placePrints();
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
  const plates = $("#finish-plates");
  const transport = plates.querySelector(".film-transport");
  const printCaption = plates.querySelector("figcaption");
  const prints = [...transport.children];
  let finishBeat = -1, reelPaused = false, pauseAt = null;
  const finishDuration = 14200;
  function showFinishPrints() {
    if (limit - cam < W * 3) {
      for (const img of prints) {
        if (!img.hasAttribute("src")) {
          img.src = img.dataset.plate;
          img.decode().catch(() => {});
        }
      }
    }
    plates.hidden = pullback <= 0.045;
    if (plates.hidden) return;
    plates.style.opacity = smooth(clamp((pullback - 0.045) / 0.105, 0, 1));
    const move = 1-smooth(clamp((pullback-.16)/.68,0,1));
    plates.style.setProperty("--reel-offset",small?"0%":(-31*move)+"%");
    plates.style.setProperty("--reel-scale",String(1+(small?.025:.18)*move));
    // Six editorial beats, not a browse grid. Stagger the final podium so
    // it arrives as the map finishes its pullback, then hold it indefinitely.
    const travel = clamp((pullback - .105) / .79, 0, 1) * (prints.length - 1);
    const index = Math.floor(travel), local=travel-index;
    const blend = index >= prints.length-1 ? 0 : smooth(clamp((local-.60)/.40,0,1));
    for(let i=0;i<prints.length;i++){
      const w = i===index ? 1-blend : i===index+1 ? blend : 0;
      prints[i].style.opacity = String(w);
      prints[i].style.visibility = w ? "visible" : "hidden";
    }
    const beat=blend>.52?index+1:index;
    if(beat!==finishBeat){
      finishBeat=beat;
      printCaption.firstElementChild.textContent=prints[beat].dataset.memory;
      printCaption.lastElementChild.textContent=beat===5?"British Grand Prix":"0"+(beat+1)+" / 06";
    }
    printCaption.style.opacity = smooth(clamp((pullback-.08)/.14,0,1));
  }
  function setShot(time, anchor) {
    const atFlag = cam >= limit - 2 && (reelVisit || finished || frontier > 0.995);
    if (atFlag) {
      if (arrivalTime === null) {
        arrivalTime = time;
        arrivalZoom = pullback;
      }
      const clock = reelPaused && pauseAt !== null ? pauseAt : time;
      const elapsed = clamp((clock - arrivalTime - 160) / finishDuration, 0, 1);
      pullback = motion.matches ? 1 : mix(arrivalZoom, 1, elapsed);
    } else {
      arrivalTime = null;
      clearReelPause();
      pullback = motion.matches
        ? 0
        : Math.min(pullback, smooth(clamp(1 - (limit - cam) / (W * 0.84), 0, 1)));
    }
    shot = camera.frame(cam + anchor, anchor, smooth(pullback));
    return atFlag && pullback < 1 && !reelPaused;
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
  function paintPaper() {
    const runIn = smooth(clamp(1 - (limit - cam) / (W * 0.93), 0, 1));
    if (runIn || pullback) {
      const field = score.fields.at(-1);
      const tone = 0.17 * runIn + 0.83 * smooth(pullback);
      const base = parseInt(field.paper.slice(1), 16);
      const red = [174, 18, 34];
      const rgb = red.map((channel, i) => Math.round(mix((base >> (16 - 8 * i)) & 255, channel, tone)));
      view.style.background = `rgb(${rgb.join(",")})`;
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
    }
    else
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
      track.fillText("Hamilton Straight", p.x + 8, p.y - 12);
    }
    track.globalAlpha = 1;
  }
  function clearReelPause() {
    if(!reelPaused) return;
    reelPaused=false; pauseAt=null;
    $("#reel-pause").textContent="Pause reel";
    $("#reel-pause").setAttribute("aria-pressed","false");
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
    const chapterLabel=showChapter();
    const inkAt = paintPaper();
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
    if(chapterMark) view.style.setProperty("--section-paper",mastPaper.paper);
    const rightInk = pullback
      ? field.ink
      : inkAt(W * 0.93, H * 0.04).ink;
    if (rightInk !== mastInk) {
      mastInk = rightInk;
      mast.style.setProperty("--mast-ink", rightInk);
    }
    const sceneAlpha = 1 - smooth(clamp(pullback / 0.62, 0, 1));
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
    for (const { el, x, src } of impressions) {
      const distance = Math.abs(pixel(x) - cam);
      el.style.visibility = distance < W * 2.1 ? "" : "hidden";
      if (distance < W * 2.1) {
        if (!el.hasAttribute("src")) el.src = src;
      } else if (distance > W * 4 && el.hasAttribute("src"))
        el.removeAttribute("src");
    }
    nodes.forEach((n) => {
      const nearby =
        n.left + n.width > visibleLeft &&
        n.left < visibleRight &&
        sceneAlpha > 0.001;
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
          const arc=cam + W*(small?.045:.15)-n.station;
          const phase = motion.matches ? 1 : isAct
            ? clamp((arc+W*.55)/(W*.55),0,1)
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
    drawVehicle(anchor);
    showFinishPrints();
    current = currentMark();
    const where = pullback > .80 ? "Silverstone · British Grand Prix" : reelVisit ? "Season in review" :
      cam < W * 0.54 ? "Personal edition" : chapterLabel ? chapterLabel + " / " + current.name : current.name;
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
    $("#reel-pause").hidden = pullback < .11 || pullback >= .999 || motion.matches;
    caption.hidden = pullback < 0.55;
    caption.style.opacity = String(smooth(clamp((pullback - 0.55) / 0.45, 0, 1)));
    view.classList.toggle("lap-revealed", pullback > 0.85);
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
    if (goingTo !== null || animatingFinish || followingInput) requestPaint();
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
    return page.images.map(photo => ({
      src: photo.src, alt: photo.alt || page.title,
      source: "spreads.html#p" + page.n, credit: "Original page " + page.n,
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
  function turnPage(element, inward) {
    if (motion.matches || !element.animate) return;
    element.getAnimations().forEach(a => { if (a.id==="edition-page-turn") a.cancel(); });
    const anim = element.animate([
      { opacity:.54, translate:inward ? "0 12px" : "0 -8px" },
      { opacity:1, translate:"0 0" },
    ],{ duration:390, easing:"cubic-bezier(.22,.65,.23,1)" });
    anim.id="edition-page-turn";
  }
  function exitToCollection(hash = "#collection") {
    stop();
    suspend();
    navigate(hash);
    turnPage(library,true);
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
  function readLocation(keepFocus = false) {
    if (rest.open) rest.close();
    if (detail.open) detail.close();
    activeHash = collectionAlias(location.hash);
    const fromCollection=mode==="collection";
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
      clearReelPause();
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
      if(fromCollection) turnPage(view,false);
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
    if(b.id==="reel-pause" && arrivalTime!==null){
      if(reelPaused){
        arrivalTime += performance.now()-pauseAt;
        clearReelPause(); requestPaint();
      }else{
        reelPaused=true; pauseAt=performance.now();
        b.textContent="Resume reel"; b.setAttribute("aria-pressed","true");
      }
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
