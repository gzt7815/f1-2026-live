/* The film and its closing diagram share one arc-length-parametrised centreline.
 * Screen y increases downwards. The data runs clockwise from Hamilton Straight. */
window.createLapCamera = function ({
  width: w,
  height: h,
  gate,
  finish,
  dock,
  entryY,
  carAnchor,
  reduced,
}) {
  const lap = window.SilverstoneLap,
    unit = (finish - gate) / lap.length;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (t) => t * t * (3 - 2 * t);
  const mobile = w < 650;
  const finalAngle = 0.44,
    fc = Math.cos(finalAngle),
    fs = Math.sin(finalAngle);
  const map = lap.points.map((p) => ({
    x: fc * p.x - fs * p.y,
    y: fs * p.x + fc * p.y,
  }));
  const xs = map.map((p) => p.x),
    ys = map.map((p) => p.y);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  const plot = mobile
    ? { x: 0.50 * w, y: 0.421 * h, w: 0.83 * w, h: 0.49 * h }
    : { x: 0.53 * w, y: 0.445 * h, w: 0.75 * w, h: 0.64 * h };
  const fit = Math.min(plot.w / (x1 - x0), plot.h / (y1 - y0));
  const gateScreen = {
    x: plot.x - ((x0 + x1) * fit) / 2,
    y: plot.y - ((y0 + y1) * fit) / 2,
  };
  const entryHeight = entryY(gate);
  function world(d) {
    if (d < gate) return { x: d - gate, y: entryY(d) - entryHeight };
    if (d > finish) return { x: d - finish, y: 0 };
    const p = lap.point((d - gate) / unit);
    return { x: p.x * unit, y: p.y * unit };
  }
  const stations = lap.distances.map((d) => gate + d * unit);
  const vertices = lap.points.map((p) => ({ x: p.x * unit, y: p.y * unit }));
  // The close-up is a fixed-orientation world. Each spread is placed once on
  // its station; all visible ink and photographs travel with this single eye.
  // A short, symmetric look around the car rounds the camera's corner entry
  // without introducing a time-dependent lag when the reader reverses.
  function pose(distance, anchor) {
    const car = world(distance);
    if (distance <= gate) {
      return { x: car.x - anchor, y: car.y - entryY(distance) };
    }
    const metres = (distance - gate) / unit;
    const heading = lap.heading(metres, 34);
    const reach = reduced
      ? 0
      : Math.max(
          0,
          Math.min(w * 0.2, unit * 28, distance - gate, finish - distance),
        );
    const before = world(distance - reach),
      after = world(distance + reach);
    const x = (before.x + 2 * car.x + after.x) / 4;
    const y = (before.y + 2 * car.y + after.y) / 4;
    const join = ease(clamp((distance - gate) / (w * 0.78), 0, 1));
    return {
      x: x - mix(anchor, w * (0.48 - 0.12 * Math.cos(heading)), join),
      y: y - mix(entryHeight, h * (0.5 - 0.11 * Math.sin(heading)), join),
    };
  }
  function directionAt(station) {
    return lap.heading(clamp((station - gate) / unit, 0, lap.length), 34);
  }
  function mount(station) {
    const margin = w * (mobile ? 0.045 : 0.15);
    const scroll = Math.max(0, station - margin);
    const anchor = carAnchor(scroll);
    const eye = pose(scroll + anchor, anchor);
    return { x: eye.x - scroll, y: eye.y };
  }
  function frame(distance, anchor, reveal, lens) {
    const eye = pose(distance, anchor);
    const angle = finalAngle * reveal + (lens?.bank||0),
      c = Math.cos(angle),
      s = Math.sin(angle);
    const zoom = Math.exp(Math.log(fit / unit) * reveal) * (lens?.zoom||1);
    const car = world(distance);
    const ax = mix(car.x - eye.x, gateScreen.x, reveal) + (lens?.dx||0);
    const ay = mix(car.y - eye.y, gateScreen.y, reveal) + (lens?.dy||0);
    const tx = ax - zoom * (c * car.x - s * car.y),
      ty = ay - zoom * (s * car.x + c * car.y);
    const cssMatrix = `matrix(${c * zoom},${s * zoom},${-s * zoom},${c * zoom},${tx},${ty})`;
    function project(p) {
      return {
        x: tx + zoom * (c * p.x - s * p.y),
        y: ty + zoom * (s * p.x + c * p.y),
      };
    }
    const at = (d) => project(world(d));
    function bearing(d) {
      const a = at(d - 1),
        b = at(d + 1);
      return Math.atan2(b.y - a.y, b.x - a.x);
    }
    // Stroke the same projected vertices in close-up and in the final pullback.
    function path(ctx, from, to) {
      if (to <= from) return;
      let p = at(from);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      if (from < gate) {
        for (let d = from + 12; d < Math.min(gate, to); d += 12) {
          p = at(d);
          ctx.lineTo(p.x, p.y);
        }
      }
      let lo = 0, hi = stations.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (stations[mid] <= from) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < stations.length && stations[i] < to; i++) {
        p = project(vertices[i]);
        ctx.lineTo(p.x, p.y);
      }
      p = at(to);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    return {
      distance,
      reveal,
      zoom,
      ax,
      ay,
      at,
      bearing,
      path,
      cssMatrix,
      project,
    };
  }
  // Find the inside of each substantial bend from the change in heading.
  // Sampling equal arc lengths keeps the paint independent of survey vertex density.
  const bends = [];
  for (let metres = 32; metres < lap.length - 32; metres += 4) {
    const a = lap.heading(metres - 15, 13);
    const b = lap.heading(metres + 15, 13);
    const delta = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    if (Math.abs(delta) > 0.26) bends.push({ metres, delta });
  }
  const apexes = [];
  for (const bend of bends.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))) {
    if (apexes.some(p => Math.abs(p.metres - bend.metres) < 92)) continue;
    apexes.push(bend);
  }
  const kerbs = apexes.map(({ metres, delta }) => {
    const half = clamp(15 + Math.abs(delta) * 15, 19, 38);
    return {
      start: gate + (metres - half) * unit,
      end: gate + (metres + half) * unit,
      blocks: Math.round(half / 3.7),
      side: Math.sign(delta),
    };
  });
  return { frame, mount, directionAt, roadPoint: world, gate, finish, dock, kerbs };
};
