/* 2.7 "Google encrypted": everything pages keep in localStorage (notes, chats, options) is sealed with Tink AES-256-GCM through the
   PPVault bridge (key wrapped by the Android Keystore). Load first on every page. Values written before 2.7 are sealed on first read. */
(function () {
  var V = window.PPVault; if (!V || !window.Storage || Storage.prototype.__ppv) return;
  var g = Storage.prototype.getItem, s = Storage.prototype.setItem, P = 'tk1:', memo = {};
  Storage.prototype.setItem = function (k, v) { k = String(k); v = String(v); var c = V.seal(k, v); if (c) memo[k + '\u0000' + c] = v; return s.call(this, k, c || v); };
  Storage.prototype.getItem = function (k) {
    k = String(k); var r = g.call(this, k); if (r == null) return r;
    if (r.indexOf(P) !== 0) { try { var c = V.seal(k, r); if (c && c.indexOf(P) === 0) s.call(this, k, c); } catch (e) {} return r; }
    var m = memo[k + '\u0000' + r]; if (m != null) return m;
    var p = V.open(k, r); if (p == null) return null; memo[k + '\u0000' + r] = p; return p;
  };
  Storage.prototype.__ppv = 1;
  try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i), r = g.call(localStorage, k); if (r != null && r.indexOf(P) !== 0) { var c = V.seal(k, r); if (c && c.indexOf(P) === 0) s.call(localStorage, k, c); } } } catch (e) {}
})();
