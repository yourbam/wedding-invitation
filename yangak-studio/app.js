/* 유어밤마켓 · 양각토퍼 스튜디오
 * 문구 -> 글자 안 자모 연결 + 윗줄·아랫줄 장식(하트/별/꽃/네잎클로버/반짝이/리본/직선) -> Boolean Union 단일 패스 SVG
 */
(function () {
  'use strict';

  const paper = window.paper;
  const opentype = window.opentype;
  const FONT_SIZE = 200;

  // group: 'yangak' = TTF 안에서 자모 연결(브리지)과 세로 -180~782 확장이 이미 끝난 양각 전용 폰트.
  //           글리프 외곽선이 1개라 autoGlyph는 켜져 있어도 동작하지 않고, 기본 행간 0.95에서 줄이 바로 맞닿아 이어진다.
  const FONTS = [
    { id: 'yang_jua',     group: 'yangak', name: '양각 주아체',     desc: '양각 전용 · 동글동글 고딕', file: 'fonts/YourBam_Yangak_Jua.ttf',     stroke: 0.095 },
    { id: 'yang_hahmlet', group: 'yangak', name: '양각 함렛(명조)', desc: '양각 전용 · 단정한 명조',   file: 'fonts/YourBam_Yangak_Hahmlet.ttf', stroke: 0.060 },
    { id: 'yang_dohyeon', group: 'yangak', name: '양각 도현체',     desc: '양각 전용 · 또렷한 손글씨', file: 'fonts/YourBam_Yangak_DoHyeon.ttf', stroke: 0.084 },
    { id: 'yang_gowun',   group: 'yangak', name: '양각 고운돋움',   desc: '양각 전용 · 깔끔한 본문',   file: 'fonts/YourBam_Yangak_Gowun.ttf',   stroke: 0.050 },
    { id: 'jua',          group: 'basic',  name: '주아체',   desc: '동글동글 귀여운 고딕', file: 'fonts/Jua-Regular.ttf',          stroke: 0.095 },
    { id: 'hahmlet',      group: 'basic',  name: '함렛체',   desc: '단정한 명조 세리프',   file: 'fonts/Hahmlet-SemiBold.ttf',     stroke: 0.066 },
    { id: 'dohyeon',      group: 'basic',  name: '도현체',   desc: '또렷한 손글씨 고딕',   file: 'fonts/DoHyeon-Regular.ttf',      stroke: 0.084 },
    { id: 'gowun',        group: 'basic',  name: '고운돋움', desc: '깔끔한 본문 고딕',     file: 'fonts/GowunDodum-Regular.ttf',   stroke: 0.050 },
    { id: 'black',        group: 'basic',  name: '검은고딕', desc: '굵고 힘있는 고딕',     file: 'fonts/BlackHanSans-Regular.ttf', stroke: 0.112 }
  ];
  const FONT_GROUPS = {
    yangak: '양각 전용 폰트 (자모·줄 연결 내장)',
    basic:  '기본 폰트 (스튜디오가 자동 연결)'
  };

  const DECORS = [
    { id: 'heart',   name: '하트',       icon: '♡', aspect: 1.09 },
    { id: 'star',    name: '별',         icon: '☆', aspect: 1.00 },
    { id: 'flower',  name: '꽃',         icon: '✿', aspect: 1.00 },
    { id: 'clover',  name: '네잎클로버', icon: '🍀', aspect: 1.00 },
    { id: 'sparkle', name: '반짝이',     icon: '✦', aspect: 1.00 },
    { id: 'ribbon',  name: '리본',       icon: '🎀', aspect: 1.16 },
    { id: 'line',    name: '직선',       icon: '│', aspect: 0.10 }
  ];
  const DECOR_MAP = {};
  DECORS.forEach(d => { DECOR_MAP[d.id] = d; });

  const ROW_MODES = [{ id: 'off', name: '끔', icon: '✕' }].concat(DECORS.map(d => ({ id: d.id, name: d.name, icon: d.icon })));

  // 글자 안에 직접 넣은 ♡ 같은 기호는 폰트 대신 라인 장식으로 그림
  const CHAR_SHAPES = { '♡': 'heart', '♥': 'heart', '☆': 'star', '★': 'star', '✦': 'sparkle', '✿': 'flower', '🍀': 'clover', '🎀': 'ribbon' };

  // 장식이 윗줄·아랫줄에 닿는 지점 (h 기준 상대 위치)
  const DECOR_TOUCH = {
    heart:   { top: [-0.22, 0.22], bottom: [0] },
    ribbon:  { top: [-0.27, 0.27], bottom: [-0.24, 0.24] },
    clover:  { top: [-0.19, 0.19], bottom: [0.18] },
    star:    { top: [0], bottom: [0] },
    sparkle: { top: [0], bottom: [0] },
    flower:  { top: [0], bottom: [0] },
    line:    { top: [0], bottom: [0] }
  };

  const state = {
    text: '양각토퍼\n자유문구\n주문제작',
    fontId: 'yang_jua',
    letterSpacing: -0.02,
    lineHeight: 0.95,
    autoGlyph: true,
    bridgeScale: 1.0,
    rowMode: 'heart',
    maxConnectors: 2,
    autoJoin: true,
    mmWidth: 130,
    sticks: { on: true, count: 1, length: 0.9, thickness: 0.06 },
    manual: [],
    addType: null,
    selectedId: null
  };

  let currentFont = null;
  const fontCache = {};
  const fontPromises = {};
  let glyphCache = new Map();

  let contentLayer, guideLayer, tool;
  let lastRes = null, lastLayout = null, lastPieces = 0, lastTBridge = 10;
  let guideState = {};
  let dragInfo = null;
  let renderTimer = null;
  let isReady = false;
  let manualIdSeq = 1;

  // ------------------------------------------------------------------ utils
  function detach(item) { if (item && item.parent) item.remove(); return item; }
  function clamp(v, a, b) { return Math.min(Math.max(v, a), b); }

  // ------------------------------------------------------------------ font
  function loadFont(id) {
    if (fontCache[id]) return Promise.resolve(fontCache[id]);
    if (!fontPromises[id]) {
      const def = FONTS.find(f => f.id === id);
      fontPromises[id] = fetch(def.file)
        .then(r => { if (!r.ok) throw new Error('폰트를 불러오지 못했어요 (' + r.status + ')'); return r.arrayBuffer(); })
        .then(buf => { const f = opentype.parse(buf); fontCache[id] = f; return f; });
    }
    return fontPromises[id];
  }

  function getGlyphD(ch) {
    const key = state.fontId + '|' + ch;
    if (glyphCache.has(key)) return glyphCache.get(key);
    let out = null;
    try {
      const g = currentFont.charToGlyph(ch);
      if (g && g.index !== 0) {
        const p = g.getPath(0, 0, FONT_SIZE);
        const d = p.toPathData(2);
        if (d && d.length > 5) out = { d };
      }
    } catch (e) { out = null; }
    glyphCache.set(key, out);
    return out;
  }

  // --------------------------------------------------------------- geometry
  function makeRect(x0, y0, x1, y1) {
    if (x0 > x1) { const t = x0; x0 = x1; x1 = t; }
    if (y0 > y1) { const t = y0; y0 = y1; y1 = t; }
    const r = new paper.Path.Rectangle({ rectangle: new paper.Rectangle(x0, y0, x1 - x0, y1 - y0), insert: false });
    return detach(r);
  }

  function makePolyPath(pts) {
    const p = new paper.Path({ segments: pts, closed: true, insert: false });
    return detach(p);
  }

  function lineStrip(x1, y1, x2, y2, w) {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len * w / 2, ny = dx / len * w / 2;
    return makePolyPath([
      [x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]
    ]);
  }

  function scanPoly(pts, x) {
    const ys = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      if ((a.x <= x && b.x > x) || (b.x <= x && a.x > x)) {
        const t = (x - a.x) / (b.x - a.x);
        ys.push(a.y + t * (b.y - a.y));
      }
    }
    ys.sort((a, b) => a - b);
    const ints = [];
    for (let i = 0; i + 1 < ys.length; i += 2) ints.push([ys[i], ys[i + 1]]);
    return ints;
  }

  function scanPolyH(pts, y) {
    const xs = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        const t = (y - a.y) / (b.y - a.y);
        xs.push(a.x + t * (b.x - a.x));
      }
    }
    xs.sort((a, b) => a - b);
    const ints = [];
    for (let i = 0; i + 1 < xs.length; i += 2) ints.push([xs[i], xs[i + 1]]);
    return ints;
  }

  function flattenPath(path, perCurve) {
    perCurve = perCurve || 8;
    const pts = [];
    const curves = path.curves;
    for (let ci = 0; ci < curves.length; ci++) {
      const c = curves[ci];
      const n = c.isStraight() ? 1 : perCurve;
      for (let i = 0; i < n; i++) pts.push(c.getPointAtTime(i / n));
    }
    return pts;
  }

  function polyBounds(pts) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  }

  function closestPair(pa, pb) {
    let best = Infinity, A = null, B = null;
    for (const a of pa) {
      for (const b of pb) {
        const dx = a.x - b.x, dy = a.y - b.y;
        const d = dx * dx + dy * dy;
        if (d < best) { best = d; A = a; B = b; }
      }
    }
    return { a: A, b: B, dist: Math.sqrt(best) };
  }

  // 직교(수직/수평) 브릿지. 대각선 거미줄 없음.
  function orthBridge(pa, pb, t, embed) {
    const A = polyBounds(pa), B = polyBounds(pb);
    const cp = closestPair(pa, pb);
    const midX = (cp.a.x + cp.b.x) / 2, midY = (cp.a.y + cp.b.y) / 2;
    let best = null;

    // 수직 옵션
    const ox0 = Math.max(A.minX, B.minX), ox1 = Math.min(A.maxX, B.maxX);
    if (ox1 - ox0 > t * 0.5) {
      const xv = clamp(midX, ox0 + t * 0.15, ox1 - t * 0.15);
      const ia = scanPoly(pa, xv), ib = scanPoly(pb, xv);
      let bp = null;
      for (const a of ia) for (const b of ib) {
        let gap;
        if (a[1] <= b[0]) gap = b[0] - a[1];
        else if (b[1] <= a[0]) gap = a[0] - b[1];
        else gap = 0;
        const cost = gap + Math.abs(xv - midX) * 0.35;
        if (!bp || cost < bp.cost) bp = { a, b, gap, cost };
      }
      if (bp && bp.gap >= 0 && bp.gap < FONT_SIZE * 5) {
        const a = bp.a, b = bp.b;
        let y0, y1;
        if (a[1] <= b[0]) { y0 = a[1] - embed; y1 = b[0] + embed; }
        else if (b[1] <= a[0]) { y0 = b[1] - embed; y1 = a[0] + embed; }
        else return { parts: [], gap: 0 };
        best = { parts: [makeRect(xv - t / 2, y0, xv + t / 2, y1)], gap: bp.gap };
      }
    }

    // 수평 옵션
    const oy0 = Math.max(A.minY, B.minY), oy1 = Math.min(A.maxY, B.maxY);
    if (oy1 - oy0 > t * 0.5) {
      const yh = clamp(midY, oy0 + t * 0.15, oy1 - t * 0.15);
      const ia = scanPolyH(pa, yh), ib = scanPolyH(pb, yh);
      let bp = null;
      for (const a of ia) for (const b of ib) {
        let gap;
        if (a[1] <= b[0]) gap = b[0] - a[1];
        else if (b[1] <= a[0]) gap = a[0] - b[1];
        else gap = 0;
        const cost = gap + Math.abs(yh - midY) * 0.35;
        if (!bp || cost < bp.cost) bp = { a, b, gap, cost };
      }
      if (bp && bp.gap >= 0 && bp.gap < FONT_SIZE * 5) {
        const a = bp.a, b = bp.b;
        let x0, x1;
        if (a[1] <= b[0]) { x0 = a[1] - embed; x1 = b[0] + embed; }
        else if (b[1] <= a[0]) { x0 = b[1] - embed; x1 = a[0] + embed; }
        else return { parts: [], gap: 0 };
        const cand = { parts: [makeRect(x0, yh - t / 2, x1, yh + t / 2)], gap: bp.gap };
        if (!best || cand.gap + 1 < best.gap + 1) best = cand;
      }
    }
    if (best) return best;

    // 가로·세로 겹침이 전혀 없을 때만 직교 L자
    const dirY = (cp.b.y >= cp.a.y) ? 1 : -1;
    const dirX = (cp.b.x >= cp.a.x) ? 1 : -1;
    const yStart = cp.a.y - dirY * embed;
    const elbowY = cp.b.y;
    const r1 = makeRect(cp.a.x - t / 2, Math.min(yStart, elbowY), cp.a.x + t / 2, Math.max(yStart, elbowY));
    const xEnd = cp.b.x + dirX * embed;
    const r2 = makeRect(Math.min(cp.a.x, xEnd), elbowY - t / 2, Math.max(cp.a.x, xEnd), elbowY + t / 2);
    return { parts: [r1, r2], gap: cp.dist };
  }

  function uniteItems(items) {
    items = items.filter(Boolean);
    if (!items.length) return null;
    if (items.length === 1) return items[0];
    const mid = Math.ceil(items.length / 2);
    const a = uniteItems(items.slice(0, mid));
    const b = uniteItems(items.slice(mid));
    if (!a) return b; if (!b) return a;
    let r = null;
    try { r = a.unite(b, { insert: false }); } catch (e) { console.warn('unite fail', e); }
    if (!r) return a;
    return detach(r);
  }

  // ---------------------------------------------------------------- contours
  function analyzeGlyph(cp) {
    const kids = (cp instanceof paper.CompoundPath) ? cp.children.slice() : [cp];
    const info = kids.map(k => ({ k, b: k.bounds, hole: false }));
    for (let i = 0; i < info.length; i++) {
      const c = info[i].b.center;
      for (let j = 0; j < info.length; j++) {
        if (i === j) continue;
        if (info[j].b.area > info[i].b.area * 1.05 && info[j].b.contains(c) && info[j].k.contains(c)) { info[i].hole = true; break; }
      }
    }
    const outers = [], holes = [];
    info.forEach(r => {
      if (r.hole) { if (r.k.clockwise) r.k.reverse(); holes.push(r.k); }
      else { if (!r.k.clockwise) r.k.reverse(); outers.push(r.k); }
      r.k.closed = true;
    });
    return { outers, holes, outersInfo: outers.map(p => ({ path: p, poly: flattenPath(p), bounds: p.bounds })) };
  }

  function outerPathsOf(item) {
    if (!item) return [];
    const kids = (item instanceof paper.CompoundPath) ? item.children.slice() : ((item instanceof paper.Path) ? [item] : []);
    const res = [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (!k.closed) continue;
      const c = k.bounds.center;
      let hole = false;
      for (let j = 0; j < kids.length; j++) {
        if (i === j) continue;
        const o = kids[j];
        if (o.bounds.area > k.bounds.area * 1.05 && o.bounds.contains(c) && o.contains(c)) { hole = true; break; }
      }
      if (!hole) res.push(k);
    }
    return res;
  }

  // ------------------------------------------------------------------ shapes
  // 실루엣(바깥선)을 h 높이로 맞춘 뒤 같은 모양을 안쪽으로 축소해 구멍을 뚫어 라인(링)을 만든다.
  function fitToBox(path, cx, topY, h) {
    const s = h / path.bounds.height;
    path.scale(s);
    path.position = new paper.Point(cx, topY + h / 2);
    return path;
  }

  function ringSilhouette(makeSil, cx, topY, h, tLine, scaleOverride) {
    const outer = fitToBox(makeSil(), cx, topY, h);
    const w = outer.bounds.width, hh = outer.bounds.height;
    let s = (scaleOverride != null) ? scaleOverride : Math.max(0.30, 1 - (2 * tLine) / Math.min(w, hh) * 0.95);
    const inner = detach(outer.clone({ insert: false }));
    inner.scale(s, outer.bounds.center);
    outer.clockwise = true; inner.clockwise = false;
    outer.closed = true; inner.closed = true;
    const cp = new paper.CompoundPath([outer, inner]);
    detach(cp);
    cp.fillRule = 'nonzero';
    return cp;
  }

  function heartSil() {
    return new paper.Path('M12 21.35 L10.55 20.03 C5.4 15.36 2 12.28 2 8.5 C2 5.42 4.42 3 7.5 3 C9.24 3 10.91 3.81 12 5.09 C13.09 3.81 14.76 3 16.5 3 C19.58 3 22 5.42 22 8.5 C22 12.28 18.6 15.36 13.45 20.03 L12 21.35 Z');
  }

  function starSil(points, R, r, cy) {
    const cx0 = 50; cy = (cy == null) ? 50 : cy;
    const pts = [];
    for (let i = 0; i < points * 2; i++) {
      const rad = (i % 2 === 0) ? R : r;
      const ang = -Math.PI / 2 + i * Math.PI / points;
      pts.push([cx0 + Math.cos(ang) * rad, cy + Math.sin(ang) * rad]);
    }
    return makePolyPath(pts);
  }

  function flowerSil() {
    const pts = [];
    const N = 180;
    for (let i = 0; i < N; i++) {
      const th = i / N * Math.PI * 2;
      const r = 47 * (0.60 + 0.40 * Math.pow(Math.abs(Math.cos(2.5 * th)), 0.62));
      pts.push([50 + Math.cos(th) * r, 50 + Math.sin(th) * r]);
    }
    return makePolyPath(pts);
  }

  function ellipseRing(cx, cy, rx, ry, t, rotDeg) {
    const mk = (rx1, ry1) => {
      const p = new paper.Path.Ellipse({ rectangle: new paper.Rectangle(cx - rx1, cy - ry1, rx1 * 2, ry1 * 2), insert: false });
      if (rotDeg) p.rotate(rotDeg, new paper.Point(cx, cy));
      return detach(p);
    };
    const outer = mk(rx, ry);
    const inner = mk(Math.max(1.2, rx - t), Math.max(1.2, ry - t));
    outer.clockwise = true; inner.clockwise = false;
    const cp = new paper.CompoundPath([outer, inner]);
    detach(cp);
    cp.fillRule = 'nonzero';
    return cp;
  }

  function decorLineWidth(h, tBase) {
    return Math.max(2.2, Math.min(tBase * 0.95, h * 0.085));
  }

  function makeDecor(type, cx, topY, h, tBase) {
    const tL = decorLineWidth(h, tBase);
    let item = null;
    if (type === 'heart') item = ringSilhouette(heartSil, cx, topY, h, tL);
    else if (type === 'star') item = ringSilhouette(() => starSil(5, 50, 21, 54), cx, topY, h, tL);
    else if (type === 'sparkle') item = ringSilhouette(() => starSil(4, 50, 13), cx, topY, h, tL, 0.56);
    else if (type === 'flower') item = ringSilhouette(flowerSil, cx, topY, h, tL, 0.72);
    else if (type === 'clover') {
      const r = h * 0.23, d = h * 0.205, cyC = topY + h * 0.43;
      const parts = [];
      [[-d, -d], [d, -d], [d, d], [-d, d]].forEach(o => parts.push(ellipseRing(cx + o[0], cyC + o[1], r, r, tL)));
      parts.push(lineStrip(cx + h * 0.02, cyC + h * 0.05, cx + h * 0.25, topY + h * 0.98, Math.max(2.2, tL * 1.1)));
      item = uniteItems(parts);
    } else if (type === 'ribbon') {
      const parts = [];
      parts.push(ellipseRing(cx - h * 0.285, topY + h * 0.20, h * 0.27, h * 0.195, tL, -14));
      parts.push(ellipseRing(cx + h * 0.285, topY + h * 0.20, h * 0.27, h * 0.195, tL, 14));
      parts.push(ellipseRing(cx, topY + h * 0.25, h * 0.105, h * 0.12, tL));
      parts.push(lineStrip(cx - h * 0.03, topY + h * 0.31, cx - h * 0.25, topY + h * 0.94, Math.max(2.2, tL * 1.1)));
      parts.push(lineStrip(cx + h * 0.03, topY + h * 0.31, cx + h * 0.25, topY + h * 0.94, Math.max(2.2, tL * 1.1)));
      item = uniteItems(parts);
    } else if (type === 'line') {
      const w = Math.max(2.6, tBase * 0.85);
      item = makeRect(cx - w / 2, topY, cx + w / 2, topY + h);
    }
    return item;
  }

  function decorWidth(type, h) {
    if (type === 'line') return Math.max(2.6, (lastTBridge || 10) * 0.85);
    const d = DECOR_MAP[type];
    return (d ? d.aspect : 1) * h;
  }

  // ------------------------------------------------------------------ rebuild
  function rowExtAt(polys, x) {
    let top = Infinity, bot = -Infinity, any = false;
    for (let i = 0; i < polys.length; i++) {
      const ints = scanPoly(polys[i], x);
      for (let j = 0; j < ints.length; j++) {
        any = true;
        if (ints[j][0] < top) top = ints[j][0];
        if (ints[j][1] > bot) bot = ints[j][1];
      }
    }
    return any ? { top, bot } : null;
  }

  function contactGap(type, x, hEst, upPolys, lowPolys) {
    const touch = DECOR_TOUCH[type] || DECOR_TOUCH.star;
    let upBot = -Infinity, lowTop = Infinity;
    for (const off of touch.top) {
      const e = rowExtAt(upPolys, x + off * hEst);
      if (!e) return null;
      if (e.bot > upBot) upBot = e.bot;
    }
    for (const off of touch.bottom) {
      const e = rowExtAt(lowPolys, x + off * hEst);
      if (!e) return null;
      if (e.top < lowTop) lowTop = e.top;
    }
    return { upBot, lowTop, gap: lowTop - upBot };
  }

  function rebuild() {
    const font = currentFont;
    if (!font) return { res: null, pieces: 0, layout: null };
    const fontDef = FONTS.find(f => f.id === state.fontId) || FONTS[0];
    const tBridge = FONT_SIZE * fontDef.stroke * state.bridgeScale;
    lastTBridge = tBridge;
    const embed = Math.max(2, tBridge * 1.25);

    const lines = state.text.replace(/\r/g, '').split('\n');
    const rows = [];
    let baseline = 0;
    const lineGap = FONT_SIZE * state.lineHeight;

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const items = [];
      let cursor = 0;
      const chars = Array.from(line);
      for (let ci = 0; ci < chars.length; ci++) {
        const ch = chars[ci];
        if (ch === ' ' || ch === '\u00a0' || ch === '\t') { cursor += FONT_SIZE * 0.30; continue; }
        const special = CHAR_SHAPES[ch];
        if (special) {
          const h = FONT_SIZE * 0.78;
          const w = decorWidth(special, h);
          const topY = baseline - h + FONT_SIZE * 0.03;
          const cp = makeDecor(special, cursor + w / 2, topY, h, tBridge);
          if (cp) {
            items.push({ ch, cp, w, special: true });
            cursor += w + FONT_SIZE * state.letterSpacing;
          }
          continue;
        }
        const gd = getGlyphD(ch);
        if (!gd) { cursor += FONT_SIZE * 0.30; continue; }
        let cp;
        try { cp = new paper.CompoundPath(gd.d); } catch (e) { cp = null; }
        if (!cp) { cursor += FONT_SIZE * 0.30; continue; }
        detach(cp);
        cp.fillRule = 'nonzero';
        const b = cp.bounds;
        if (!b || b.width <= 0 || b.height <= 0) { cursor += FONT_SIZE * 0.30; continue; }
        cp.translate(cursor - b.left, baseline);
        const w = cp.bounds.width;
        items.push({ ch, cp, w, special: false });
        cursor += w + FONT_SIZE * state.letterSpacing;
      }
      // 가로 가운데 정렬
      let minX = Infinity, maxX = -Infinity;
      items.forEach(it => { const b = it.cp.bounds; if (b.left < minX) minX = b.left; if (b.right > maxX) maxX = b.right; });
      const dx = items.length ? -((minX + maxX) / 2) : 0;
      items.forEach(it => it.cp.translate(dx, 0));
      rows.push({ items, baseline });
      baseline += lineGap;
    }

    // 각 글자 분석 + 자모 연결
    const allParts = [];
    rows.forEach(row => {
      row.polys = [];
      row.items.forEach(it => {
        if (it.special) {
          try { it.an = analyzeGlyph(it.cp); } catch (e) { it.an = { outers: [], holes: [] }; }
          it.an.outers.forEach(o => row.polys.push(flattenPath(o)));
          allParts.push(it.cp);
          return;
        }
        it.an = analyzeGlyph(it.cp);
        allParts.push(it.cp);
        const oi = it.an.outersInfo;
        oi.forEach(o => row.polys.push(o.poly));
        if (state.autoGlyph && oi.length > 1) {
          const inTree = new Set([0]);
          const total = oi.length;
          let guard = 0;
          while (inTree.size < total && guard++ < total + 4) {
            let best = null;
            for (const i of inTree) {
              for (let j = 0; j < total; j++) {
                if (inTree.has(j)) continue;
                const cp = closestPair(oi[i].poly, oi[j].poly);
                if (!best || cp.dist < best.dist) best = { i, j, dist: cp.dist };
              }
            }
            if (!best) break;
            inTree.add(best.j);
            if (best.dist > 0.5) {
              const br = orthBridge(oi[best.i].poly, oi[best.j].poly, tBridge, embed);
              br.parts.forEach(p => allParts.push(p));
            }
          }
        }
      });
      // 행 범위
      let xMin = Infinity, xMax = -Infinity;
      row.items.forEach(it => { const b = it.cp.bounds; if (b.left < xMin) xMin = b.left; if (b.right > xMax) xMax = b.right; });
      row.xMin = xMin; row.xMax = xMax;
    });

    // 윗줄·아랫줄 자동 연결 장식
    if (state.rowMode !== 'off') {
      for (let ri = 0; ri + 1 < rows.length; ri++) {
        const up = rows[ri], low = rows[ri + 1];
        if (!up.items.length || !low.items.length || !up.polys.length || !low.polys.length) continue;
        const x0 = Math.max(up.xMin, low.xMin), x1 = Math.min(up.xMax, low.xMax);
        if (x1 - x0 < FONT_SIZE * 0.08) continue;
        const step = FONT_SIZE * 0.02;
        const xs = [], gaps = [];
        for (let x = x0 + step * 0.5; x < x1; x += step) {
          const eU = rowExtAt(up.polys, x), eL = rowExtAt(low.polys, x);
          if (!eU || !eL) { xs.push(x); gaps.push(null); continue; }
          xs.push(x); gaps.push(eL.top - eU.bot);
        }
        // 후보: 유효 범위 안의 국소 최소
        const cands = [];
        for (let i = 0; i < xs.length; i++) {
          const g = gaps[i];
          if (g == null) continue;
          if (g < tBridge * 0.7 || g > FONT_SIZE * 0.66) continue;
          const gl = i > 0 ? gaps[i - 1] : null, gr = i + 1 < xs.length ? gaps[i + 1] : null;
          const isMin = (gl == null || g <= gl) && (gr == null || g <= gr);
          if (isMin) cands.push({ x: xs[i], g });
        }
        cands.sort((a, b) => a.g - b.g);
        const used = [];
        let placed = 0;
        for (const c of cands) {
          if (placed >= state.maxConnectors) break;
          const plainGap = c.g;
          if (state.rowMode === 'line') {
            if (used.some(u => Math.abs(u.x - c.x) < FONT_SIZE * 0.32)) continue;
            const eU = rowExtAt(up.polys, c.x), eL = rowExtAt(low.polys, c.x);
            if (!eU || !eL) continue;
            const tw = Math.max(2.6, tBridge * 0.9);
            allParts.push(makeRect(c.x - tw / 2, eU.bot - embed, c.x + tw / 2, eL.top + embed));
            used.push({ x: c.x, w: tw });
            placed++;
          } else {
            const asp = (DECOR_MAP[state.rowMode] || { aspect: 1 }).aspect;
            let hEst = Math.max(plainGap + FONT_SIZE * 0.05, FONT_SIZE * 0.17);
            let cg = contactGap(state.rowMode, c.x, hEst, up.polys, low.polys);
            if (!cg) continue;
            if (cg.gap < tBridge * 0.6 || cg.gap > FONT_SIZE * 0.66) continue;
            // 두 번째 통과(높이 보정)
            hEst = Math.max(cg.gap + FONT_SIZE * 0.05, FONT_SIZE * 0.17);
            cg = contactGap(state.rowMode, c.x, hEst, up.polys, low.polys) || cg;
            const wEst = asp * hEst;
            if (used.some(u => Math.abs(u.x - c.x) < (u.w + wEst) * 0.78)) continue;
            let h = Math.max(cg.gap + FONT_SIZE * 0.05, FONT_SIZE * 0.17);
            h = Math.min(h, FONT_SIZE * 0.62);
            const topY = cg.upBot - (h - cg.gap) / 2;
            const dec = makeDecor(state.rowMode, c.x, topY, h, tBridge);
            if (!dec) continue;
            allParts.push(dec);
            used.push({ x: c.x, w: asp * h });
            placed++;
          }
        }
      }
    }

    // 직접 추가한 장식
    state.manual.forEach(m => {
      const dec = makeDecor(m.type, m.x, m.y - m.h / 2, m.h, tBridge);
      if (dec) allParts.push(dec);
    });

    // 케이크 스틱
    if (state.sticks.on) {
      const glyphPolys = [];
      rows.forEach(r => r.polys.forEach(p => glyphPolys.push(p)));
      let bx0 = Infinity, bx1 = -Infinity;
      rows.forEach(r => { if (r.items.length) { bx0 = Math.min(bx0, r.xMin); bx1 = Math.max(bx1, r.xMax); } });
      if (glyphPolys.length && isFinite(bx0) && bx1 > bx0) {
        const st = state.sticks;
        const th = Math.max(3, FONT_SIZE * st.thickness);
        const len = FONT_SIZE * st.length;
        const centerX = (bx0 + bx1) / 2, halfW = (bx1 - bx0) / 2;
        const xs = st.count === 1 ? [centerX] : [centerX - halfW * 0.5, centerX + halfW * 0.5];
        xs.forEach(x => {
          let inkBot = null, xx = x;
          for (let tries = 0; tries < 24 && inkBot == null; tries++) {
            const offs = tries === 0 ? [0] : [tries * 3, -tries * 3];
            for (const o of offs) {
              const e = rowExtAt(glyphPolys, x + o);
              if (e) { inkBot = e.bot; xx = x + o; break; }
            }
            if (tries * 3 > halfW * 0.9) break;
          }
          if (inkBot == null) return;
          const top = inkBot - th * 1.5;
          allParts.push(makeRect(xx - th / 2, top, xx + th / 2, top + len));
        });
      }
    }

    let res = uniteItems(allParts);
    if (res) res = cleanupDegenerate(res);
    if (res && state.autoJoin) { res = joinPieces(res, tBridge); res = cleanupDegenerate(res); }

    let pieces = 0;
    if (res) {
      try { pieces = outerPathsOf(res).length; } catch (e) { pieces = 0; }
      if (pieces === 0) res = null;
    }

    const layout = {
      rows: rows.map(r => ({ polys: r.polys, xMin: r.xMin, xMax: r.xMax })),
      tBridge
    };
    return { res, pieces, layout };
  }

  function cleanupDegenerate(res) {
    if (!res || !(res instanceof paper.CompoundPath)) return res;
    const kids = res.children.filter(k => k.closed && Math.abs(k.area) > 0.05);
    if (kids.length === res.children.length) return res;
    if (!kids.length) return null;
    if (kids.length === 1) { const one = kids[0]; const p = detach(one.clone({ insert: false })); return p; }
    kids.forEach(k => detach(k));
    const cp = new paper.CompoundPath(kids);
    detach(cp);
    cp.fillRule = 'nonzero';
    return cp;
  }

  function joinPieces(res, t) {
    const embed = Math.max(2, t * 1.25);
    for (let iter = 0; iter < 14; iter++) {
      const outs = outerPathsOf(res);
      if (outs.length <= 1) return res;
      const flats = outs.map(p => flattenPath(p));
      let best = null;
      for (let i = 0; i < outs.length; i++) {
        for (let j = i + 1; j < outs.length; j++) {
          const cp = closestPair(flats[i], flats[j]);
          if (!best || cp.dist < best.dist) best = { i, j, dist: cp.dist };
        }
      }
      if (!best || best.dist > FONT_SIZE * 1.0) return res;
      const br = orthBridge(flats[best.i], flats[best.j], t, embed);
      if (!br.parts.length) return res;
      const brItem = br.parts.length === 1 ? br.parts[0] : uniteItems(br.parts);
      let next = null;
      try { next = res.unite(brItem, { insert: false }); } catch (e) { return res; }
      if (!next) return res;
      detach(next);
      const newCount = outerPathsOf(next).length;
      res = next;
      if (newCount >= outs.length) return res;
    }
    return res;
  }

  // ------------------------------------------------------------------ render
  function fitView() {
    if (!paper.view) return;
    const wrap = document.getElementById('canvasWrap');
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    paper.view.viewSize = new paper.Size(w, h);
    if (!lastRes) { paper.view.zoom = 1; paper.view.center = new paper.Point(0, 0); return; }
    const b = lastRes.bounds;
    if (!b || b.width <= 0 || b.height <= 0) return;
    const padX = Math.min(46, w * 0.08), padY = Math.min(46, h * 0.08);
    const zoom = Math.min((w - padX * 2) / b.width, (h - padY * 2) / b.height);
    paper.view.zoom = Math.max(0.05, Math.min(zoom, 6));
    paper.view.center = b.center;
  }

  function draw() {
    contentLayer.removeChildren();
    guideLayer.removeChildren();
    if (lastRes) {
      lastRes.fillColor = '#211c19';
      lastRes.strokeColor = null;
      contentLayer.addChild(lastRes);
    }
    fitView();
    drawGuides();
  }

  function drawGuides() {
    guideLayer.removeChildren();
    guideState = {};
    if (!paper.view) return;
    const z = paper.view.zoom || 1;
    const m = state.manual.find(x => x.id === state.selectedId);
    state.manual.forEach(it => {
      if (it.id === state.selectedId) return;
      const w = decorWidth(it.type, it.h);
      const r = new paper.Path.Rectangle({ rectangle: new paper.Rectangle(it.x - w / 2 - 5 / z, it.y - it.h / 2 - 5 / z, w + 10 / z, it.h + 10 / z), insert: false });
      r.strokeColor = new paper.Color(0.87, 0.43, 0.53, 0.45);
      r.strokeWidth = 1 / z;
      r.dashArray = [4 / z, 3 / z];
      guideLayer.addChild(r);
    });
    if (m) {
      const w = decorWidth(m.type, m.h);
      const box = new paper.Path.Rectangle({ rectangle: new paper.Rectangle(m.x - w / 2 - 6 / z, m.y - m.h / 2 - 6 / z, w + 12 / z, m.h + 12 / z), insert: false });
      box.strokeColor = '#c5536e'; box.strokeWidth = 1.6 / z; box.dashArray = [5 / z, 3 / z];
      guideLayer.addChild(box);

      const hs = 8 / z;
      const hpos = new paper.Point(m.x + w / 2, m.y + m.h / 2);
      const hr = new paper.Path.Rectangle({ rectangle: new paper.Rectangle(hpos.x - hs, hpos.y - hs, hs * 2, hs * 2), insert: false });
      hr.fillColor = '#ffffff'; hr.strokeColor = '#c5536e'; hr.strokeWidth = 1.8 / z;
      guideLayer.addChild(hr);

      const dpos = new paper.Point(m.x + w / 2 + 5 / z, m.y - m.h / 2 - 9 / z);
      const dr = new paper.Path.Circle({ center: dpos, radius: 11 / z, insert: false });
      dr.fillColor = '#df6d88';
      guideLayer.addChild(dr);
      const l1 = new paper.Path.Line({ from: [dpos.x - 4 / z, dpos.y - 4 / z], to: [dpos.x + 4 / z, dpos.y + 4 / z], insert: false });
      const l2 = new paper.Path.Line({ from: [dpos.x + 4 / z, dpos.y - 4 / z], to: [dpos.x - 4 / z, dpos.y + 4 / z], insert: false });
      [l1, l2].forEach(l => { l.strokeColor = '#ffffff'; l.strokeWidth = 1.8 / z; guideLayer.addChild(l); });

      guideState = { selId: m.id, del: dpos, sizePos: hpos, hs };
    }
  }

  function doRender() {
    if (!currentFont) return;
    const t0 = performance.now();
    try {
      const out = rebuild();
      lastRes = out.res;
      lastPieces = out.pieces;
      lastLayout = out.layout;
      draw();
      updateUI(performance.now() - t0);
    } catch (err) {
      console.error(err);
      setStatus('bad', '오류: ' + (err && err.message ? err.message : err));
    }
  }

  function requestRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => { renderTimer = null; doRender(); }, 40);
  }

  // ------------------------------------------------------------------ manual
  function decorAspect(type) { return type === 'line' ? decorWidth('line', 10) / 10 : ((DECOR_MAP[type] || {}).aspect || 1); }

  function snapBetweenRows(x, y, type) {
    if (!lastLayout || !lastLayout.rows) return null;
    const rows = lastLayout.rows;
    let best = null;
    for (let i = 0; i + 1 < rows.length; i++) {
      const eU = rowExtAt(rows[i].polys, x), eL = rowExtAt(rows[i + 1].polys, x);
      if (!eU || !eL) continue;
      const gap = eL.top - eU.bot;
      if (gap < -6 || gap > FONT_SIZE * 0.75) continue;
      const mid = (eU.bot + eL.top) / 2;
      const dist = Math.abs(mid - y);
      if (!best || dist < best.dist) best = { dist, gap, upBot: eU.bot, lowTop: eL.top };
    }
    if (!best || best.dist > FONT_SIZE * 0.7) return null;
    const tB = lastLayout.tBridge || 10;
    let h;
    if (type === 'line') h = Math.max(best.gap + tB * 2.4, FONT_SIZE * 0.16);
    else h = Math.min(Math.max(best.gap + FONT_SIZE * 0.05, FONT_SIZE * 0.17), FONT_SIZE * 0.62);
    const topY = best.upBot - (h - best.gap) / 2;
    return { h, y: topY + h / 2 };
  }

  function addManualAt(type, x, y) {
    const snap = snapBetweenRows(x, y, type);
    const h = snap ? snap.h : FONT_SIZE * 0.28;
    const cy = snap ? snap.y : y;
    const item = { id: manualIdSeq++, type, x, y: cy, h };
    state.manual.push(item);
    state.selectedId = item.id;
    requestRender();
    return item;
  }

  function deleteSelected() {
    if (!state.selectedId) return;
    state.manual = state.manual.filter(m => m.id !== state.selectedId);
    state.selectedId = null;
    requestRender();
  }

  function onMouseDown(e) {
    const p = e.point;
    const z = paper.view.zoom || 1;
    if (state.selectedId && guideState.selId === state.selectedId) {
      if (guideState.del && p.getDistance(guideState.del) <= 14 / z) { deleteSelected(); return; }
      if (guideState.sizePos) {
        const dx = Math.abs(p.x - guideState.sizePos.x), dy = Math.abs(p.y - guideState.sizePos.y);
        if (dx <= guideState.hs + 4 / z && dy <= guideState.hs + 4 / z) {
          dragInfo = { kind: 'resize', id: state.selectedId };
          return;
        }
      }
    }
    // 장식 위를 눌렀는지 (위에 있는 것부터)
    for (let i = state.manual.length - 1; i >= 0; i--) {
      const m = state.manual[i];
      const w = decorWidth(m.type, m.h);
      if (Math.abs(p.x - m.x) <= w / 2 + 8 / z && Math.abs(p.y - m.y) <= m.h / 2 + 8 / z) {
        if (state.addType) { state.addType = null; }
        state.selectedId = m.id;
        dragInfo = { kind: 'move', id: m.id, dx: p.x - m.x, dy: p.y - m.y };
        updatePaletteUI();
        drawGuides();
        return;
      }
    }
    if (state.addType) {
      addManualAt(state.addType, p.x, p.y);
      return;
    }
    if (state.selectedId) { state.selectedId = null; updatePaletteUI(); drawGuides(); }
  }

  function onMouseDrag(e) {
    if (!dragInfo) return;
    const m = state.manual.find(x => x.id === dragInfo.id);
    if (!m) return;
    const p = e.point;
    if (dragInfo.kind === 'move') {
      m.x = p.x - dragInfo.dx;
      m.y = p.y - dragInfo.dy;
    } else if (dragInfo.kind === 'resize') {
      m.h = clamp(2 * Math.abs(p.y - m.y), 14, FONT_SIZE * 1.5);
    }
    requestRender();
  }

  function onMouseUp() { dragInfo = null; }

  // ---------------------------------------------------------------------- UI
  const $ = id => document.getElementById(id);

  function setStatus(cls, text) {
    const el = $('pieceChip');
    el.className = 'chip status ' + (cls || '');
    el.textContent = text;
  }

  function updateUI(ms) {
    const mmW = Math.max(10, Number(state.mmWidth) || 130);
    let mmH = 0;
    if (lastRes) {
      const b = lastRes.bounds;
      const pad = FONT_SIZE * 0.06;
      mmH = mmW * (b.height + pad * 2) / (b.width + pad * 2);
    }
    $('sizeChip').textContent = lastRes ? ('실물 ' + mmW + ' × ' + mmH.toFixed(0) + ' mm' + (ms != null ? ' · ' + Math.round(ms) + 'ms' : '')) : '';
    if (!lastRes) setStatus('', '문구를 입력해 주세요');
    else if (lastPieces <= 1) setStatus('ok', '한 덩어리로 연결됨 ✓');
    else setStatus('bad', '떨어진 조각 ' + lastPieces + '개 — 이어붙이기 필요');
    $('joinBtn').classList.toggle('active', !!state.autoJoin);
    $('joinBtn').textContent = state.autoJoin ? '자동 이어붙임 켜짐 ✓' : '한 번에 이어주기';
    $('downloadBtn').disabled = !lastRes;

    // 선택 편집 줄
    const sel = state.manual.find(m => m.id === state.selectedId);
    $('selRow').classList.toggle('hidden', !sel);
    if (sel) {
      document.querySelectorAll('#selDecorGrid .decor-chip').forEach(b => b.classList.toggle('active', b.dataset.type === sel.type));
    }
    updatePaletteUI();
  }

  function updatePaletteUI() {
    document.querySelectorAll('#addDecorGrid .decor-chip').forEach(b => b.classList.toggle('active', b.dataset.type === state.addType));
    $('selectModeBtn').classList.toggle('active', !state.addType);
    const hint = $('hintBar');
    let txt = '';
    if (state.addType) {
      const d = DECOR_MAP[state.addType];
      txt = '캔버스를 눌러 ' + d.name + ' 추가 · 줄 사이를 누르면 자동으로 크기 맞춤';
    } else if (state.selectedId) {
      txt = '장식을 끌어서 이동 · 오른쪽 아래 모서리로 크기 조절 · × 로 삭제';
    }
    hint.textContent = txt;
    hint.classList.toggle('hidden', !txt);
  }

  function buildChips() {
    // 글꼴
    const fg = $('fontGrid');
    let lastGroup = null;
    FONTS.forEach(f => {
      if (f.group && f.group !== lastGroup) {
        const gh = document.createElement('div');
        gh.className = 'font-group-title' + (f.group === 'yangak' ? ' yangak' : '');
        gh.textContent = FONT_GROUPS[f.group] || f.group;
        fg.appendChild(gh);
        lastGroup = f.group;
      }
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'font-btn' + (f.group === 'yangak' ? ' yangak' : ''); b.dataset.font = f.id;
      b.innerHTML = '<b>' + f.name + '</b><span>' + f.desc + '</span>';
      b.addEventListener('click', () => { selectFont(f.id).catch(() => {}); });
      fg.appendChild(b);
    });
    // 위아래 자동 연결
    const rg = $('rowModeGrid');
    ROW_MODES.forEach(m => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mode-chip'; b.dataset.mode = m.id;
      b.innerHTML = '<i>' + m.icon + '</i>' + m.name;
      b.addEventListener('click', () => {
        state.rowMode = m.id;
        document.querySelectorAll('#rowModeGrid .mode-chip').forEach(x => x.classList.toggle('active', x.dataset.mode === state.rowMode));
        requestRender();
      });
      rg.appendChild(b);
    });
    // 직접 추가 팔레트
    const ag = $('addDecorGrid');
    DECORS.forEach(d => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'decor-chip'; b.dataset.type = d.id;
      b.innerHTML = '<i>' + d.icon + '</i>' + d.name;
      b.addEventListener('click', () => {
        state.addType = d.id;
        updatePaletteUI();
      });
      ag.appendChild(b);
    });
    // 선택한 장식 모양 바꾸기
    const sg = $('selDecorGrid');
    DECORS.forEach(d => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'decor-chip'; b.dataset.type = d.id;
      b.innerHTML = '<i>' + d.icon + '</i>' + d.name;
      b.addEventListener('click', () => {
        const sel = state.manual.find(m => m.id === state.selectedId);
        if (!sel) return;
        sel.type = d.id;
        requestRender();
      });
      sg.appendChild(b);
    });
  }

  function syncUIFromState() {
    document.querySelectorAll('#fontGrid .font-btn').forEach(b => b.classList.toggle('active', b.dataset.font === state.fontId));
    document.querySelectorAll('#rowModeGrid .mode-chip').forEach(b => b.classList.toggle('active', b.dataset.mode === state.rowMode));
    document.querySelectorAll('#stickCountRow .chip').forEach(b => b.classList.toggle('active', Number(b.dataset.count) === state.sticks.count));
    $('stickOptions').style.display = state.sticks.on ? '' : 'none';
  }

  async function selectFont(id) {
    if (!FONTS.some(f => f.id === id)) return;
    state.fontId = id;
    syncUIFromState();
    const ld = $('loading'); ld.classList.remove('hidden');
    $('loadingTxt').textContent = '글꼴 준비하는 중…';
    try {
      currentFont = await loadFont(id);
      glyphCache = new Map();
      doRender();
      ld.classList.add('hidden');
    } catch (err) {
      console.error(err);
      ld.classList.add('hidden');
      setStatus('bad', '글꼴을 불러오지 못했어요');
      throw err;
    }
  }

  // ------------------------------------------------------------------ export
  function itemPathData(item) {
    if (!item) return '';
    if (item instanceof paper.CompoundPath) return item.children.map(c => c.pathData).join(' ');
    return item.pathData || '';
  }

  function buildSVGString() {
    if (!lastRes) return null;
    const b = lastRes.bounds;
    const pad = FONT_SIZE * 0.06;
    const vb = { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2 };
    const mmW = Math.max(10, Math.min(1000, Number(state.mmWidth) || 130));
    const mmH = mmW * vb.h / vb.w;
    const d = itemPathData(lastRes);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + mmW + 'mm" height="' + mmH.toFixed(2) + 'mm" viewBox="' + vb.x.toFixed(2) + ' ' + vb.y.toFixed(2) + ' ' + vb.w.toFixed(2) + ' ' + vb.h.toFixed(2) + '">\n' +
      '  <title>유어밤마켓 양각토퍼</title>\n' +
      '  <path d="' + d + '" fill="#1a1a1a" fill-rule="evenodd"/>\n' +
      '</svg>\n';
  }

  function downloadSVG() {
    const svg = buildSVGString();
    if (!svg) return;
    const first = (state.text.split('\n')[0] || '문구').trim().slice(0, 14).replace(/[\\/:*?"<>|]/g, '') || '문구';
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '양각토퍼_' + first + '.svg';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // --------------------------------------------------------------------- init
  function bindEvents() {
    let textTimer = null;
    $('textInput').value = state.text;
    $('textInput').addEventListener('input', e => {
      state.text = e.target.value;
      clearTimeout(textTimer);
      textTimer = setTimeout(requestRender, 120);
    });
    document.querySelectorAll('.quick-row .mini-chip').forEach(b => {
      b.addEventListener('click', () => {
        state.text = b.dataset.sample;
        $('textInput').value = state.text;
        requestRender();
      });
    });

    $('letterSpacing').value = state.letterSpacing;
    $('letterSpacingOut').textContent = state.letterSpacing.toFixed(2) + 'em';
    $('letterSpacing').addEventListener('input', e => { state.letterSpacing = Number(e.target.value); $('letterSpacingOut').textContent = state.letterSpacing.toFixed(2) + 'em'; requestRender(); });

    $('lineHeight').value = state.lineHeight;
    $('lineHeightOut').textContent = state.lineHeight.toFixed(2);
    $('lineHeight').addEventListener('input', e => { state.lineHeight = Number(e.target.value); $('lineHeightOut').textContent = state.lineHeight.toFixed(2); requestRender(); });

    $('autoGlyph').checked = state.autoGlyph;
    $('autoGlyph').addEventListener('change', e => { state.autoGlyph = e.target.checked; requestRender(); });

    $('bridgeScale').value = state.bridgeScale;
    $('bridgeScaleOut').textContent = state.bridgeScale.toFixed(2) + '×';
    $('bridgeScale').addEventListener('input', e => { state.bridgeScale = Number(e.target.value); $('bridgeScaleOut').textContent = state.bridgeScale.toFixed(2) + '×'; requestRender(); });

    $('maxConnectors').value = state.maxConnectors;
    $('maxConnectorsOut').textContent = state.maxConnectors + '개';
    $('maxConnectors').addEventListener('input', e => { state.maxConnectors = Number(e.target.value); $('maxConnectorsOut').textContent = state.maxConnectors + '개'; requestRender(); });

    $('selectModeBtn').addEventListener('click', () => { state.addType = null; updatePaletteUI(); });
    $('deleteSelectedBtn').addEventListener('click', deleteSelected);

    $('stickOn').checked = state.sticks.on;
    $('stickOn').addEventListener('change', e => { state.sticks.on = e.target.checked; syncUIFromState(); requestRender(); });
    document.querySelectorAll('#stickCountRow .chip').forEach(b => {
      b.addEventListener('click', () => { state.sticks.count = Number(b.dataset.count); syncUIFromState(); requestRender(); });
    });
    $('stickLength').value = state.sticks.length;
    $('stickLengthOut').textContent = state.sticks.length.toFixed(2);
    $('stickLength').addEventListener('input', e => { state.sticks.length = Number(e.target.value); $('stickLengthOut').textContent = state.sticks.length.toFixed(2); requestRender(); });
    $('stickThickness').value = state.sticks.thickness;
    $('stickThicknessOut').textContent = state.sticks.thickness.toFixed(3);
    $('stickThickness').addEventListener('input', e => { state.sticks.thickness = Number(e.target.value); $('stickThicknessOut').textContent = state.sticks.thickness.toFixed(3); requestRender(); });

    $('mmWidth').value = state.mmWidth;
    $('mmWidth').addEventListener('input', e => { state.mmWidth = Number(e.target.value) || 130; updateUI(); });

    $('downloadBtn').addEventListener('click', downloadSVG);
    $('joinBtn').addEventListener('click', () => { state.autoJoin = !state.autoJoin; requestRender(); });
    $('fitBtn').addEventListener('click', () => { if (lastRes) { fitView(); drawGuides(); } });

    window.addEventListener('keydown', e => {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { if (state.selectedId) { e.preventDefault(); deleteSelected(); } }
      if (e.key === 'Escape') { state.addType = null; state.selectedId = null; updatePaletteUI(); drawGuides(); }
    });

    const wrap = $('canvasWrap');
    const ro = new ResizeObserver(() => { if (paper.view) { fitView(); drawGuides(); } });
    ro.observe(wrap);
  }

  function initPaper() {
    const canvas = $('canvas');
    paper.setup(canvas);
    contentLayer = new paper.Layer();
    contentLayer.name = 'content';
    guideLayer = new paper.Layer();
    guideLayer.name = 'guide';
    contentLayer.activate();
    tool = new paper.Tool();
    tool.onMouseDown = onMouseDown;
    tool.onMouseDrag = onMouseDrag;
    tool.onMouseUp = onMouseUp;
  }

  async function init() {
    try {
      buildChips();
      bindEvents();
      initPaper();
      syncUIFromState();
      document.querySelectorAll('#rowModeGrid .mode-chip').forEach(x => x.classList.toggle('active', x.dataset.mode === state.rowMode));
      document.querySelectorAll('#fontGrid .font-btn').forEach(b => b.classList.toggle('active', b.dataset.font === state.fontId));
    } catch (e) {
      console.error('init step1', e);
      window.__initError = 'step1: ' + (e && e.stack || e);
    }
    try {
      await selectFont(state.fontId);
      // 첫 렌더 보장
      doRender();
      isReady = true;
      $('loading').classList.add('hidden');
    } catch (e) {
      console.error('init step2', e);
      window.__initError = 'step2: ' + (e && e.stack || e);
      $('loading').classList.add('hidden');
      setStatus('bad', '초기화 오류: ' + e.message);
    }
  }

  window.__yangak = {
    state,
    get ready() { return isReady; },
    get pieces() { return lastPieces; },
    get res() { return lastRes; },
    info() {
      if (!lastRes) return null;
      const b = lastRes.bounds;
      return {
        pieces: lastPieces,
        subpaths: (lastRes instanceof paper.CompoundPath) ? lastRes.children.length : 1,
        bounds: { x: b.x, y: b.y, w: b.width, h: b.height },
        pathLength: itemPathData(lastRes).length,
        manual: state.manual.length,
        zoom: paper.view.zoom,
        rowMode: state.rowMode,
        font: state.fontId
      };
    },
    render: doRender,
    setText(t) { state.text = t; $('textInput').value = t; doRender(); },
    setFont: selectFont,
    setRowMode(m) { state.rowMode = m; document.querySelectorAll('#rowModeGrid .mode-chip').forEach(x => x.classList.toggle('active', x.dataset.mode === m)); doRender(); },
    addManual(type, x, y) { const it = addManualAt(type, x, y); doRender(); return it; },
    exportSVG: buildSVGString,
    paper
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
