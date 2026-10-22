/*
 * Still-mock renderer for the two design directions. Draws a pitched,
 * 3D-looking campus (synthetic SAMPLE data, not LPU) into an <svg>.
 * Plan units are metres; z is up. Orthographic tilt + bearing.
 */
(function () {
  const SAMPLE = {
    // Footprints [x, y] in metres, y grows south (towards the viewer).
    buildings: [
      { id: '34', h: 22, pts: [[150, 120], [262, 120], [262, 150], [212, 150], [212, 196], [150, 196]] },
      { id: '33', h: 18, pts: [[40, 110], [112, 110], [112, 210], [40, 210]] },
      { id: '35', h: 26, pts: [[300, 92], [372, 92], [372, 168], [300, 168]] },
      { id: '32', h: 14, pts: [[40, 262], [128, 262], [128, 318], [40, 318]] },
      { id: '36', h: 16, pts: [[196, 262], [300, 262], [300, 300], [262, 300], [262, 338], [196, 338]] },
      { id: '37', h: 30, pts: [[330, 250], [392, 250], [392, 346], [330, 346]] },
      { id: '31', h: 12, pts: [[54, 380], [132, 380], [132, 430], [54, 430]] },
      { id: 'BH2', h: 34, pts: [[190, 392], [252, 392], [252, 470], [190, 470]] },
      { id: '38', h: 20, pts: [[300, 400], [380, 400], [380, 452], [300, 452]] },
      { id: '30', h: 10, pts: [[150, 20], [250, 20], [250, 64], [150, 64]] },
    ],
    lawns: [
      [[132, 214], [180, 214], [180, 246], [132, 246]],
      [[148, 350], [300, 350], [300, 378], [148, 378]],
      [[14, 330], [140, 330], [140, 366], [14, 366]],
    ],
    roads: [
      [[-60, 236], [460, 236]],
      [[136, -40], [136, 560]],
      [[-60, 372], [460, 372]],
    ],
    walks: [
      [[136, 214], [206, 214], [206, 196]],
      [[284, 236], [284, 160], [300, 160]],
      [[136, 300], [196, 300]],
    ],
    // You are here -> Block 34 main entrance (south face, west wing).
    route: [[92, 292], [136, 292], [136, 236], [180, 236], [180, 196]],
    routeUnchecked: 1, // last N segments are unverified (dashed)
    you: [92, 292],
    entrance: [180, 196],
  };

  function makeProjector({ pitch = 52, bearing = -16, scale = 1.6, cx = 200, cy = 200, ox = 195, oy = 330 }) {
    const p = (pitch * Math.PI) / 180;
    const b = (bearing * Math.PI) / 180;
    const cosP = Math.cos(p), sinP = Math.sin(p), cosB = Math.cos(b), sinB = Math.sin(b);
    const rot = ([x, y]) => {
      const dx = x - cx, dy = y - cy;
      return [dx * cosB - dy * sinB, dx * sinB + dy * cosB];
    };
    const project = ([x, y], z = 0) => {
      const [rx, ry] = rot([x, y]);
      return [ox + rx * scale, oy + (ry * cosP - z * sinP) * scale];
    };
    return { project, rot, depth: (pt) => rot(pt)[1] };
  }

  const pathOf = (pts) => 'M' + pts.map((q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' L') + ' Z';
  const lineOf = (pts) => 'M' + pts.map((q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' L');
  const el = (tag, attrs, parent) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const centroid = (pts) => [
    pts.reduce((s, q) => s + q[0], 0) / pts.length,
    pts.reduce((s, q) => s + q[1], 0) / pts.length,
  ];

  /**
   * theme: colours and options. Returns { plateAnchor(id) } screen points for overlays.
   */
  window.drawCampus = function (svg, theme, camera) {
    const W = 390, H = 844;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const { project, rot } = makeProjector(camera);
    const g = el('g', {}, svg);

    el('rect', { x: 0, y: 0, width: W, height: H, fill: theme.ground }, g);
    for (const lawn of SAMPLE.lawns) el('path', { d: pathOf(lawn.map((q) => project(q))), fill: theme.lawn }, g);
    if (theme.trees) {
      // Deterministic scatter of tree crowns on the lawns.
      let seed = 7;
      const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
      for (const lawn of SAMPLE.lawns) {
        const xs = lawn.map((q) => q[0]), ys = lawn.map((q) => q[1]);
        for (let i = 0; i < 9; i++) {
          const pt = [Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs)), Math.min(...ys) + rnd() * (Math.max(...ys) - Math.min(...ys))];
          const [sx, sy] = project(pt, 4);
          el('circle', { cx: sx, cy: sy, r: 4 + rnd() * 3, fill: theme.trees, opacity: 0.9 }, g);
        }
      }
    }
    for (const r of SAMPLE.roads) {
      const d = lineOf(r.map((q) => project(q)));
      if (theme.roadEdge) el('path', { d, stroke: theme.roadEdge, 'stroke-width': theme.roadWidth + 3, fill: 'none', 'stroke-linecap': 'round' }, g);
      el('path', { d, stroke: theme.road, 'stroke-width': theme.roadWidth, fill: 'none', 'stroke-linecap': 'round' }, g);
    }
    for (const w of SAMPLE.walks) el('path', { d: lineOf(w.map((q) => project(q))), stroke: theme.walk, 'stroke-width': 2.2, fill: 'none', 'stroke-dasharray': theme.walkDash || '' }, g);

    // Route on the ground, below buildings in front of it.
    const routeG = el('g', {}, g);
    const rpts = SAMPLE.route.map((q) => project(q));
    const solidEnd = rpts.length - SAMPLE.routeUnchecked;
    el('path', { d: lineOf(rpts), stroke: theme.routeCasing, 'stroke-width': 13, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, routeG);
    el('path', { d: lineOf(rpts.slice(0, solidEnd)), stroke: theme.route, 'stroke-width': 7, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, routeG);
    el('path', { d: lineOf(rpts.slice(solidEnd - 1)), stroke: theme.route, 'stroke-width': 7, fill: 'none', 'stroke-dasharray': '9 7' }, routeG);

    // Buildings back to front.
    const anchors = {};
    const sorted = [...SAMPLE.buildings].sort((a, b) => Math.max(...a.pts.map((q) => rot(q)[1])) - Math.max(...b.pts.map((q) => rot(q)[1])));
    for (const bld of sorted) {
      const sel = bld.id === theme.selected;
      const roofC = sel ? theme.selRoof : theme.roof;
      const wallL = sel ? theme.selWallLight : theme.wallLight;
      const wallD = sel ? theme.selWallDark : theme.wallDark;
      const n = bld.pts.length;
      const walls = [];
      for (let i = 0; i < n; i++) {
        const a = bld.pts[i], c = bld.pts[(i + 1) % n];
        const ra = rot(a), rc = rot(c);
        // Outward normal for a clockwise (screen) polygon.
        const nx = rc[1] - ra[1], ny = -(rc[0] - ra[0]);
        if (ny <= 0) continue; // faces away from the viewer
        const shade = nx < 0 ? wallL : wallD;
        walls.push({ d: pathOf([project(a), project(c), project(c, bld.h), project(a, bld.h)]), shade, depth: (ra[1] + rc[1]) / 2 });
      }
      walls.sort((x, y) => x.depth - y.depth);
      if (theme.shadow) {
        const sh = bld.pts.map((q) => project([q[0] + bld.h * 0.5, q[1] + bld.h * 0.25]));
        el('path', { d: pathOf(sh), fill: theme.shadow }, g);
      }
      for (const w of walls) el('path', { d: w.d, fill: w.shade, stroke: theme.edge, 'stroke-width': 0.8, 'stroke-linejoin': 'round' }, g);
      el('path', { d: pathOf(bld.pts.map((q) => project(q, bld.h))), fill: roofC, stroke: sel ? theme.selEdge : theme.edge, 'stroke-width': sel ? 2.2 : 0.8, 'stroke-linejoin': 'round' }, g);
      const c = centroid(bld.pts);
      anchors[bld.id] = project(c, bld.h);
    }

    // Entrance door marker and you-are-here, on top.
    const [ex, ey] = project(SAMPLE.entrance);
    el('circle', { cx: ex, cy: ey, r: 9, fill: theme.routeCasing }, g);
    el('path', { d: `M${ex - 3.5} ${ey + 4} V${ey - 4} H${ex + 3.5} V${ey + 4}`, stroke: theme.route, 'stroke-width': 2, fill: 'none' }, g);
    const [yx, yy] = project(SAMPLE.you);
    el('ellipse', { cx: yx, cy: yy, rx: 30, ry: 30 * Math.cos((camera.pitch * Math.PI) / 180), fill: theme.position, 'fill-opacity': 0.16, stroke: theme.position, 'stroke-width': 1.5 }, g);
    el('circle', { cx: yx, cy: yy, r: 8, fill: theme.position, stroke: '#ffffff', 'stroke-width': 3 }, g);

    return { anchors, entrance: [ex, ey], you: [yx, yy] };
  };
})();
