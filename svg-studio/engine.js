/* 유어밤마켓 이미지 → SVG 스튜디오 · 변환 코어 엔진
 *
 * 브라우저 메인 스레드와 Web Worker 모두에서 동작한다 (self.SvgEngine).
 * 곡선 추적은 ImageTracer 1.2.6 (public domain, Andras Jankovics)을 사용한다.
 * 사용 전에 self.ImageTracer 가 로드되어 있어야 한다.
 *
 * 흐름: 업스케일된 RGBA → (배경 후보 flood-fill) → 블러(가우시안 근사) →
 *       블랙라인: 명암 임계값 이진화 → 티끌 제거 → ImageTracer 곡선 추적
 *       컬러:    색상 추출(median-cut + k-means) → 색상 배정 → 티끌 정리 → 색상별 곡선 추적
 */
(function (root) {
  'use strict';

  var Engine = {};

  // ---------------------------------------------------------------
  // 0. 공통 유틸
  // ---------------------------------------------------------------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function clamp255(v) { return v < 0 ? 0 : (v > 255 ? 255 : v); }

  function hex2(n) {
    n = clamp(Math.round(n), 0, 255);
    var s = n.toString(16);
    return s.length < 2 ? '0' + s : s;
  }
  function rgbToHex(r, g, b) { return '#' + hex2(r) + hex2(g) + hex2(b); }

  function fmt1(v) {
    var n = Math.round(v * 10) / 10;
    if (n === 0) n = 0; // -0 방지
    return '' + n;
  }

  // ---------------------------------------------------------------
  // 1. 3-pass 박스 블러 (가우시안 근사) — Float32Array 평면 한 장
  // ---------------------------------------------------------------
  function boxBlurH(src, dst, w, h, r) {
    var win = 2 * r + 1;
    var inv = 1 / win;
    var y, x, k, sum, row, xx;
    for (y = 0; y < h; y++) {
      row = y * w;
      sum = 0;
      for (k = -r; k <= r; k++) {
        xx = k < 0 ? 0 : (k >= w ? w - 1 : k);
        sum += src[row + xx];
      }
      for (x = 0; x < w; x++) {
        dst[row + x] = sum * inv;
        var ox = x - r; if (ox < 0) ox = 0;
        var ix = x + r + 1; if (ix >= w) ix = w - 1;
        sum += src[row + ix] - src[row + ox];
      }
    }
  }

  function boxBlurV(src, dst, w, h, r) {
    var win = 2 * r + 1;
    var inv = 1 / win;
    var x, y, k, sum, yy;
    for (x = 0; x < w; x++) {
      sum = 0;
      for (k = -r; k <= r; k++) {
        yy = k < 0 ? 0 : (k >= h ? h - 1 : k);
        sum += src[yy * w + x];
      }
      for (y = 0; y < h; y++) {
        dst[y * w + x] = sum * inv;
        var oy = y - r; if (oy < 0) oy = 0;
        var iy = y + r + 1; if (iy >= h) iy = h - 1;
        sum += src[iy * w + x] - src[oy * w + x];
      }
    }
  }

  function blurPlane(plane, tmp, w, h, sigma) {
    if (!(sigma > 0.74)) return;
    // 3번 박스 블러의 표준편차 ≈ sqrt(r^2 + r)
    var r = Math.round((Math.sqrt(1 + 4 * sigma * sigma) - 1) / 2);
    if (r < 1) r = 1;
    for (var pass = 0; pass < 3; pass++) {
      boxBlurH(plane, tmp, w, h, r);
      boxBlurV(tmp, plane, w, h, r);
    }
  }

  // ---------------------------------------------------------------
  // 2. 전처리: 흰 배경 합성 + 배경 후보 flood-fill + 스무딩 블러
  // ---------------------------------------------------------------
  function floodFromBorder(cand, w, h) {
    var N = w * h;
    var bg = new Uint8Array(N);
    var queue = new Int32Array(N);
    var head = 0, tail = 0, p, x, y;
    for (x = 0; x < w; x++) {
      p = x;
      if (cand[p] && !bg[p]) { bg[p] = 1; queue[tail++] = p; }
      p = (h - 1) * w + x;
      if (cand[p] && !bg[p]) { bg[p] = 1; queue[tail++] = p; }
    }
    for (y = 0; y < h; y++) {
      p = y * w;
      if (cand[p] && !bg[p]) { bg[p] = 1; queue[tail++] = p; }
      p = y * w + w - 1;
      if (cand[p] && !bg[p]) { bg[p] = 1; queue[tail++] = p; }
    }
    while (head < tail) {
      p = queue[head++];
      x = p % w; y = (p - x) / w;
      if (x > 0 && cand[p - 1] && !bg[p - 1]) { bg[p - 1] = 1; queue[tail++] = p - 1; }
      if (x < w - 1 && cand[p + 1] && !bg[p + 1]) { bg[p + 1] = 1; queue[tail++] = p + 1; }
      if (y > 0 && cand[p - w] && !bg[p - w]) { bg[p - w] = 1; queue[tail++] = p - w; }
      if (y < h - 1 && cand[p + w] && !bg[p + w]) { bg[p + w] = 1; queue[tail++] = p + w; }
    }
    return bg;
  }

  Engine.prepare = function (rgba, w, h, opts) {
    var N = w * h;
    var r = new Float32Array(N), g = new Float32Array(N), b = new Float32Array(N);
    var opaque = new Uint8Array(N);
    var cand = new Uint8Array(N);
    var i, p, a;

    for (i = 0; i < N; i++) {
      p = i * 4; a = rgba[p + 3];
      if (a >= 128) {
        opaque[i] = 1;
        r[i] = rgba[p]; g[i] = rgba[p + 1]; b[i] = rgba[p + 2];
      } else {
        // 투명 영역은 흰색으로 합성(배경 후보)
        opaque[i] = 0;
        r[i] = 255; g[i] = 255; b[i] = 255;
      }
    }

    // 배경 후보(블러 전 원본 색 기준): 아주 밝고 채도가 낮은 픽셀, 또는 투명 픽셀
    for (i = 0; i < N; i++) {
      if (!opaque[i]) { cand[i] = 1; continue; }
      var rr = r[i], gg = g[i], bb = b[i];
      var mx = rr > gg ? (rr > bb ? rr : bb) : (gg > bb ? gg : bb);
      var mn = rr < gg ? (rr < bb ? rr : bb) : (gg < bb ? gg : bb);
      cand[i] = (mn >= 180 && (mx - mn) <= 44) ? 1 : 0;
    }
    var bgMask = floodFromBorder(cand, w, h);

    // 스무딩 블러 (컬러 모드는 팔레트를 원본 색으로 먼저 뽑고 나서 호출)
    var sigma = opts.sigma || 0;
    if (sigma > 0.74) Engine.blurPlanes({ r: r, g: g, b: b }, w, h, sigma, N);
    return { w: w, h: h, r: r, g: g, b: b, opaque: opaque, bgMask: bgMask };
  };

  Engine.blurPlanes = function (P, w, h, sigma, N) {
    if (!(sigma > 0.74)) return;
    var tmp = new Float32Array(N);
    blurPlane(P.r, tmp, w, h, sigma);
    blurPlane(P.g, tmp, w, h, sigma);
    blurPlane(P.b, tmp, w, h, sigma);
  };

  // ---------------------------------------------------------------
  // 3. 작은 연결 요소 정리
  // ---------------------------------------------------------------
  // mask: Uint8Array(0/1). target 값(1 또는 0)의 4-연결 요소 중 minArea 미만을
  // fillValue 로 바꾼다. target=0(빈칸)일 때는 테두리에 닿은 요소(바깥 배경)는 건드리지 않는다.
  function filterComponents(mask, w, h, target, minArea, fillValue, comp, stack) {
    var N = w * h;
    var changed = 0;
    for (var start = 0; start < N; start++) {
      if (mask[start] !== target) continue;
      var sp = 0, cp = 0, touches = false;
      stack[sp++] = start; mask[start] = 2; // 2 = 탐색 중/방문됨
      while (sp > 0) {
        var p = stack[--sp];
        comp[cp++] = p;
        var x = p % w, y = (p - x) / w;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true;
        if (x > 0 && mask[p - 1] === target) { mask[p - 1] = 2; stack[sp++] = p - 1; }
        if (x < w - 1 && mask[p + 1] === target) { mask[p + 1] = 2; stack[sp++] = p + 1; }
        if (y > 0 && mask[p - w] === target) { mask[p - w] = 2; stack[sp++] = p - w; }
        if (y < h - 1 && mask[p + w] === target) { mask[p + w] = 2; stack[sp++] = p + w; }
      }
      var act = target === 1 ? (cp < minArea) : (cp < minArea && !touches);
      var v = act ? fillValue : 2; // 2 = 살아남음(다시 스캔하지 않도록)
      for (var k = 0; k < cp; k++) mask[comp[k]] = v;
      if (act) changed++;
    }
    for (var z = 0; z < N; z++) if (mask[z] === 2) mask[z] = target;
    return changed;
  }

  // ---------------------------------------------------------------
  // 4. 컬러 양산화 (5비트 색상 히스토그램 + k-means++ 시드 → k-means)
  // ---------------------------------------------------------------
  function extractPalette(P, valid, K) {
    var N = P.w * P.h;
    var r = P.r, g = P.g, b = P.b;
    var i, k;

    K = clamp(Math.round(K), 2, 12);
    var BINS = 32768; // 32 x 32 x 32
    var cnt = new Uint32Array(BINS);
    var sr = new Float64Array(BINS), sg = new Float64Array(BINS), sb = new Float64Array(BINS);
    var totalValid = 0;

    for (i = 0; i < N; i++) {
      if (!valid[i]) continue;
      totalValid++;
      var rr = clamp255(r[i]) | 0, gg = clamp255(g[i]) | 0, bb = clamp255(b[i]) | 0;
      var key = ((rr >> 3) << 10) | ((gg >> 3) << 5) | (bb >> 3);
      cnt[key]++; sr[key] += rr; sg[key] += gg; sb[key] += bb;
    }
    if (!totalValid) return [];

    var keys = [];
    for (i = 0; i < BINS; i++) if (cnt[i] > 0) keys.push(i);
    var M = keys.length;

    // 빈 중심(평균 색)
    var kr = new Float64Array(M), kg = new Float64Array(M), kb = new Float64Array(M), kw = new Float64Array(M);
    for (i = 0; i < M; i++) {
      var kk = keys[i];
      kw[i] = cnt[kk];
      kr[i] = sr[kk] / cnt[kk]; kg[i] = sg[kk] / cnt[kk]; kb[i] = sb[kk] / cnt[kk];
    }

    // k-means++ 방식의 결정론적 초기 시드: 가장 큰 색 → (무게 × 거리²) 최대 색 반복
    var seeds = [];
    var bestI = 0;
    for (i = 1; i < M; i++) if (kw[i] > kw[bestI]) bestI = i;
    seeds.push([kr[bestI], kg[bestI], kb[bestI]]);
    var d2 = new Float64Array(M);
    for (i = 0; i < M; i++) {
      var dr = kr[i] - kr[bestI], dg = kg[i] - kg[bestI], db = kb[i] - kb[bestI];
      d2[i] = dr * dr + dg * dg + db * db;
    }
    while (seeds.length < K) {
      var bi = -1, bs = 0;
      for (i = 0; i < M; i++) {
        var score = d2[i] * kw[i];
        if (score > bs) { bs = score; bi = i; }
      }
      if (bi < 0) break;
      var ns = [kr[bi], kg[bi], kb[bi]];
      seeds.push(ns);
      for (i = 0; i < M; i++) {
        var dr2 = kr[i] - ns[0], dg2 = kg[i] - ns[1], db2 = kb[i] - ns[2];
        var dd = dr2 * dr2 + dg2 * dg2 + db2 * db2;
        if (dd < d2[i]) d2[i] = dd;
      }
    }

    // k-means 반복 (빈을 가중치로)
    var Kc = seeds.length;
    var accR = new Float64Array(Kc), accG = new Float64Array(Kc), accB = new Float64Array(Kc), accW = new Float64Array(Kc);
    for (var iter = 0; iter < 12; iter++) {
      accR.fill(0); accG.fill(0); accB.fill(0); accW.fill(0);
      for (i = 0; i < M; i++) {
        var bj = 0, bd = 1e15;
        for (k = 0; k < Kc; k++) {
          var er = seeds[k][0] - kr[i], eg = seeds[k][1] - kg[i], eb = seeds[k][2] - kb[i];
          var d = er * er + eg * eg + eb * eb;
          if (d < bd) { bd = d; bj = k; }
        }
        accR[bj] += kr[i] * kw[i]; accG[bj] += kg[i] * kw[i]; accB[bj] += kb[i] * kw[i]; accW[bj] += kw[i];
      }
      for (k = 0; k < Kc; k++) {
        if (accW[k] > 0) {
          seeds[k][0] = accR[k] / accW[k]; seeds[k][1] = accG[k] / accW[k]; seeds[k][2] = accB[k] / accW[k];
        }
      }
    }

    var pal = [];
    for (k = 0; k < Kc; k++) {
      if (accW[k] > 0) pal.push({ r: seeds[k][0], g: seeds[k][1], b: seeds[k][2], n: accW[k] });
    }

    // 아주 비슷한 색은 합치기 (맨해튼 거리 14 미만)
    var merged = true;
    while (merged && pal.length > 1) {
      merged = false;
      for (i = 0; i < pal.length && !merged; i++) {
        for (var j = i + 1; j < pal.length; j++) {
          var md = Math.abs(pal[i].r - pal[j].r) + Math.abs(pal[i].g - pal[j].g) + Math.abs(pal[i].b - pal[j].b);
          if (md < 14) {
            var na = pal[i].n + pal[j].n;
            if (na > 0) {
              pal[i].r = (pal[i].r * pal[i].n + pal[j].r * pal[j].n) / na;
              pal[i].g = (pal[i].g * pal[i].n + pal[j].g * pal[j].n) / na;
              pal[i].b = (pal[i].b * pal[i].n + pal[j].b * pal[j].n) / na;
            }
            pal[i].n = na;
            pal.splice(j, 1);
            merged = true;
            break;
          }
        }
      }
    }

    pal = pal.filter(function (p) { return p.n > 0; });
    pal.sort(function (a, b3) { return b3.n - a.n; });
    return pal;
  }

  // 가장 가까운 팔레트 색으로 배정 (5비트 색상 키 캐시로 빠르게)
  function assignColors(P, valid, pal) {
    var N = P.w * P.h, r = P.r, g = P.g, b = P.b;
    var idx = new Uint8Array(N);
    idx.fill(255); // 255 = 배경/그리지 않음
    var cache = new Int8Array(32768);
    cache.fill(-1);
    var K = pal.length;
    var i, j;
    for (i = 0; i < N; i++) {
      if (!valid[i]) continue;
      var rr = clamp255(r[i]) | 0, gg = clamp255(g[i]) | 0, bb = clamp255(b[i]) | 0;
      var key = ((rr >> 3) << 10) | ((gg >> 3) << 5) | (bb >> 3);
      var k = cache[key];
      if (k < 0) {
        var best = 0, bd = 1e15;
        for (j = 0; j < K; j++) {
          var dr = pal[j].r - rr, dg = pal[j].g - gg, db = pal[j].b - bb;
          var d = dr * dr + dg * dg + db * db;
          if (d < bd) { bd = d; best = j; }
        }
        k = best; cache[key] = k;
      }
      idx[i] = k;
    }
    return idx;
  }

  // 다수결 필터 — 색상 경계의 잔물결·돌기·앞티경계 띠를 색 추가 없이 매끈하게
  // radius 1 = 3x3 (5표 이상), radius 2 = 5x5 (13표 이상)
  function majorityFilter(idx, w, h, K, passes, radius) {
    if (passes <= 0) return;
    var rad = radius || 1;
    var need = rad === 1 ? 5 : 13;
    var N = w * h;
    var out = new Uint8Array(N);
    var cnt = new Int32Array(K + 1);
    var side = 2 * rad + 1;
    for (var pass = 0; pass < passes; pass++) {
      out.set(idx);
      for (var y = rad; y < h - rad; y++) {
        var row = y * w;
        for (var x = rad; x < w - rad; x++) {
          var p = row + x;
          cnt.fill(0);
          for (var dy = -rad; dy <= rad; dy++) {
            var o = p + dy * w - rad;
            for (var dx = 0; dx < side; dx++) {
              var v = idx[o + dx];
              if (v < K) cnt[v]++; else cnt[K]++;
            }
          }
          var best = -1, bestN = 0;
          for (var j = 0; j <= K; j++) { if (cnt[j] > bestN) { bestN = cnt[j]; best = j; } }
          if (bestN >= need) out[p] = (best === K) ? 255 : best;
        }
      }
      idx.set(out);
    }
  }

  // 얐은 띠(안티앨리어싱 혼합색 띠·잔가지) 제거: (2r+1)x(2r+1) 창이 모두 같은 색인 '속성' 픽셀을
  // 남기고, 나머지는 이웃에서부터 다시 채운다(= 색열림 + 영역 성장).
  function thinRegionCleanup(idx, w, h, K, rad) {
    if (!(rad > 0)) return;
    var N = w * h;
    var side = 2 * rad + 1;
    var core = new Uint8Array(N);
    var y, x, p, dy, dx, v, ok, o;
    for (y = rad; y < h - rad; y++) {
      var row = y * w;
      for (x = rad; x < w - rad; x++) {
        p = row + x; v = idx[p];
        ok = 1;
        for (dy = -rad; dy <= rad && ok; dy++) {
          o = p + dy * w - rad;
          for (dx = 0; dx < side; dx++) {
            if (idx[o + dx] !== v) { ok = 0; break; }
          }
        }
        core[p] = ok;
      }
    }
    var unc = new Uint8Array(N);
    var list = new Int32Array(N), n = 0;
    for (p = 0; p < N; p++) {
      if (core[p]) continue;
      x = p % w; y = (p - x) / w;
      if (x < rad || y < rad || x >= w - rad || y >= h - rad) continue;
      unc[p] = 1; list[n++] = p;
    }
    var cnt = new Int32Array(K + 1);
    for (var it = 0; it < 10 && n > 0; it++) {
      var changed = 0;
      for (var t = 0; t < n; t++) {
        p = list[t];
        if (!unc[p]) continue;
        x = p % w; y = (p - x) / w;
        cnt.fill(0);
        var nb = 0, q;
        if (x > 0) { q = p - 1; if (!unc[q]) { v = idx[q]; cnt[v < K ? v : K]++; nb++; } }
        if (x < w - 1) { q = p + 1; if (!unc[q]) { v = idx[q]; cnt[v < K ? v : K]++; nb++; } }
        if (y > 0) { q = p - w; if (!unc[q]) { v = idx[q]; cnt[v < K ? v : K]++; nb++; } }
        if (y < h - 1) { q = p + w; if (!unc[q]) { v = idx[q]; cnt[v < K ? v : K]++; nb++; } }
        if (!nb) continue;
        var bv = -1, bn = 0;
        for (var j = 0; j <= K; j++) if (cnt[j] > bn) { bn = cnt[j]; bv = j; }
        if (bv >= 0) { idx[p] = (bv === K) ? 255 : bv; unc[p] = 0; changed++; }
      }
      if (!changed) break;
    }
  }

  // 색상 지도에서 minArea 미만의 작은 조각을 이웃 색으로 흡수
  function cleanIndexMap(idx, w, h, minArea, K) {
    var N = w * h;
    var comp = new Int32Array(N), stack = new Int32Array(N);
    var seen = new Uint8Array(N);
    var nb = new Int32Array(K + 1);
    for (var start = 0; start < N; start++) {
      if (seen[start]) continue;
      var c = idx[start];
      if (c >= K) continue; // 255 = 배경
      var sp = 0, cp = 0;
      stack[sp++] = start; seen[start] = 1;
      nb.fill(0);
      while (sp > 0) {
        var p = stack[--sp]; comp[cp++] = p;
        var x = p % w, y = (p - x) / w;
        var q, v;
        if (x > 0) {
          q = p - 1; v = idx[q];
          if (v === c) { if (!seen[q]) { seen[q] = 1; stack[sp++] = q; } }
          else if (v < K) nb[v]++; else if (v === 255) nb[K]++;
        }
        if (x < w - 1) {
          q = p + 1; v = idx[q];
          if (v === c) { if (!seen[q]) { seen[q] = 1; stack[sp++] = q; } }
          else if (v < K) nb[v]++; else if (v === 255) nb[K]++;
        }
        if (y > 0) {
          q = p - w; v = idx[q];
          if (v === c) { if (!seen[q]) { seen[q] = 1; stack[sp++] = q; } }
          else if (v < K) nb[v]++; else if (v === 255) nb[K]++;
        }
        if (y < h - 1) {
          q = p + w; v = idx[q];
          if (v === c) { if (!seen[q]) { seen[q] = 1; stack[sp++] = q; } }
          else if (v < K) nb[v]++; else if (v === 255) nb[K]++;
        }
      }
      if (cp < minArea) {
        var bestV = c, bestN = 0;
        for (var j = 0; j <= K; j++) {
          if (nb[j] > bestN) { bestN = nb[j]; bestV = (j === K) ? 255 : j; }
        }
        for (var k = 0; k < cp; k++) idx[comp[k]] = bestV;
      }
    }
  }

  // ---------------------------------------------------------------
  // 5. ImageTracer 파이프라인 (색인 배열 → 궤적 레이어)
  // ---------------------------------------------------------------
  // mask(0/1) → 색인 배열: 앞면 0, 배경 -1 → (h+2)x(w+2) 중첩 배열
  function buildIndexedFromMask(mask, w, h) {
    var H = h + 2, W = w + 2;
    var arr = new Array(H);
    var pad = new Array(W);
    for (var i = 0; i < W; i++) pad[i] = -1;
    arr[0] = pad.slice();
    for (var y = 0; y < h; y++) {
      var row = new Array(W);
      row[0] = -1;
      var off = y * w;
      for (var x = 0; x < w; x++) row[x + 1] = mask[off + x] ? 0 : -1;
      row[W - 1] = -1;
      arr[y + 1] = row;
    }
    arr[H - 1] = pad.slice();
    return arr;
  }

  // 색인 지도(idx: 0..K-1, 255=배경) → (h+2)x(w+2) 중첩 배열
  function buildIndexedFromMap(idx, w, h) {
    var H = h + 2, W = w + 2;
    var arr = new Array(H);
    var pad = new Array(W);
    for (var i = 0; i < W; i++) pad[i] = -1;
    arr[0] = pad.slice();
    for (var y = 0; y < h; y++) {
      var row = new Array(W);
      row[0] = -1;
      var off = y * w;
      for (var x = 0; x < w; x++) {
        var v = idx[off + x];
        row[x + 1] = v === 255 ? -1 : v;
      }
      row[W - 1] = -1;
      arr[y + 1] = row;
    }
    arr[H - 1] = pad.slice();
    return arr;
  }

  // 한 색(cnum)의 궤적 레이어를 만든다: layeringstep → pathscan → internodes → tracepaths
  function traceColor(arr, w, h, cnum, top) {
    var IT = root.ImageTracer;
    if (!IT) throw new Error('ImageTracer가 로드되지 않았어요');
    var ii = { array: arr, palette: [], width: w, height: h };
    var layer0 = IT.layeringstep(ii, cnum);
    var paths = IT.pathscan(layer0, top.pathomit);
    var ins = IT.internodes(paths, top);
    return IT.batchtracepaths(ins, top.ltres, top.qtres);
  }

  // 궤적 레이어 → SVG path d 문자열 배열 (외곽선 + 반대 방향 구멍)
  function buildPathD(layer, pathnum) {
    var smp = layer[pathnum];
    if (!smp || smp.isholepath || !smp.segments || !smp.segments.length) return '';
    var segs = smp.segments;
    var d = 'M' + fmt1(segs[0].x1) + ' ' + fmt1(segs[0].y1);
    var k, s;
    for (k = 0; k < segs.length; k++) {
      s = segs[k];
      if (s.x3 !== undefined) d += 'Q' + fmt1(s.x2) + ' ' + fmt1(s.y2) + ' ' + fmt1(s.x3) + ' ' + fmt1(s.y3);
      else d += 'L' + fmt1(s.x2) + ' ' + fmt1(s.y2);
    }
    d += 'Z';
    var hc = smp.holechildren || [];
    for (var h = 0; h < hc.length; h++) {
      var hs = layer[hc[h]];
      if (!hs || !hs.segments || !hs.segments.length) continue;
      var hsegs = hs.segments;
      var last = hsegs[hsegs.length - 1];
      if (last.x3 !== undefined) d += 'M' + fmt1(last.x3) + ' ' + fmt1(last.y3);
      else d += 'M' + fmt1(last.x2) + ' ' + fmt1(last.y2);
      for (k = hsegs.length - 1; k >= 0; k--) {
        s = hsegs[k];
        if (s.x3 !== undefined) d += 'Q' + fmt1(s.x2) + ' ' + fmt1(s.y2) + ' ' + fmt1(s.x1) + ' ' + fmt1(s.y1);
        else d += 'L' + fmt1(s.x1) + ' ' + fmt1(s.y1);
      }
      d += 'Z';
    }
    return d;
  }

  function layerToPaths(layer) {
    var paths = [], subpaths = 0, nodes = 0;
    for (var i = 0; i < layer.length; i++) {
      var smp = layer[i];
      if (!smp || smp.isholepath || !smp.segments || !smp.segments.length) continue;
      var d = buildPathD(layer, i);
      if (!d) continue;
      var holes = smp.holechildren ? smp.holechildren.length : 0;
      paths.push(d);
      subpaths += 1 + holes;
      nodes += smp.segments.length;
      for (var h = 0; h < holes; h++) {
        var hs = layer[smp.holechildren[h]];
        if (hs && hs.segments) nodes += hs.segments.length;
      }
    }
    return { paths: paths, subpaths: subpaths, nodes: nodes };
  }

  function composeSvg(w, h, layers) {
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '">'];
    for (var li = 0; li < layers.length; li++) {
      var L = layers[li];
      if (!L.paths.length) continue;
      for (var i = 0; i < L.paths.length; i++) {
        out.push('<path fill="' + L.fill + '" fill-rule="evenodd" d="' + L.paths[i] + '"/>');
      }
    }
    out.push('</svg>');
    return out.join('\n') + '\n';
  }

  // ---------------------------------------------------------------
  // 6. 모드별 실행
  // ---------------------------------------------------------------
  function traceTop(o) {
    return {
      ltres: o.ltres,
      qtres: o.qtres,
      pathomit: 2,
      rightangleenhance: true,
      linefilter: false
    };
  }

  Engine.runBlackline = function (P, o, progress) {
    var w = P.w, h = P.h, N = w * h;
    var r = P.r, g = P.g, b = P.b, bg = P.bgMask, op = P.opaque;
    var thr = o.threshold, removeBg = o.removeBg;
    var mask = new Uint8Array(N);
    var i, fg = 0;

    for (i = 0; i < N; i++) {
      if (!op[i]) continue;
      if (removeBg && bg[i]) continue;
      if (0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i] < thr) { mask[i] = 1; fg++; }
    }

    progress('선 다듬는 중…');
    var minArea = o.minArea | 0;
    if (minArea > 0 && fg > 0) {
      var comp = new Int32Array(N), stack = new Int32Array(N);
      filterComponents(mask, w, h, 1, minArea, 0, comp, stack);
      progress('티끌 정리 중…');
      filterComponents(mask, w, h, 0, minArea, 1, comp, stack);
    }

    progress('곡선으로 바꾸는 중…');
    var arr = buildIndexedFromMask(mask, w, h);
    var top = traceTop(o);
    var layer = traceColor(arr, w, h, 0, top);
    var res = layerToPaths(layer);
    var svg = composeSvg(w, h, [{ fill: '#000000', paths: res.paths }]);
    return {
      svg: svg,
      stats: {
        pathCount: res.paths.length,
        subpathCount: res.subpaths,
        nodeCount: res.nodes,
        colors: [{ hex: '#000000', pct: fg ? Math.round((fg / N) * 1000) / 10 : 0 }],
        inkPixels: fg
      }
    };
  };

  Engine.runColor = function (P, o, progress, prePalette) {
    var w = P.w, h = P.h, N = w * h;
    var op = P.opaque, bg = P.bgMask, removeBg = o.removeBg;
    var valid = new Uint8Array(N);
    var i, count = 0;
    for (i = 0; i < N; i++) {
      if (!op[i]) continue;
      if (removeBg && bg[i]) continue;
      valid[i] = 1; count++;
    }
    if (!count) {
      return { svg: composeSvg(w, h, []), stats: { pathCount: 0, subpathCount: 0, nodeCount: 0, colors: [], inkPixels: 0 } };
    }

    var pal = prePalette;
    if (!pal) {
      progress('색상 뽑는 중…');
      pal = extractPalette(P, valid, o.colors);
    }
    if (!pal.length) {
      return { svg: composeSvg(w, h, []), stats: { pathCount: 0, subpathCount: 0, nodeCount: 0, colors: [], inkPixels: 0 } };
    }

    progress('색상별로 나누는 중…');
    var idx = assignColors(P, valid, pal);
    majorityFilter(idx, w, h, pal.length, 1, 1);
    thinRegionCleanup(idx, w, h, pal.length, o.thinRad);
    majorityFilter(idx, w, h, pal.length, o.majPasses, 1);
    var minArea = o.minArea | 0;
    if (minArea > 0) cleanIndexMap(idx, w, h, minArea, pal.length);

    // 최종 픽셀 수 기준 내림차순 재정렬 (큰 면 먼저 → 작은 디테일이 위에)
    var K = pal.length;
    var counts = new Int32Array(K);
    for (i = 0; i < N; i++) { var v = idx[i]; if (v < K) counts[v]++; }
    var order = [];
    for (i = 0; i < K; i++) if (counts[i] > 0) order.push(i);
    order.sort(function (a, b) { return counts[b] - counts[a]; });
    var newPal = [];
    var remap = new Int8Array(K);
    remap.fill(-1);
    for (i = 0; i < order.length; i++) { remap[order[i]] = i; newPal.push(pal[order[i]]); }
    var K2 = newPal.length;
    for (i = 0; i < N; i++) {
      var vv = idx[i];
      if (vv < K) idx[i] = remap[vv] < 0 ? 255 : remap[vv];
    }
    if (!K2) {
      return { svg: composeSvg(w, h, []), stats: { pathCount: 0, subpathCount: 0, nodeCount: 0, colors: [], inkPixels: 0 } };
    }

    progress('곡선으로 바꾸는 중…');
    var arr = buildIndexedFromMap(idx, w, h);
    var top = traceTop(o);
    var layers = [], totalPaths = 0, totalSub = 0, totalNodes = 0, colors = [];
    var ink = 0;
    for (i = 0; i < N; i++) if (idx[i] < K2) ink++;

    for (var cnum = 0; cnum < K2; cnum++) {
      var layer = traceColor(arr, w, h, cnum, top);
      var res = layerToPaths(layer);
      var hex = rgbToHex(newPal[cnum].r, newPal[cnum].g, newPal[cnum].b);
      layers.push({ fill: hex, paths: res.paths });
      totalPaths += res.paths.length;
      totalSub += res.subpaths;
      totalNodes += res.nodes;
      colors.push({ hex: hex, pct: ink ? Math.round((counts[order[cnum]] / ink) * 1000) / 10 : 0 });
    }

    var svg = composeSvg(w, h, layers);
    return {
      svg: svg,
      stats: {
        pathCount: totalPaths,
        subpathCount: totalSub,
        nodeCount: totalNodes,
        colors: colors,
        inkPixels: ink
      }
    };
  };

  // ---------------------------------------------------------------
  // 7. 옵션 정리 + 진입점
  // ---------------------------------------------------------------
  function normalizeOpts(opts) {
    opts = opts || {};
    var mode = opts.mode === 'color' ? 'color' : 'blackline';
    var smooth = clamp(Math.round(+opts.smooth || 0), 0, 10);
    var threshold = clamp(Math.round(+opts.threshold || 160), 20, 250);
    var despeckle = clamp(Math.round(+opts.despeckle || 0), 0, 10);
    var colors = clamp(Math.round(+opts.colors || 8), 2, 12);
    var removeBg = opts.removeBg !== false;
    // 두 모드 모두 블러로 계단·잔물결을 없앤 뒤 곡선으로 다시 잇는다
    var sigma = mode === 'blackline' ? (0.46 * smooth) : (0.3 * smooth);
    var ltres = mode === 'blackline' ? (0.7 + smooth * 0.05) : (0.9 + smooth * 0.1);   // 허용 오차² (px², 1800px 추적 기준)
    var qtres = mode === 'blackline' ? (0.7 + smooth * 0.13) : (1.2 + smooth * 0.3);
    var majPasses = mode === 'color' ? Math.round(smooth * 0.2) : 0;
    var thinRad = mode === 'color' ? (smooth >= 3 ? 2 : (smooth >= 1 ? 1 : 0)) : 0;
    var minArea = despeckle * despeckle * 2; // px²
    return {
      mode: mode, smooth: smooth, threshold: threshold, despeckle: despeckle,
      colors: colors, removeBg: removeBg, sigma: sigma,
      ltres: ltres, qtres: qtres, minArea: minArea, majPasses: majPasses, thinRad: thinRad
    };
  }
  Engine.normalizeOpts = normalizeOpts;

  Engine.convert = function (rgba, w, h, opts, progress) {
    progress = progress || function () {};
    var now = (root.performance && root.performance.now) ? function () { return root.performance.now(); } : function () { return Date.now(); };
    var t0 = now();
    var o = normalizeOpts(opts);
    progress('이미지 다듬는 중…');
    var res;
    if (o.mode === 'color') {
      // 1) 블러 전 원본 색으로 팔레트 추출  2) 블러로 경계를 매끈하게  3) 색 배정
      var P = Engine.prepare(rgba, w, h, { sigma: 0 });
      var N = w * h, valid = new Uint8Array(N), i, count = 0;
      for (i = 0; i < N; i++) {
        if (!P.opaque[i]) continue;
        if (o.removeBg && P.bgMask[i]) continue;
        valid[i] = 1; count++;
      }
      var pal = count ? extractPalette(P, valid, o.colors) : [];
      if (pal.length && o.sigma > 0.74) Engine.blurPlanes(P, w, h, o.sigma, N);
      res = Engine.runColor(P, o, progress, pal);
    } else {
      var Pb = Engine.prepare(rgba, w, h, { sigma: o.sigma });
      res = Engine.runBlackline(Pb, o, progress);
    }
    res.stats.width = w;
    res.stats.height = h;
    res.stats.svgBytes = res.svg.length;
    res.stats.elapsedMs = Math.round(now() - t0);
    res.stats.mode = o.mode;
    return res;
  };

  root.SvgEngine = Engine;
})(typeof self !== 'undefined' ? self : this);
