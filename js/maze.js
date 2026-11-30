/* Maze generation (growing tree) and canvas rendering.
 * Works in the browser (window.GR_MAZE) and in Node (module.exports) for tests. */
(function (root) {
const api = (function () {
  // Wall bits
  const N = 1, E = 2, S = 4, W = 8;
  const DIRS = [
    { bit: N, dx: 0, dy: -1, opp: S },
    { bit: E, dx: 1, dy: 0, opp: W },
    { bit: S, dx: 0, dy: 1, opp: N },
    { bit: W, dx: -1, dy: 0, opp: E }
  ];

  const key = (x, y) => y * 100000 + x;

  // Breadth-first search over open passages. Returns distance and parent maps.
  function bfs(cells, w, h, from) {
    const dist = cells.map((r) => r.map(() => -1));
    const parent = new Map();
    dist[from.y][from.x] = 0;
    const q = [[from.x, from.y]];
    for (let qi = 0; qi < q.length; qi++) {
      const [x, y] = q[qi];
      for (const d of DIRS) {
        if (cells[y][x] & d.bit) continue;
        const nx = x + d.dx, ny = y + d.dy;
        if (dist[ny][nx] !== -1) continue;
        dist[ny][nx] = dist[y][x] + 1;
        parent.set(key(nx, ny), { x, y });
        q.push([nx, ny]);
      }
    }
    return { dist, parent };
  }

  // Cells from `root` to (x, y) using a BFS parent map (root first).
  function pathTo(parent, root, x, y) {
    const out = [{ x, y }];
    while (x !== root.x || y !== root.y) {
      const p = parent.get(key(x, y));
      x = p.x; y = p.y;
      out.push({ x, y });
    }
    return out.reverse();
  }

  // Random start on one edge, exit on the opposite edge.
  function pickEnds(cells, w, h, rnd) {
    const horizontal = rnd() < 0.5; // left<->right, otherwise top<->bottom
    const flip = rnd() < 0.5;
    const edge = (side) => {
      const out = [];
      if (horizontal) for (let y = 0; y < h; y++) out.push({ x: side ? w - 1 : 0, y });
      else for (let x = 0; x < w; x++) out.push({ x, y: side ? h - 1 : 0 });
      return out;
    };
    const startEdge = edge(flip ? 1 : 0), exitEdge = edge(flip ? 0 : 1);
    const start = startEdge[Math.floor(rnd() * startEdge.length)];
    // Exit: a random pick among the quarter of opposite-edge cells farthest from
    // the start, so the route stays long however the ends land.
    const { dist } = bfs(cells, w, h, start);
    const ranked = exitEdge.slice().sort((a, b) => dist[b.y][b.x] - dist[a.y][a.x]);
    const top = ranked.slice(0, Math.max(1, Math.ceil(ranked.length / 4)));
    const exit = top[Math.floor(rnd() * top.length)];
    return { start, exit, side: horizontal ? (flip ? "right-left" : "left-right") : (flip ? "bottom-top" : "top-bottom") };
  }

  // Open exactly one extra wall so there are exactly two routes from start to exit.
  // The second route is chosen to be about as long as the first (never much shorter)
  // and to share as little of it as possible, so the maze stays just as hard.
  function addSecondRoute(cells, w, h, start, exit, rnd) {
    const fromS = bfs(cells, w, h, start), fromE = bfs(cells, w, h, exit);
    const main = pathTo(fromS.parent, start, exit.x, exit.y);
    const L = main.length - 1;
    const onMain = new Set(main.map((c) => key(c.x, c.y)));
    const cands = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      for (const d of [DIRS[1], DIRS[2]]) { // E and S: each interior wall once
        const nx = x + d.dx, ny = y + d.dy;
        if (nx >= w || ny >= h || !(cells[y][x] & d.bit)) continue;
        for (const [a, b] of [[{ x, y }, { x: nx, y: ny }], [{ x: nx, y: ny }, { x, y }]]) {
          const L2 = fromS.dist[a.y][a.x] + 1 + fromE.dist[b.y][b.x];
          if (L2 < 0.9 * L || L2 > 1.15 * L) continue;
          const first = pathTo(fromS.parent, start, a.x, a.y);
          const second = pathTo(fromE.parent, exit, b.x, b.y);
          const firstSet = new Set(first.map((c) => key(c.x, c.y)));
          if (second.some((c) => firstSet.has(key(c.x, c.y)))) continue; // not a simple route
          const route = first.concat(second.reverse());
          const shared = route.filter((c) => onMain.has(key(c.x, c.y))).length;
          cands.push({ a, b, d, route, L2, score: shared / main.length + Math.abs(L2 / L - 1) });
        }
      }
    }
    if (!cands.length) return { routes: [main] };
    cands.sort((p, q) => p.score - q.score);
    const pick = cands[Math.floor(rnd() * Math.min(5, cands.length))];
    // Open the wall between a and b.
    const dir = DIRS.find((k) => k.dx === pick.b.x - pick.a.x && k.dy === pick.b.y - pick.a.y);
    cells[pick.a.y][pick.a.x] &= ~dir.bit;
    cells[pick.b.y][pick.b.x] &= ~dir.opp;
    return { routes: [main, pick.route] };
  }

  // A one-cell dead end hanging off a junction is spotted and dismissed at a glance.
  // Re-hang it on a neighbouring dead end instead: that decoy gets one cell longer and
  // the junction disappears. Moving a leaf keeps the maze a tree.
  function mergeStubs(cells, w, h, rnd) {
    const open = (x, y) => DIRS.filter((d) => !(cells[y][x] & d.bit));
    const order = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) order.push([x, y, rnd()]);
    order.sort((a, b) => a[2] - b[2]);
    for (const [x, y] of order) {
      const o = open(x, y);
      if (o.length !== 1) continue;
      const p = o[0], px = x + p.dx, py = y + p.dy;
      if (open(px, py).length < 3) continue; // only stubs right off a junction
      const targets = DIRS.filter((d) => {
        const nx = x + d.dx, ny = y + d.dy;
        return d !== p && nx >= 0 && ny >= 0 && nx < w && ny < h && open(nx, ny).length === 1;
      });
      if (!targets.length) continue;
      const d = targets[Math.floor(rnd() * targets.length)];
      cells[y][x] |= p.bit; cells[py][px] |= p.opp;
      cells[y][x] &= ~d.bit; cells[y + d.dy][x + d.dx] &= ~d.opp;
    }
  }

  // How hard the route is to spot by eye (higher = less obvious):
  //   winding   route length / straight-line (Manhattan) distance between the ends
  //   deep      decoy branches off the routes at least 6 cells deep
  //   lures     decoys that lead 4+ cells closer to the exit before dead-ending
  //   stubs     share of decoys only 1-2 cells deep (dismissed at a glance)
  //   straight  share of cells that are a straight corridor piece
  function deception(m) {
    const { w, h, cells, exit } = m;
    const onRoute = new Set();
    m.routes.forEach((r) => r.forEach((c) => onRoute.add(key(c.x, c.y))));
    const manh = Math.abs(m.start.x - exit.x) + Math.abs(m.start.y - exit.y) || 1;
    const toExit = (x, y) => Math.abs(x - exit.x) + Math.abs(y - exit.y);
    let branches = 0, deep = 0, lures = 0, stubs = 0, straight = 0;
    m.routes.forEach((r) => r.forEach((c) => {
      for (const d of DIRS) {
        if (cells[c.y][c.x] & d.bit) continue;
        const nx = c.x + d.dx, ny = c.y + d.dy;
        if (onRoute.has(key(nx, ny))) continue;
        branches++;
        let depth = 0, closest = Infinity;
        const stack = [[nx, ny, c.x, c.y, 1]];
        while (stack.length) {
          const [x, y, px, py, k] = stack.pop();
          depth = Math.max(depth, k);
          closest = Math.min(closest, toExit(x, y));
          for (const e of DIRS) {
            if (cells[y][x] & e.bit) continue;
            const qx = x + e.dx, qy = y + e.dy;
            if ((qx === px && qy === py) || onRoute.has(key(qx, qy))) continue;
            stack.push([qx, qy, x, y, k + 1]);
          }
        }
        if (depth >= 6) deep++;
        if (depth <= 2) stubs++;
        if (depth >= 4 && closest <= toExit(c.x, c.y) - 4) lures++;
      }
    }));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = cells[y][x];
      if (((c & (N | S)) === 0 && (c & (E | W)) === (E | W)) || ((c & (E | W)) === 0 && (c & (N | S)) === (N | S))) straight++;
    }
    const winding = (m.routes[0].length - 1) / manh;
    const stubShare = branches ? stubs / branches : 0, straightShare = straight / (w * h);
    return { winding, deep, lures, stubShare, straightShare,
      score: winding + 0.04 * deep + 0.04 * lures - 1.5 * stubShare - 2 * straightShare };
  }

  // Growing-tree generator. branching 0 = recursive backtracker (long corridors),
  // higher = more junctions and dead ends. The carver prefers to turn rather than run
  // straight, one-cell stubs are folded into longer decoys, and `candidates` mazes are
  // built and the least obvious one (by deception score) is kept.
  function generate(w, h, branching, rng, candidates) {
    const n = Math.max(1, candidates | 0 || 1);
    let best = null;
    for (let i = 0; i < n; i++) {
      const m = generateOne(w, h, branching, rng || Math.random);
      m.deception = deception(m);
      if (!best || m.deception.score > best.deception.score) best = m;
    }
    return best;
  }

  function generateOne(w, h, branching, rnd) {
    const cells = [];
    for (let y = 0; y < h; y++) {
      cells.push([]);
      for (let x = 0; x < w; x++) cells[y].push(N | E | S | W);
    }
    const seen = cells.map((r) => r.map(() => false));
    const came = cells.map((r) => r.map(() => null)); // direction the carver entered each cell
    const sx = Math.floor(rnd() * w), sy = Math.floor(rnd() * h);
    const active = [[sx, sy]];
    seen[sy][sx] = true;
    while (active.length) {
      const idx = rnd() < branching ? Math.floor(rnd() * active.length) : active.length - 1;
      const [x, y] = active[idx];
      const options = DIRS.filter((d) => {
        const nx = x + d.dx, ny = y + d.dy;
        return nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[ny][nx];
      });
      if (!options.length) { active.splice(idx, 1); continue; }
      // keep turning: going straight on only when there is no other way
      const turns = options.length > 1 ? options.filter((k) => k !== came[y][x]) : options;
      const d = turns[Math.floor(rnd() * turns.length)];
      const nx = x + d.dx, ny = y + d.dy;
      came[ny][nx] = d;
      cells[y][x] &= ~d.bit;
      cells[ny][nx] &= ~d.opp;
      seen[ny][nx] = true;
      active.push([nx, ny]);
    }
    mergeStubs(cells, w, h, rnd);
    const { start, exit, side } = pickEnds(cells, w, h, rnd);
    const { routes } = addSecondRoute(cells, w, h, start, exit, rnd);
    const lengths = routes.map((r) => r.length - 1);
    return { w, h, cells, start, exit, side, routes, pathLength: Math.min(...lengths) };
  }

  // Which outer edge a boundary cell is on (prefers the edge facing away from `other`).
  function edgeOf(maze, cell, other) {
    const sides = [];
    if (cell.x === 0) sides.push("left");
    if (cell.x === maze.w - 1) sides.push("right");
    if (cell.y === 0) sides.push("top");
    if (cell.y === maze.h - 1) sides.push("bottom");
    if (sides.length <= 1) return sides[0] || "left";
    const away = { left: other.x - cell.x, right: cell.x - other.x, top: other.y - cell.y, bottom: cell.y - other.y };
    return sides.sort((a, b) => away[b] - away[a])[0];
  }

  // A label plate just outside the maze edge with an arrow pointing at the opening.
  function drawFlag(ctx, cx, cy, cs, side, text, color, ink, scale, dpr) {
    const dir = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[side];
    const fs = Math.min(26 * dpr, Math.max(15 * dpr, cs * 0.9)) * scale;
    ctx.font = Math.round(fs * 1.25) + "px VT323, Consolas, monospace";
    const tw = ctx.measureText(text).width + fs * 0.8, th = fs * 1.35;
    // arrow from the plate to the opening
    const ax = cx + dir[0] * cs * 0.55, ay = cy + dir[1] * cs * 0.55;
    const bx = cx + dir[0] * cs * 1.25, by = cy + dir[1] * cs * 1.25;
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = Math.max(2, cs * 0.14);
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ax, ay); ctx.stroke();
    const hx = -dir[0], hy = -dir[1], s = cs * 0.32;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - hx * s - hy * s, ay - hy * s - hx * s);
    ctx.lineTo(ax - hx * s + hy * s, ay - hy * s + hx * s);
    ctx.closePath(); ctx.fill();
    // plate, kept inside the canvas
    let px = bx + dir[0] * (tw / 2) - tw / 2, py = by + dir[1] * (th / 2) - th / 2;
    if (dir[0] === 0) py = by + (dir[1] > 0 ? 0 : -th);
    if (dir[1] === 0) px = bx + (dir[0] > 0 ? 0 : -tw);
    if (side === "left" || side === "right") { // vertical edges: stack the plate above/below if it would leave the screen
      if (px < 2) px = 2;
      if (px + tw > ctx.canvas.width - 2) px = ctx.canvas.width - 2 - tw;
    }
    py = Math.max(2, Math.min(ctx.canvas.height - th - 2, py));
    px = Math.max(2, Math.min(ctx.canvas.width - tw - 2, px));
    ctx.shadowColor = color; ctx.shadowBlur = 16 * dpr;
    ctx.fillRect(px, py, tw, th);
    ctx.shadowBlur = 0;
    ctx.fillStyle = ink;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text, px + tw / 2, py + th / 2 + 1);
  }

  function canMove(maze, x, y, dx, dy) {
    const d = DIRS.find((k) => k.dx === dx && k.dy === dy);
    return !(maze.cells[y][x] & d.bit);
  }

  function draw(canvas, maze, state, t) {
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const W_ = canvas.width, H_ = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W_, H_);
    // Leave about two cells of room around the maze for the IN / EXIT markers.
    const pad = 10 * dpr;
    const cs = Math.floor(Math.min((W_ - pad * 2) / (maze.w + 4), (H_ - pad * 2) / (maze.h + 4)));
    const ox = Math.floor((W_ - cs * maze.w) / 2);
    const oy = Math.floor((H_ - cs * maze.h) / 2);
    const frozen = state.frozen;
    // Route-error alert: walls flash red and fade back to green over ~1 s.
    const alert = Math.max(0, Math.min(1, state.alert || 0));
    const mix = (a, b) => Math.round(a + (b - a) * alert);
    const green = frozen ? "rgba(120,200,150,0.35)"
      : "rgb(" + mix(125, 255) + "," + mix(255, 60) + "," + mix(160, 45) + ")";

    // faint grid
    ctx.strokeStyle = "rgba(125,255,160,0.06)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= maze.w; i++) {
      ctx.beginPath(); ctx.moveTo(ox + i * cs, oy); ctx.lineTo(ox + i * cs, oy + cs * maze.h); ctx.stroke();
    }
    for (let i = 0; i <= maze.h; i++) {
      ctx.beginPath(); ctx.moveTo(ox, oy + i * cs); ctx.lineTo(ox + cs * maze.w, oy + i * cs); ctx.stroke();
    }

    // ---- EXIT: beacon rings, bright cell, an opening in the outer wall and a big
    // flag outside the maze pointing at it. Red while sealed, white-green when open.
    const sealed = state.exitSealed;
    const exitSide = edgeOf(maze, maze.exit, maze.start);
    const startSide = edgeOf(maze, maze.start, maze.exit);
    const ecx = ox + maze.exit.x * cs + cs / 2, ecy = oy + maze.exit.y * cs + cs / 2;
    const rgb = sealed ? "255,70,50" : "200,255,215";
    const pulse = 0.5 + 0.5 * Math.sin(t / 180);
    for (let k = 0; k < 3; k++) {            // radar rings rolling outward
      const ph = ((t / 1400) + k / 3) % 1;
      ctx.strokeStyle = "rgba(" + rgb + "," + (0.75 * (1 - ph)) + ")";
      ctx.lineWidth = Math.max(2, cs * 0.12);
      ctx.beginPath(); ctx.arc(ecx, ecy, cs * (0.6 + 5.5 * ph), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.shadowColor = "rgba(" + rgb + ",1)";
    ctx.shadowBlur = 24 * dpr;
    ctx.fillStyle = "rgba(" + rgb + "," + (0.55 + 0.4 * pulse) + ")";
    ctx.fillRect(ecx - cs / 2 + 1, ecy - cs / 2 + 1, cs - 2, cs - 2);
    ctx.shadowBlur = 0;
    drawFlag(ctx, ecx, ecy, cs, exitSide, sealed ? "LOCKED EXIT" : "EXIT", sealed ? "#ff5a40" : "#eaffef", sealed ? "#3a0a05" : "#06120b", 1 + 0.08 * pulse, dpr);
    // ---- IN: a calmer flag at the entrance
    const scx = ox + maze.start.x * cs + cs / 2, scy = oy + maze.start.y * cs + cs / 2;
    drawFlag(ctx, scx, scy, cs, startSide, "IN", "rgba(125,255,160,0.55)", "#06120b", 1, dpr);

    // trail
    if (state.trail.length > 1) {
      ctx.strokeStyle = frozen ? "rgba(255,180,80,0.25)" : "rgba(255,180,80,0.55)";
      ctx.lineWidth = Math.max(2, cs * 0.12);
      ctx.setLineDash([cs * 0.18, cs * 0.18]);
      ctx.lineCap = "round";
      ctx.beginPath();
      state.trail.forEach((p, i) => {
        const px = ox + p.x * cs + cs / 2, py = oy + p.y * cs + cs / 2;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // walls
    ctx.strokeStyle = green;
    ctx.lineWidth = Math.max(2, Math.round(cs * 0.09));
    ctx.lineCap = "square";
    ctx.shadowColor = frozen ? "transparent" : alert > 0 ? "rgba(255,60,45,0.9)" : "rgba(125,255,160,0.8)";
    ctx.shadowBlur = 8 * dpr;
    ctx.beginPath();
    for (let y = 0; y < maze.h; y++) {
      for (let x = 0; x < maze.w; x++) {
        const c = maze.cells[y][x];
        const x0 = ox + x * cs, y0 = oy + y * cs, x1 = x0 + cs, y1 = y0 + cs;
        // the outer wall has an opening at the entrance and the exit
        const open = (side) => (x === maze.exit.x && y === maze.exit.y && exitSide === side) || (x === maze.start.x && y === maze.start.y && startSide === side);
        if (c & N && !(y === 0 && open("top"))) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); }
        if (c & W && !(x === 0 && open("left"))) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); }
        if (y === maze.h - 1 && c & S && !open("bottom")) { ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); }
        if (x === maze.w - 1 && c & E && !open("right")) { ctx.moveTo(x1, y0); ctx.lineTo(x1, y1); }
      }
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // player blip
    const px = ox + state.pos.x * cs + cs / 2, py = oy + state.pos.y * cs + cs / 2;
    const r = cs * 0.28;
    ctx.fillStyle = frozen ? "rgba(255,180,80,0.5)" : "#ffb450";
    ctx.shadowColor = "rgba(255,180,80,0.9)";
    ctx.shadowBlur = frozen ? 0 : 14 * dpr;
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    if (!frozen) {
      ctx.strokeStyle = "rgba(255,180,80," + (0.6 * (1 - (t % 1200) / 1200)) + ")";
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath(); ctx.arc(px, py, r + cs * 0.5 * ((t % 1200) / 1200), 0, Math.PI * 2); ctx.stroke();
    }
  }

  return { generate, deception, canMove, draw, bfs, N, E, S, W, DIRS };
})();
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.GR_MAZE = api;
})(typeof window !== "undefined" ? window : globalThis);
