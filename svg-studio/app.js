/* 유어밤마켓 이미지 → SVG 스튜디오 · UI */
(function () {
  'use strict';

  var $ = function (sel) { return document.querySelector(sel); };
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  // ---------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------
  var dropZone = $('#dropZone');
  var fileInput = $('#fileInput');
  var fileInfo = $('#fileInfo');
  var fileNameEl = $('#fileName');
  var fileDimEl = $('#fileDim');
  var changeFileBtn = $('#changeFileBtn');

  var modeCards = $('#modeCards');
  var modeSub = $('#modeSub');

  var smooth = $('#smooth'), smoothOut = $('#smoothOut');
  var threshold = $('#threshold'), thresholdOut = $('#thresholdOut');
  var thresholdRow = $('#thresholdRow');
  var colors = $('#colors'), colorsOut = $('#colorsOut');
  var colorsRow = $('#colorsRow');
  var despeckle = $('#despeckle'), despeckleOut = $('#despeckleOut');
  var removeBg = $('#removeBg');
  var optTip = $('#optTip');

  var statusChip = $('#statusChip');
  var statChip = $('#statChip');
  var paletteStrip = $('#paletteStrip');

  var viewChips = $('#viewChips');
  var bgChips = $('#bgChips');
  var zoomInBtn = $('#zoomIn'), zoomOutBtn = $('#zoomOut'), zoomFitBtn = $('#zoomFit'), zoomTxt = $('#zoomOutTxt');

  var previewWrap = $('#previewWrap');
  var preview = $('#preview');
  var paneOrig = $('#paneOrig'), paneSvg = $('#paneSvg');
  var artOrig = $('#artOrig'), artSvg = $('#artSvg');
  var origImg = $('#origImg');
  var emptyState = $('#emptyState');
  var loading = $('#loading'), loadingTxt = $('#loadingTxt');
  var hintBar = $('#hintBar');

  var downloadBtn = $('#downloadBtn');
  var copyBtn = $('#copyBtn');
  var toastEl = $('#toast');

  // ---------------------------------------------------------------
  // State
  // ---------------------------------------------------------------
  var S = {
    file: null,
    img: null,
    origURL: null,
    srcW: 0, srcH: 0,
    hiW: 0, hiH: 0,
    svg: '',
    stats: null,
    token: 0,
    worker: null,
    timer: 0,
    zoom: 1,
    panX: 0, panY: 0,
    opts: { mode: 'blackline', smooth: 5, threshold: 160, despeckle: 4, colors: 8, removeBg: true }
  };

  var workerSupported = (typeof Worker !== 'undefined');
  var inlineLoaded = false;
  var hiCanvas = document.createElement('canvas');
  var hintShown = false;

  // ---------------------------------------------------------------
  // 작은 UI 헬퍼
  // ---------------------------------------------------------------
  var toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.add('hidden'); }, 2800);
  }

  function setStatus(kind, text) {
    statusChip.className = 'chip status' + (kind === 'ok' ? ' ok' : kind === 'bad' ? ' bad' : '');
    statusChip.textContent = text;
  }

  function showLoading(on, text) {
    if (on) {
      if (text) loadingTxt.textContent = text;
      loading.classList.remove('hidden');
    } else {
      loading.classList.add('hidden');
    }
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function nowStamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '_' + pad2(d.getHours()) + pad2(d.getMinutes());
  }

  // ---------------------------------------------------------------
  // 옵션 UI
  // ---------------------------------------------------------------
  function syncOptionLabels() {
    var o = S.opts;
    smoothOut.textContent = String(o.smooth);
    thresholdOut.textContent = String(o.threshold);
    colorsOut.textContent = o.colors + '색';
    var area = o.despeckle * o.despeckle * 2;
    despeckleOut.textContent = o.despeckle === 0 ? '끔' : '≈' + area + 'px²';

    var isColor = o.mode === 'color';
    modeSub.textContent = isColor ? '컬러 레이어' : '블랙라인';
    thresholdRow.classList.toggle('hidden', isColor);
    colorsRow.classList.toggle('hidden', !isColor);

    var cards = modeCards.querySelectorAll('.mode-card');
    for (var i = 0; i < cards.length; i++) {
      cards[i].classList.toggle('active', cards[i].getAttribute('data-mode') === o.mode);
    }

    if (isColor) {
      optTip.textContent = '색상 수를 줄이면 단순한 모양, 늘리면 디테일이 살아나요. “바깥 배경 지우기”는 테두리와 이어진 밝은 배경만 지워서 눈·치아·옷 안쪽 흰색은 그대로 둬요.';
    } else {
      optTip.textContent = '명암 기준값을 올리면 어두운 부분이 더 많이 남아 선이 굵어져요. 내리면 얇은 선만 남아요. “바깥 배경 지우기”는 테두리와 이어진 밝은 배경만 지워요.';
    }
  }

  function buildEngineOpts() {
    var o = S.opts;
    return {
      mode: o.mode,
      smooth: o.smooth,
      threshold: o.threshold,
      despeckle: o.despeckle,
      colors: o.colors,
      removeBg: o.removeBg
    };
  }

  // ---------------------------------------------------------------
  // 파일 넣기 / 이미지 디코딩
  // ---------------------------------------------------------------
  function computeHiSize(sw, sh) {
    var long = Math.max(sw, sh);
    var baseLong = Math.min(long, 800);
    var scale = clamp(1800 / baseLong, 2, 3);
    var hiLong = Math.max(1, Math.round(baseLong * scale));
    var k = hiLong / long;
    return { w: Math.max(1, Math.round(sw * k)), h: Math.max(1, Math.round(sh * k)) };
  }

  function handleFile(file) {
    if (!file) return;
    var okType = /^image\/(png|jpe?g)$/i.test(file.type || '') || /\.(png|jpe?g)$/i.test(file.name || '');
    if (!okType) { toast('PNG · JPG · JPEG 파일만 넣을 수 있어요'); return; }

    var url = '';
    try { url = URL.createObjectURL(file); } catch (e) { toast('파일을 읽을 수 없어요'); return; }
    if (S.origURL) { try { URL.revokeObjectURL(S.origURL); } catch (e2) {} }
    S.origURL = url;

    var img = new Image();
    img.onload = function () {
      if (S.origURL !== url) return;
      S.file = file;
      S.img = img;
      S.srcW = img.naturalWidth;
      S.srcH = img.naturalHeight;
      var hi = computeHiSize(S.srcW, S.srcH);
      S.hiW = hi.w; S.hiH = hi.h;
      S.svg = ''; S.stats = null;
      S.zoom = 1; S.panX = 0; S.panY = 0;

      origImg.src = url;
      fileNameEl.textContent = file.name;
      fileDimEl.textContent = S.srcW + ' × ' + S.srcH + 'px → 추적 ' + S.hiW + ' × ' + S.hiH + 'px';
      dropZone.classList.add('hidden');
      fileInfo.classList.remove('hidden');
      previewWrap.classList.add('has-image');
      downloadBtn.disabled = true;
      copyBtn.disabled = true;
      statChip.classList.add('hidden');
      paletteStrip.innerHTML = '';
      artSvg.innerHTML = '';
      hintBar.classList.add('hidden');
      hintShown = false;

      runConvert();
    };
    img.onerror = function () {
      if (S.origURL === url) toast('이미지를 열 수 없어요. 다른 파일을 넣어 주세요');
    };
    img.src = url;
  }

  dropZone.addEventListener('click', function () { fileInput.click(); });
  dropZone.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  changeFileBtn.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    var f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) handleFile(f);
  });

  // 페이지 어디에 놓아도 이미지 받기
  var dragDepth = 0;
  window.addEventListener('dragenter', function (e) {
    e.preventDefault();
    dragDepth++;
    dropZone.classList.add('over');
    previewWrap.classList.add('over');
  });
  window.addEventListener('dragover', function (e) {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', function (e) {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) { dropZone.classList.remove('over'); previewWrap.classList.remove('over'); }
  });
  window.addEventListener('drop', function (e) {
    e.preventDefault();
    dragDepth = 0;
    dropZone.classList.remove('over');
    previewWrap.classList.remove('over');
    var f = null;
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  });

  // ---------------------------------------------------------------
  // 변환 실행
  // ---------------------------------------------------------------
  function scheduleConvert(delay) {
    if (!S.img) return;
    clearTimeout(S.timer);
    S.timer = setTimeout(runConvert, delay === undefined ? 220 : delay);
  }

  function runConvert() {
    if (!S.img) return;
    var token = ++S.token;
    showLoading(true, '변환 준비 중…');
    setStatus('busy', '변환 중…');

    // 고해상도(2~3배 업스케일) 캔버스에 원본을 그대로 다시 그린다
    hiCanvas.width = S.hiW;
    hiCanvas.height = S.hiH;
    var ctx = hiCanvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, S.hiW, S.hiH);
    ctx.drawImage(S.img, 0, 0, S.hiW, S.hiH);

    var opts = buildEngineOpts();

    if (workerSupported) {
      try {
        if (S.worker) { try { S.worker.terminate(); } catch (e0) {} S.worker = null; }
        var imgData = ctx.getImageData(0, 0, S.hiW, S.hiH);
        var w = new Worker('worker.js?v=1');
        S.worker = w;
        w.onmessage = function (ev) {
          if (token !== S.token) return;
          var d = ev.data || {};
          if (d.type === 'progress') { showLoading(true, d.text); return; }
          if (d.type === 'done') { finishConvert(token, d.svg, d.stats); return; }
          if (d.type === 'error') { failConvert(token, d.message || '변환에 실패했어요'); return; }
        };
        w.onerror = function () {
          if (token !== S.token) return;
          // 워커를 쓸 수 없는 환경(로컬 파일 열기 등) → 메인 스레드에서 계속
          workerSupported = false;
          try { w.terminate(); } catch (e1) {}
          S.worker = null;
          runInline(token, opts);
        };
        w.postMessage({ type: 'convert', id: token, w: S.hiW, h: S.hiH, buf: imgData.data.buffer, opts: opts }, [imgData.data.buffer]);
        return;
      } catch (e2) {
        workerSupported = false;
        S.worker = null;
      }
    }
    runInline(token, opts);
  }

  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      var found = false;
      var list = document.scripts || [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].src && list[i].src.indexOf(src) !== -1) { found = true; break; }
      }
      if (found) { resolve(); return; }
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('스크립트를 불러오지 못했어요: ' + src)); };
      document.body.appendChild(s);
    });
  }

  function runInline(token, opts) {
    var chain = inlineLoaded ? Promise.resolve() : loadScriptOnce('vendor/imagetracer_v1.2.6.js').then(function () {
      return loadScriptOnce('engine.js');
    }).then(function () { inlineLoaded = true; });
    chain.then(function () {
      if (token !== S.token) return;
      return new Promise(function (res) { setTimeout(res, 40); });
    }).then(function () {
      if (token !== S.token) return;
      var ctx = hiCanvas.getContext('2d');
      var imgData = ctx.getImageData(0, 0, S.hiW, S.hiH);
      var res = window.SvgEngine.convert(imgData.data, S.hiW, S.hiH, opts, function (text) {
        if (token === S.token) showLoading(true, text);
      });
      if (token !== S.token) return;
      finishConvert(token, res.svg, res.stats);
    }).catch(function (err) {
      failConvert(token, (err && err.message) ? err.message : String(err));
    });
  }

  function finishConvert(token, svg, stats) {
    if (token !== S.token) return;
    S.svg = svg;
    S.stats = stats;
    showLoading(false);
    renderResult();
    downloadBtn.disabled = false;
    copyBtn.disabled = false;

    var colorCount = (stats.colors && stats.colors.length) ? stats.colors.length : 1;
    setStatus('ok', '변환 완료 · 패스 ' + stats.pathCount + '개');
    statChip.textContent = '추적 ' + stats.width + '×' + stats.height + ' · ' +
      (stats.mode === 'color' ? colorCount + '색' : '단색') + ' · ' +
      (stats.svgBytes / 1024).toFixed(1) + 'KB · ' + (stats.elapsedMs / 1000).toFixed(1) + '초';
    statChip.classList.remove('hidden');

    // 색상 칩
    paletteStrip.innerHTML = '';
    if (stats.mode === 'color' && stats.colors && stats.colors.length) {
      for (var i = 0; i < stats.colors.length; i++) {
        var c = stats.colors[i];
        var sw = document.createElement('span');
        sw.className = 'sw';
        sw.style.background = c.hex;
        sw.title = c.hex + ' · ' + c.pct + '%';
        var lb = document.createElement('i');
        lb.textContent = c.hex.replace('#', '').toUpperCase();
        sw.appendChild(lb);
        paletteStrip.appendChild(sw);
      }
    } else {
      var sw2 = document.createElement('span');
      sw2.className = 'sw sw-mono';
      sw2.style.background = '#000000';
      sw2.title = '#000000 · 단색 커팅용';
      var lb2 = document.createElement('i');
      lb2.textContent = '000000 · 단색';
      sw2.appendChild(lb2);
      paletteStrip.appendChild(sw2);
    }

    if (!hintShown) {
      hintShown = true;
      hintBar.textContent = '휠로 확대 · 끌어서 이동 · 두 번 누르면 크게 보기';
      hintBar.classList.remove('hidden');
      setTimeout(function () { hintBar.classList.add('hidden'); }, 6000);
    }
  }

  function failConvert(token, msg) {
    if (token !== S.token) return;
    showLoading(false);
    setStatus('bad', '변환 실패');
    toast(msg || '변환에 실패했어요');
  }

  // ---------------------------------------------------------------
  // 미리보기 렌더링 + 줌/팬
  // ---------------------------------------------------------------
  function renderResult() {
    if (!S.svg) { artSvg.innerHTML = ''; return; }
    artSvg.innerHTML = S.svg;
    var svgEl = artSvg.querySelector('svg');
    if (svgEl) {
      svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      svgEl.style.width = '100%';
      svgEl.style.height = '100%';
      svgEl.style.display = 'block';
    }
    layoutAll();
  }

  function paneVisible(pane) {
    return pane && pane.offsetParent !== null;
  }

  function layoutAll() {
    if (!S.img) return;
    var panes = [paneOrig, paneSvg];
    for (var i = 0; i < panes.length; i++) {
      var pane = panes[i];
      if (!paneVisible(pane)) continue;
      var r = pane.getBoundingClientRect();
      var pw = r.width, ph = r.height;
      if (pw < 20 || ph < 20) continue;
      var pad = 30;
      var fit = Math.min((pw - pad) / S.hiW, (ph - pad) / S.hiH);
      if (!(fit > 0)) fit = 0.01;
      var w = S.hiW * fit * S.zoom;
      var h = S.hiH * fit * S.zoom;
      var art = pane.querySelector('.art');
      if (!art) continue;
      art.style.width = w + 'px';
      art.style.height = h + 'px';
      art.style.transform = 'translate(' + S.panX + 'px,' + S.panY + 'px)';
    }
    zoomTxt.textContent = Math.round(S.zoom * 100) + '%';
    preview.style.cursor = S.zoom > 1.001 ? 'grab' : 'default';
  }

  function setZoom(z) {
    z = clamp(z, 1, 12);
    if (z <= 1.01) { z = 1; S.panX = 0; S.panY = 0; }
    S.zoom = z;
    layoutAll();
  }

  function setView(view) {
    preview.setAttribute('data-view', view);
    var chips = viewChips.querySelectorAll('.chip');
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('active', chips[i].getAttribute('data-view') === view);
    S.zoom = 1; S.panX = 0; S.panY = 0;
    requestAnimationFrame(layoutAll);
  }

  function setBg(bg) {
    preview.classList.remove('bg-checker', 'bg-white', 'bg-dark');
    preview.classList.add('bg-' + bg);
    var chips = bgChips.querySelectorAll('.chip');
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('active', chips[i].getAttribute('data-bg') === bg);
  }

  viewChips.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-view]') : null;
    if (btn) setView(btn.getAttribute('data-view'));
  });
  bgChips.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-bg]') : null;
    if (btn) setBg(btn.getAttribute('data-bg'));
  });

  zoomInBtn.addEventListener('click', function () { setZoom(S.zoom * 1.25); });
  zoomOutBtn.addEventListener('click', function () { setZoom(S.zoom / 1.25); });
  zoomFitBtn.addEventListener('click', function () { setZoom(1); });

  previewWrap.addEventListener('wheel', function (e) {
    if (!S.img) return;
    e.preventDefault();
    var factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setZoom(S.zoom * factor);
  }, { passive: false });

  previewWrap.addEventListener('dblclick', function (e) {
    if (!S.img) return;
    e.preventDefault();
    if (S.zoom > 1.01) setZoom(1);
    else { setZoom(2.5); }
  });

  // 끌어서 이동
  var drag = null;
  preview.addEventListener('pointerdown', function (e) {
    if (!S.img || S.zoom <= 1.001) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: S.panX, py: S.panY };
    try { preview.setPointerCapture(e.pointerId); } catch (err) {}
    preview.style.cursor = 'grabbing';
    e.preventDefault();
  });
  preview.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    S.panX = drag.px + (e.clientX - drag.x);
    S.panY = drag.py + (e.clientY - drag.y);
    layoutAll();
  });
  function endDrag(e) {
    if (!drag) return;
    if (e && e.pointerId !== undefined && e.pointerId !== drag.id) return;
    drag = null;
    preview.style.cursor = S.zoom > 1.001 ? 'grab' : 'default';
  }
  preview.addEventListener('pointerup', endDrag);
  preview.addEventListener('pointercancel', endDrag);
  origImg.addEventListener('dragstart', function (e) { e.preventDefault(); });

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(function () { layoutAll(); }).observe(previewWrap);
  }
  window.addEventListener('resize', function () { layoutAll(); });

  // ---------------------------------------------------------------
  // 다운로드 / 복사
  // ---------------------------------------------------------------
  function svgFileName() {
    var n = (S.file && S.file.name) ? S.file.name : 'image';
    return n.replace(/\.[^.]+$/, '') + '.svg';
  }
  function stamp() { return nowStamp(); }

  function downloadSvg() {
    if (!S.svg) return;
    var blob = new Blob([S.svg], { type: 'image/svg+xml;charset=utf-8' });
    var name = svgFileName();
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    toast('SVG 저장 · ' + name + ' (' + (blob.size / 1024).toFixed(1) + 'KB)');
  }

  function copySvg() {
    if (!S.svg) return;
    var done = function () { toast('SVG 코드를 복사했어요 (' + (S.svg.length / 1024).toFixed(1) + 'KB)'); };
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = S.svg;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      if (ok) done(); else toast('복사가 안 돼요. SVG 다운로드를 눌러 주세요');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(S.svg).then(done, fallback);
    } else {
      fallback();
    }
  }

  downloadBtn.addEventListener('click', downloadSvg);
  copyBtn.addEventListener('click', copySvg);

  // ---------------------------------------------------------------
  // 옵션 이벤트
  // ---------------------------------------------------------------
  modeCards.addEventListener('click', function (e) {
    var card = e.target.closest ? e.target.closest('.mode-card') : null;
    if (!card) return;
    var m = card.getAttribute('data-mode');
    if (m === S.opts.mode) return;
    S.opts.mode = m;
    syncOptionLabels();
    scheduleConvert(60);
  });

  smooth.addEventListener('input', function () { S.opts.smooth = +smooth.value; syncOptionLabels(); scheduleConvert(); });
  threshold.addEventListener('input', function () { S.opts.threshold = +threshold.value; syncOptionLabels(); scheduleConvert(); });
  colors.addEventListener('input', function () { S.opts.colors = +colors.value; syncOptionLabels(); scheduleConvert(); });
  despeckle.addEventListener('input', function () { S.opts.despeckle = +despeckle.value; syncOptionLabels(); scheduleConvert(); });
  removeBg.addEventListener('change', function () { S.opts.removeBg = removeBg.checked; scheduleConvert(40); });

  // ---------------------------------------------------------------
  // 초기화
  // ---------------------------------------------------------------
  function init() {
    smooth.value = S.opts.smooth;
    threshold.value = S.opts.threshold;
    colors.value = S.opts.colors;
    despeckle.value = S.opts.despeckle;
    removeBg.checked = S.opts.removeBg;
    syncOptionLabels();
    setView('result');
    setBg('checker');
    setStatus('', '이미지를 넣어 주세요');
    statChip.classList.add('hidden');
  }

  init();
})();
