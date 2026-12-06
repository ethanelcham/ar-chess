// boardtrack.js - finds a real 8x8 chessboard (or printed checkerboard) in a camera frame
// and returns its pose. Uses OpenCV.js primitives (threshold, contours, solvePnP).
// The stock OpenCV.js builds don't include findChessboardCorners, so the grid finder here
// follows the same idea: find the square blobs, link touching corners, walk the lattice.
//
// detect(gray Mat, w, h) -> null | { corners: [[x,y]...] (lattice points, image px), rvec, tvec,
//   R (3x3 row-major), t [x,y,z] (metres, OpenCV camera frame), f, inner: count }

export function createBoardDetector(cv, opts = {}) {
  const SQ = opts.square || 0.05;          // metres per square (scale is arbitrary but consistent)
  const FOV = (opts.fovDeg || 65) * Math.PI / 180;
  const OFF = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const configs = [];
  for (const dark of [true, false]) for (const kind of ['otsu', 'adapt']) for (const er of [1, 2]) configs.push({ dark, kind, er });
  let lastCfg = 0;
  const bin = new cv.Mat(), tmp = new cv.Mat(), blur = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);

  function quadsFrom(gray, cfg) {
    const W = gray.cols, H = gray.rows;
    if (cfg.kind === 'otsu') cv.threshold(blur, bin, 0, 255, (cfg.dark ? cv.THRESH_BINARY_INV : cv.THRESH_BINARY) | cv.THRESH_OTSU);
    else {
      let bs = Math.max(15, Math.round(Math.min(W, H) / 6)) | 1;
      cv.adaptiveThreshold(blur, bin, 255, cv.ADAPTIVE_THRESH_MEAN_C, cfg.dark ? cv.THRESH_BINARY_INV : cv.THRESH_BINARY, bs, 5);
    }
    cv.erode(bin, tmp, kernel, new cv.Point(-1, -1), cfg.er);
    const contours = new cv.MatVector(), hier = new cv.Mat();
    cv.findContours(tmp, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    const quads = [];
    const minA = (W * H) * 0.00005, maxA = (W * H) * 0.05;
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      const a = Math.abs(cv.contourArea(c));
      if (a < minA || a > maxA) { c.delete(); continue; }
      const ap = new cv.Mat();
      cv.approxPolyDP(c, ap, 0.07 * cv.arcLength(c, true), true);
      if (ap.rows === 4 && cv.isContourConvex(ap)) {
        const p = [];
        for (let k = 0; k < 4; k++) p.push([ap.data32S[2 * k], ap.data32S[2 * k + 1]]);
        // enforce one winding (signed area > 0 in image coords)
        let s = 0; for (let k = 0; k < 4; k++) { const [x1, y1] = p[k], [x2, y2] = p[(k + 1) % 4]; s += x1 * y2 - x2 * y1; }
        if (s < 0) p.reverse();
        // reject very skinny quads
        const d = k => Math.hypot(p[k][0] - p[(k + 1) % 4][0], p[k][1] - p[(k + 1) % 4][1]);
        const e = [d(0), d(1), d(2), d(3)];
        if (Math.min(...e) > 0.12 * Math.max(...e)) {
          const cx = (p[0][0] + p[1][0] + p[2][0] + p[3][0]) / 4, cy = (p[0][1] + p[1][1] + p[2][1] + p[3][1]) / 4;
          quads.push({ p, c: [cx, cy], side: Math.sqrt(a), link: [null, null, null, null] });
        }
      }
      ap.delete(); c.delete();
    }
    contours.delete(); hier.delete();
    return quads;
  }

  function grid(quads, er) {
    // link each corner to the nearest corner of another quad (mutual nearest, close enough)
    const n = quads.length; if (n < 8) return null;
    // diagonal neighbour's centre sits about at c + 2 (corner - c); its facing corner is the one nearest ours
    const best = [];
    for (let a = 0; a < n; a++) for (let ka = 0; ka < 4; ka++) {
      const qa = quads[a], [x, y] = qa.p[ka];
      const reach = Math.hypot(x - qa.c[0], y - qa.c[1]) || 1, grow = 2 + 2.8 * er / reach;
      const px = qa.c[0] + grow * (x - qa.c[0]), py = qa.c[1] + grow * (y - qa.c[1]);
      let bd = Infinity, bb = null;
      for (let b = 0; b < n; b++) { if (b === a) continue; const q = quads[b];
        const dd = Math.hypot(q.c[0] - px, q.c[1] - py); if (dd < bd) { bd = dd; bb = b; } }
      if (bb === null || bd > 0.7 * reach) { best[a * 4 + ka] = null; continue; }
      const q = quads[bb]; let kd = Infinity, kb = 0;
      for (let k = 0; k < 4; k++) { const dd = Math.hypot(q.p[k][0] - x, q.p[k][1] - y); if (dd < kd) { kd = dd; kb = k; } }
      best[a * 4 + ka] = kd < 1.0 * reach ? [bb, kb] : null;
    }
    for (let a = 0; a < n; a++) for (let ka = 0; ka < 4; ka++) {
      const bb = best[a * 4 + ka]; if (!bb) continue;
      const back = best[bb[0] * 4 + bb[1]];
      if (back && back[0] === a && back[1] === ka) quads[a].link[ka] = bb;
    }
    // largest connected component, BFS assigning lattice coords
    const pos = new Array(n).fill(null); let bestComp = [];
    for (let s = 0; s < n; s++) {
      if (pos[s] || !quads[s].link.some(Boolean)) continue;
      pos[s] = { i: 0, j: 0, ord: [0, 1, 2, 3] };
      const comp = [s], queue = [s];
      while (queue.length) {
        const a = queue.shift(), pa = pos[a];
        for (let k = 0; k < 4; k++) {               // k = lattice slot of this corner
          const lk = quads[a].link[pa.ord[k]]; if (!lk) continue;
          const [b, m] = lk; if (pos[b]) continue;
          const slot = (k + 2) % 4;
          const ord = [0, 1, 2, 3].map(p => (m + p - slot + 8) % 4);
          const Li = pa.i + OFF[k][0], Lj = pa.j + OFF[k][1];
          pos[b] = { i: Li - OFF[slot][0], j: Lj - OFF[slot][1], ord };
          comp.push(b); queue.push(b);
        }
      }
      if (comp.length > bestComp.length) bestComp = comp;
    }
    if (bestComp.length < 10) return null;
    let mi = Infinity, mj = Infinity, xi = -Infinity, xj = -Infinity;
    for (const a of bestComp) { const p = pos[a]; mi = Math.min(mi, p.i); mj = Math.min(mj, p.j); xi = Math.max(xi, p.i); xj = Math.max(xj, p.j); }
    if (xi - mi !== 7 || xj - mj !== 7) return null;   // must be exactly an 8x8 board
    // lattice points: linked corners -> midpoint; unlinked -> push out by the erosion amount
    const acc = new Map();
    for (const a of bestComp) {
      const q = quads[a], p = pos[a];
      for (let k = 0; k < 4; k++) {
        const ci = p.ord[k]; let [x, y] = q.p[ci];
        const lk = q.link[ci];
        if (lk) { const o = quads[lk[0]].p[lk[1]]; x = (x + o[0]) / 2; y = (y + o[1]) / 2; }
        else { const dx = x - q.c[0], dy = y - q.c[1], L = Math.hypot(dx, dy) || 1; x += dx / L * er * 1.4; y += dy / L * er * 1.4; }
        const key = (p.i + OFF[k][0] - mi) + ',' + (p.j + OFF[k][1] - mj);
        const v = acc.get(key); if (v) { v[0] += x; v[1] += y; v[2]++; } else acc.set(key, [x, y, 1]);
      }
    }
    const pts = [];
    for (const [key, [x, y, c]] of acc) { const [i, j] = key.split(',').map(Number); pts.push({ i, j, x: x / c, y: y / c }); }
    return { pts, quads: bestComp.length };
  }

  function solve(pts, W, H) {
    const f = 0.5 * Math.max(W, H) / Math.tan(FOV / 2);
    const obj = [], img = [];
    for (const p of pts) { obj.push((p.i - 4) * SQ, (p.j - 4) * SQ, 0); img.push(p.x, p.y); }
    const om = cv.matFromArray(pts.length, 1, cv.CV_64FC3, obj), im = cv.matFromArray(pts.length, 1, cv.CV_64FC2, img);
    const K = cv.matFromArray(3, 3, cv.CV_64F, [f, 0, W / 2, 0, f, H / 2, 0, 0, 1]);
    const D = cv.Mat.zeros(4, 1, cv.CV_64F), rv = new cv.Mat(), tv = new cv.Mat(), Rm = new cv.Mat();
    let ok = false;
    try { ok = cv.solvePnP(om, im, K, D, rv, tv, false, cv.SOLVEPNP_IPPE); } catch (e) { try { ok = cv.solvePnP(om, im, K, D, rv, tv, false, cv.SOLVEPNP_ITERATIVE); } catch (e2) { ok = false; } }
    let out = null;
    if (ok) {
      cv.Rodrigues(rv, Rm);
      const R = Array.from(Rm.data64F), t = Array.from(tv.data64F);
      // reprojection error
      let err = 0;
      for (const p of pts) { const X = (p.i - 4) * SQ, Y = (p.j - 4) * SQ;
        const xc = R[0] * X + R[1] * Y + t[0], yc = R[3] * X + R[4] * Y + t[1], zc = R[6] * X + R[7] * Y + t[2];
        err += Math.hypot(f * xc / zc + W / 2 - p.x, f * yc / zc + H / 2 - p.y); }
      err /= pts.length;
      if (t[2] > 0 && err < 0.02 * Math.max(W, H)) out = { R, t, f, err };
    }
    [om, im, K, D, rv, tv, Rm].forEach(m => m.delete());
    return out;
  }

  function detect(gray) {
    const W = gray.cols, H = gray.rows;
    cv.GaussianBlur(gray, blur, new cv.Size(3, 3), 0);
    const order = [lastCfg, ...configs.map((_, i) => i).filter(i => i !== lastCfg)];
    for (const ci of order) {
      const cfg = configs[ci];
      const g = grid(quadsFrom(gray, cfg), cfg.er);
      if (!g) continue;
      const pose = solve(g.pts, W, H);
      if (!pose) continue;
      lastCfg = ci;
      return { ...pose, pts: g.pts, quads: g.quads, cfg: ci, W, H };
    }
    return null;
  }
  return { detect, SQ, dispose() { [bin, tmp, blur, kernel].forEach(m => m.delete()); } };
}
