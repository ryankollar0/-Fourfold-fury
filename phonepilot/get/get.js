(function () {
  "use strict";

  var FALLBACK = {
    versionName: "2.13",
    apkName: "WonderAssistant-2.13.apk",
    apkSize: 22578571,
    apkSha256: "07c332d7d6b50b0d4b493f83b909e6f8868615e8431f20fa28704c1abbdca97f"
  };

  var SHARE_URL = "https://ryankollar0.github.io/-Fourfold-fury/phonepilot/get/";
  var IOS_URL = "https://ryankollar0.github.io/-Fourfold-fury/phonepilot/ios/";
  var APK_BASE = "https://ryankollar0.github.io/-Fourfold-fury/phonepilot/";

  function $(id) { return document.getElementById(id); }

  function detectExtra() {
    var ua = navigator.userAgent || "";
    if (/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)) {
      document.documentElement.classList.add("ios-not-safari");
    }
  }

  function formatSize(bytes) {
    if (!bytes || bytes < 0) return "";
    var mb = bytes / 1000000;
    return (Math.round(mb * 10) / 10).toFixed(1) + " MB";
  }

  function apkNameFrom(data) {
    if (data && data.apkUrl) {
      var file = String(data.apkUrl).split("?")[0].split("#")[0].split("/").pop();
      if (file && /\.apk$/i.test(file)) return file;
    }
    if (data && data.versionName) return "WonderAssistant-" + data.versionName + ".apk";
    return FALLBACK.apkName;
  }

  function normalize(data) {
    data = data || {};
    return {
      versionName: data.versionName || FALLBACK.versionName,
      apkName: apkNameFrom(data),
      apkSize: typeof data.apkSize === "number" ? data.apkSize : FALLBACK.apkSize,
      apkSha256: data.apkSha256 || ""
    };
  }

  function escapeText(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function applyVersion(info, source) {
    var link = $("apk-link");
    var state = $("version-state");
    var ver = $("apk-version");
    var size = $("apk-size");
    var sha = $("apk-sha");
    var href = "../" + info.apkName;
    if (link) {
      link.setAttribute("href", href);
      link.setAttribute("download", info.apkName);
    }
    if (ver) ver.textContent = info.versionName;
    if (size) size.textContent = formatSize(info.apkSize);
    if (sha) {
      if (info.apkSha256) {
        sha.hidden = false;
        sha.innerHTML = "sha256: <code>" + escapeText(info.apkSha256) + "</code>";
      } else {
        sha.hidden = true;
        sha.textContent = "";
      }
    }
    if (state) {
      state.setAttribute("data-source", source);
      state.setAttribute("data-version", info.versionName);
      state.setAttribute("data-apk", info.apkName);
    }
    if (source === "fetch" || source === "fallback") {
      document.body.classList.add("is-ready");
    }
    renderQr("qr-android", APK_BASE + info.apkName);
  }

  function loadVersion() {
    return fetch("../version.json", { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("bad status");
        return res.json();
      })
      .then(function (data) {
        applyVersion(normalize(data), "fetch");
      })
      .catch(function () {
        applyVersion(FALLBACK, "fallback");
      });
  }

  function renderQr(slotId, text) {
    var slot = $(slotId);
    if (!slot) return;
    if (typeof qrcodegen === "undefined" || !qrcodegen.QrCode) return;
    try {
      var qr = qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.MEDIUM);
      var n = qr.size;
      var border = 2;
      var dim = n + border * 2;
      var parts = [];
      var y, x;
      for (y = 0; y < n; y++) {
        for (x = 0; x < n; x++) {
          if (qr.getModule(x, y)) parts.push("M" + (x + border) + "," + (y + border) + "h1v1h-1z");
        }
      }
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 " + dim + " " + dim);
      svg.setAttribute("width", "132");
      svg.setAttribute("height", "132");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "QR code linking to " + text);
      var bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      bg.setAttribute("width", "100%");
      bg.setAttribute("height", "100%");
      bg.setAttribute("fill", "#ffffff");
      svg.appendChild(bg);
      var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", parts.join(""));
      path.setAttribute("fill", "#000000");
      svg.appendChild(path);
      while (slot.firstChild) slot.removeChild(slot.firstChild);
      slot.appendChild(svg);
    } catch (err) {
      /* leave any fallback image in place */
    }
  }

  detectExtra();
  applyVersion(FALLBACK, "pending");
  renderQr("qr-ios", IOS_URL);
  renderQr("qr-share-live", SHARE_URL);
  loadVersion();
})();
