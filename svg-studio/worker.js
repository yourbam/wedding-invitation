/* 유어밤마켓 이미지 → SVG 스튜디오 · 변환 워커 */
/* global importScripts, self */
importScripts('vendor/imagetracer_v1.2.6.js', 'engine.js');

self.onmessage = function (e) {
  var msg = e.data;
  if (!msg || msg.type !== 'convert') return;
  var id = msg.id;
  try {
    var rgba = new Uint8ClampedArray(msg.buf);
    var res = self.SvgEngine.convert(rgba, msg.w, msg.h, msg.opts, function (text) {
      self.postMessage({ type: 'progress', id: id, text: text });
    });
    self.postMessage({ type: 'done', id: id, svg: res.svg, stats: res.stats });
  } catch (err) {
    self.postMessage({ type: 'error', id: id, message: (err && err.message) ? err.message : String(err) });
  }
};
