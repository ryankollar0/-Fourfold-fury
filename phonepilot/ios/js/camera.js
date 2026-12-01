/* Camera "what am I looking at": getUserMedia preview, capture a still, send to a vision cloud model. */
(function (root) {
  'use strict';
  var stream = null;

  function $(id) { return document.getElementById(id); }

  function supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }

  function start() {
    if (!supported()) return Promise.reject(new Error('This browser can’t use the camera.'));
    return stop().then(function () {
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    }).then(function (s) {
      stream = s;
      var v = $('camVideo');
      if (v) {
        v.srcObject = s;
        v.classList.remove('hidden');
        var off = $('camOff'); if (off) off.classList.add('hidden');
        var img = $('camShot'); if (img) img.classList.add('hidden');
        var p = v.play(); if (p && p.catch) p.catch(function () {});
      }
      return s;
    });
  }
  function stop() {
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    var v = $('camVideo');
    if (v) { v.srcObject = null; v.classList.add('hidden'); }
    var off = $('camOff'); if (off) off.classList.remove('hidden');
    return Promise.resolve();
  }
  function capture() {
    var v = $('camVideo'), c = $('camCanvas');
    if (!v || !c || !v.videoWidth) return Promise.reject(new Error('The camera isn’t ready yet.'));
    var w = v.videoWidth, h = v.videoHeight;
    // cap long side to 1280 to keep the payload small
    var scale = Math.min(1, 1280 / Math.max(w, h));
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    var ctx = c.getContext('2d');
    ctx.drawImage(v, 0, 0, c.width, c.height);
    var dataUrl = c.toDataURL('image/jpeg', 0.82);
    var img = $('camShot');
    if (img) { img.src = dataUrl; img.classList.remove('hidden'); }
    if (v) v.classList.add('hidden');
    var m = dataUrl.match(/^data:(image\/\w+);base64,(.+)$/);
    return Promise.resolve({ mime: m[1], data: m[2], dataUrl: dataUrl, width: c.width, height: c.height });
  }

  root.WonderCam = { start: start, stop: stop, capture: capture, supported: supported, get active() { return !!stream; } };
})(typeof window !== 'undefined' ? window : this);
