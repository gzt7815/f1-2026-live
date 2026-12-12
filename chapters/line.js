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
  const chapters = score.marks.filter(m => [8, 17, 24, 33].includes(m.page));
  // Four different moves through one world. Widths are measured in viewport
  // lengths; rates and headings are functions of distance, never elapsed time.
  const chapterShots = {
    8:  { name: "lift",    lead: [1.02, 1.00], peak: .62, bank: .020,
      zoom: [.105, .145], slide: -.075, crane: -.108, paper: .92, fold: [.12, .88] },
    17: { name: "widen",   lead: [1.24, 1.12], peak: .51, bank: -.055,
      zoom: [.370, .217], slide: -.105, crane: .085, deskCrane: .052, paper: -1.43, fold: [.10, .88] },
    24: { name: "traverse",lead: [1.09, 1.06], peak: .58, bank: .067,
      zoom: [.105, .136], slide: -.155, crane: -.045, paper: .47, fold: [.12, .85] },
    33: { name: "settle",  lead: [1.08, 1.08], peak: .46, bank: -.024,
      zoom: [.121, .140], slide: .126, crane: -.055, paper: 2.45, fold: [.11, .86] },
  };
  function chapterHandoff() {
    if (openingVisit || cam < origin || pullback || motion.matches) return null;
    const device = small ? 1 : 0;
    for (const chapter of chapters) {
      const cue = chapterShots[chapter.page], station = coordFor(chapter);
      const width = W * cue.lead[device];
      const t = (cam - station + width) / width;
      if (t <= 0 || t >= 1) continue;
      const envelope = (u, peak) => u < peak ? smooth(u / peak) : smooth((1 - u) / (1 - peak));
      const lens = envelope(t, cue.peak);
      // The dolly starts turning before the folio catches up; all channels
      // share a zero slope at both ends, so pausing or reversing is seamless.
      const lead = envelope(t, Math.max(.23, cue.peak - .16));
      const settle = envelope(t, Math.min(.76, cue.peak + .16));
      const tone = smooth(clamp((t - cue.fold[0]) / (cue.fold[1] - cue.fold[0]), 0, 1));
      const mobileTilt = small ? .64 : 1;
      return {
        chapter, angle: cue.paper, tone,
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
  // Park each photograph in an unused slot on the same continuous canvas.
  // All mounts share one affine projection: disjoint world rectangles remain
  // disjoint at every scroll position, including where the route doubles back.
  function placePrints() {
    const padX=W*(small?.041:.046), padY=H*.088, floor=H*.905;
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
      return {park,x:m.x+park,y:m.y,shift:Math.abs(station-preferred)/W};
    };
    const ordered=[...shots].sort((a,b)=>(isAct(b)-isAct(a))||(isLead(b)-isLead(a))||a.item.x-b.item.x);
    for (const n of ordered) {
      const e=n.element,photo=n.image;
      const [a,b,c,d]=n.data.box;
      const aspect=(c-a)/(d-b);
      const lead=isLead(n), act=isAct(n), portrait=aspect<1.0;
      const baseX=n.mount.x+n.left, baseY=n.mount.y+e.offsetTop;
      const desired=lead?n.station:pixel(n.item.x);
      const xCap=small?.91:act?.58:lead?.64:.54;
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
          const [x0,y0,x1,y1]=data.box,aspect=(x1-x0)/(y1-y0);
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
  const finishMemory = $("#finish-memory");
  const memoryShots = [...finishMemory.querySelectorAll("img")];
  // All memories are deposited on the same stock behind the car. In the
  // middle the intervals contract gently, then the podium has room to settle.
  const memoryScore = [
    {t: .00, x:  2.2, y: -3.0, tilt: -.007, alpha: .64},
    {t: .15, x: -1.2, y: -4.1, tilt:  .004, alpha: .61},
    {t: .27, x:  3.0, y: -2.2, tilt: -.004, alpha: .61},
    {t: .38, x: -3.0, y: -4.2, tilt:  .003, alpha: .63},
    {t: .48, x:  1.3, y: -2.6, tilt: -.005, alpha: .59},
    {t: .57, x:  2.7, y: -3.6, tilt:  .006, alpha: .62},
    {t: .67, x:  2.0, y: -1.8, tilt:  .000, alpha: .60},
  ];
  const finishDuration = 8100;
  let memoryRequested = 0;
  let printed = new Set();

  function requestFinishMemories() {
    const mode = motion.matches ? 1 : 2;
    if (memoryRequested >= mode) return;
    memoryRequested = mode;
    const quality = Math.min(W, H * 1.8) * devicePixelRatio > 1450 ? "full" : "compact";
    const load = img => {
      if (img.hasAttribute("src")) return;
      img.src = img.dataset[quality];
      img.decode().then(requestPaint, () => {});
    };
    if (mode === 1) load(memoryShots.at(-1));
    else memoryShots.forEach(load);
  }

  function paintFinishMemories() {
    if (reelVisit || cam > limit - W * 4.5) requestFinishMemories();
    const p = pullback;
    const allowed = p > 0 && (reelVisit || finished || frontier > .995);
    const index = memoryScore.findLastIndex(shot => shot.t <= p);
    const take = Math.max(0, index);
    const blend = take === 0 ? 1 : smooth(clamp((p - memoryScore[take].t) / .059, 0, 1));
    const envelope = smooth(clamp(p / .099, 0, 1));
    const leave = smooth(clamp((p - .705) / .295, 0, 1));
    const retained = .23;
    const layers = new Map();
    if (allowed) {
      if (take > 0 && blend < .999 && loaded(memoryShots[take-1])) layers.set(take-1, 1-blend);
      if (loaded(memoryShots[take])) layers.set(take, !layers.size ? 1 : blend);
      else if (layers.size) layers.set(take-1, 1);
      else {
        // No flash to a blank panel on a slow connection. Retain the most
        // recent decoded plate; if none loaded, continue to the map normally.
        for (let i=take-1; i>=0; i--) if (loaded(memoryShots[i])) {
          layers.set(i, 1);
          break;
        }
      }
    }
    for (const i of printed) if (!layers.has(i)) memoryShots[i].style.opacity = "0";
    for (const [i, weight] of layers) {
      const shot = memoryScore[i], img = memoryShots[i];
      const next = memoryScore[i+1]?.t ?? 1;
      const t = motion.matches ? 1 : clamp((p-shot.t)/(next-shot.t+.045),0,1);
      const drift = smooth(t);
      const x = shot.x + (2 * (i % 2) - 1) * drift * .9;
      const y = shot.y - drift * 1.5;
      const k = 1.013 + .034 * drift;
      const ending = i === memoryShots.length - 1;
      const tone = (ending ? mix(shot.alpha,retained,leave) : shot.alpha * (1-leave)) * envelope;
      img.style.opacity = String(tone * weight);
      img.style.transform = `translate3d(${-50 + x}%,${-50 + y}%,0) scale(${k}) rotate(${shot.tilt}rad)`;
    }
    printed = new Set(layers.keys());
    finishMemory.hidden = !allowed || !layers.size;
    if (!finishMemory.hidden) finishMemory.dataset.shot = memoryShots[[...layers.keys()].at(-1)].dataset.shot;
    else delete finishMemory.dataset.shot;
    view.classList.toggle("finish-memory-live", allowed);
  }

  function setShot(time, anchor) {
    const atFlag = cam >= limit - 2 && (reelVisit || finished || frontier > 0.995);
    if (atFlag) {
      if (arrivalTime === null) {
        arrivalTime = time;
        arrivalZoom = pullback;
      }
      const elapsed = clamp((time - arrivalTime - 260) / finishDuration, 0, 1);
      pullback = motion.matches ? 1 : mix(arrivalZoom, 1, elapsed);
    } else {
      arrivalTime = null;
      pullback = motion.matches
        ? 0
        : Math.min(pullback, smooth(clamp(1 - (limit - cam) / (W * 0.84), 0, 1)));
    }
    // Hold the car at the finish for the first memories. Only then draw
    // back from the same camera, easing out smoothly into the whole circuit.
    const reveal = clamp((pullback - .245) / .755, 0, 1);
    const optic = smooth(reveal);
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
      pullback,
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
  function paintPaper() {
    const handoff=chapterHandoff();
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
      const tone = smooth(clamp((pullback - .69) / .31, 0, 1));
      const lift = smooth(clamp(pullback / .18, 0, 1));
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

    const rightInk = pullback
      ? field.ink
      : inkAt(W * 0.93, H * 0.04).ink;
    if (rightInk !== mastInk) {
      mastInk = rightInk;
      mast.style.setProperty("--mast-ink", rightInk);
    }
    paintFinishMemories();
    const sceneAlpha = 1 - smooth(clamp(pullback / .16, 0, 1));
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
    const where = pullback > .80 ? "Silverstone · British Grand Prix" : reelVisit ? "The final camera" :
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
    caption.hidden = pullback < 0.77;
    caption.style.opacity = String(smooth(clamp((pullback - 0.77) / 0.23, 0, 1)));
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
