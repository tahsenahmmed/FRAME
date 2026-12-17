(() => {
  const STORE_KEY = "frame.sources.v1";
  const root = document.getElementById("playbackRoot");
  const TEST_MP4 = "https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4";
  const TEST_HLS = "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8";
  const RESOLVER_URL = "https://hdgawtdlquqjkxebxsat.supabase.co/functions/v1/frame-resolver";
  let discoveredSources = [];
  let player = null;
  let torrentClient = null;
  let activeTorrent = null;
  let activeItem = null;
  let videoJsPromise = null;
  let autoQueue = [];
  let autoQueueIndex = -1;

  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
  const keyFor = item => String(item.mediaType || "movie") + ":" + String(item.tmdbId || item.id);
  function readStore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch { return {}; }
  }
  function sourcesFor(item) { return readStore()[keyFor(item)] || []; }
  function writeSources(item, sources) {
    const store = readStore();
    store[keyFor(item)] = sources;
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  }
  function loadCss() {
    if (document.querySelector('link[data-videojs-css]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://vjs.zencdn.net/8.23.4/video-js.css";
    link.dataset.videojsCss = "1";
    document.head.appendChild(link);
  }
  function loadVideoJs() {
    if (window.videojs) return Promise.resolve(window.videojs);
    if (videoJsPromise) return videoJsPromise;
    videoJsPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://vjs.zencdn.net/8.23.4/video.min.js";
      script.onload = () => window.videojs ? resolve(window.videojs) : reject(new Error("Video.js did not initialize."));
      script.onerror = () => reject(new Error("Could not load the Video.js player library."));
      document.head.appendChild(script);
    });
    return videoJsPromise;
  }
  function cleanupPlayback() {
    if (activeTorrent && typeof activeTorrent.destroy === "function") {
      try { activeTorrent.destroy(); } catch {}
    }
    activeTorrent = null;
    if (torrentClient) {
      try { torrentClient.destroy(); } catch {}
      torrentClient = null;
    }
    if (player) {
      try { player.dispose(); } catch {}
      player = null;
    }
  }
  function showMessage(message, error = false) {
    const status = root.querySelector(".frame-player-status");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("is-error", error);
  }
  function playerMarkup() {
    return '<div class="frame-playback-backdrop"><section class="frame-playback" role="dialog" aria-modal="true" aria-label="FRAME video player">' +
      '<header class="frame-playback-head"><div><div class="eyebrow muted">NOW PLAYING</div><h2 class="frame-playback-title"></h2></div><button class="frame-playback-close" aria-label="Close player">×</button></header>' +
      '<div class="frame-video-wrap"><video id="frameVideo" class="video-js vjs-big-play-centered" controls playsinline preload="metadata"></video></div>' +
      '<div class="frame-player-status" role="status">Choose a source to start playback.</div>' +
      '<section class="frame-discovery"><div class="frame-discovery-head"><div><div class="frame-panel-title">AUTOMATIC DISCOVERY</div><p class="frame-source-hint">Authorized Stremio-compatible addon</p></div><div class="frame-discovery-actions"><button type="button" class="frame-auto-button">⚡ Auto-select best</button><button type="button" class="frame-discover-button">↻ Find sources</button></div></div><div class="frame-addon-settings"><label>Backend addon connection</label><p class="frame-source-hint">Connected centrally through FRAME backend. Source discovery is shared across devices; no per-device manifest setup required.</p></div><div class="frame-discovered-list"><p class="frame-no-sources">Connecting to Stremio addon…</p></div></section>' +
      '<div class="frame-source-layout"><section><div class="frame-panel-title">AVAILABLE SOURCES</div><div class="frame-source-list"></div>' +
      '<div class="frame-test-row"><button type="button" data-test="mp4">Try sample MP4</button><button type="button" data-test="hls">Try sample HLS</button></div></section>' +
      '<section class="frame-source-editor"><div class="frame-panel-title">ADD A SOURCE</div><form class="frame-source-form">' +
      '<select name="kind" aria-label="Source type"><option value="direct">Direct video / HLS URL</option><option value="magnet">Magnet link</option></select>' +
      '<input name="label" maxlength="60" placeholder="Source label (e.g. 1080p)" aria-label="Source label">' +
      '<input name="url" type="text" placeholder="https://… or magnet:?…" required aria-label="Source URL">' +
      '<button class="button button-primary" type="submit">＋ Add source</button></form>' +
      '<p class="frame-source-hint">Sources are saved on this device. Add only media you own or are authorized to access.</p></section></div>' +
      '<div class="frame-playback-foot">Direct sources require a browser-compatible format and CORS access. Browser torrents require WebRTC-capable peers.</div></section></div>';
  }
  function renderSources() {
    const list = root.querySelector(".frame-source-list");
    const sources = sourcesFor(activeItem);
    if (!sources.length) {
      list.innerHTML = '<p class="frame-no-sources">No sources added for this title yet.</p>';
      return;
    }
    list.innerHTML = sources.map((source, index) =>
      '<div class="frame-source-row"><button class="frame-source-play" type="button" data-play="' + index + '"><span>' +
      (source.kind === "magnet" ? "◈" : "▶") + '</span><span><b>' + esc(source.label || (source.kind === "magnet" ? "Torrent source" : "Direct source")) +
      '</b><small>' + (source.kind === "magnet" ? "WebTorrent / magnet" : esc(source.type || "Video URL")) + '</small></span></button>' +
      '<button class="frame-source-remove" type="button" data-remove="' + index + '" aria-label="Remove source">×</button></div>'
    ).join("");
  }
  async function probeDirectSource(source) {
    const started = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(source.url, {
        method: "GET",
        headers: { Range: "bytes=0-524287" },
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok && response.status !== 206) throw new Error("HTTP " + response.status);
      const reader = response.body && response.body.getReader ? response.body.getReader() : null;
      let bytes = 0;
      if (reader) {
        const first = await reader.read();
        if (!first.done && first.value) bytes = first.value.byteLength;
        try { await reader.cancel(); } catch {}
      }
      const elapsed = Math.max(1, performance.now() - started);
      const latency = elapsed;
      const mbps = bytes ? (bytes * 8 / 1000000) / (elapsed / 1000) : 0;
      return { source, latency, mbps, ok: true };
    } catch (error) {
      return { source, latency: Infinity, mbps: 0, ok: false, error: error.message };
    } finally {
      clearTimeout(timeout);
    }
  }
  async function autoSelectBestSource(candidates = discoveredSources) {
    const direct = candidates.filter(source => source && source.kind === "direct" && /^https?:\/\//i.test(source.url || ""));
    if (!direct.length) {
      showMessage("No probeable direct video sources are available. Magnet sources need peer connection and download measurements, so choose one manually.", true);
      return;
    }
    showMessage("Testing server latency and initial download speed…");
    const results = await Promise.all(direct.map(probeDirectSource));
    const healthy = results.filter(result => result.ok);
    if (!healthy.length) {
      showMessage("Could not measure any direct source. The servers may block browser testing (CORS) or be offline.", true);
      return;
    }
    healthy.sort((a, b) => {
      const aScore = (a.mbps || 0) * 0.75 - a.latency * 0.025;
      const bScore = (b.mbps || 0) * 0.75 - b.latency * 0.025;
      return bScore - aScore;
    });
    autoQueue = healthy.map(result => result.source);
    autoQueueIndex = 0;
    const best = healthy[0];
    const label = best.source.label || best.source.title || "Best available source";
    showMessage("Best measured source: " + label + " · " + Math.round(best.latency) + " ms response · " + (best.mbps ? best.mbps.toFixed(1) + " Mbps initial throughput" : "speed unavailable") + ". " + healthy.length + " tested source(s); fallback is enabled.");
    playDirect(best.source);
  }
  async function discoverSources() {
    const list = root.querySelector(".frame-discovered-list");
    const button = root.querySelector(".frame-discover-button");
    if (!list || !activeItem) return;
    list.innerHTML = '<p class="frame-no-sources">Querying the connected Stremio addon…</p>';
    if (button) { button.disabled = true; button.textContent = "Searching…"; }
    try {
      const params = new URLSearchParams({
        tmdbId: String(activeItem.tmdbId || ""),
        mediaType: activeItem.mediaType || "movie"
      });
      const response = await fetch(RESOLVER_URL + "?" + params.toString());
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Addon source discovery failed.");
      discoveredSources = Array.isArray(data.sources) ? data.sources : [];
      if (!discoveredSources.length) {
        list.innerHTML = '<p class="frame-no-sources">' + esc(data.notice || "The connected addon returned no sources for this title.") + '</p>';
      } else {
        list.innerHTML = discoveredSources.map((source, index) =>
          '<div class="frame-source-row"><button class="frame-source-play" type="button" data-discovered="' + index + '"><span>' +
          (source.kind === "magnet" ? "◈" : "▶") + '</span><span><b>' + esc(source.title || source.label || "Addon source") +
          '</b><small>' + esc(source.label || source.type || "Stremio addon") + (source.kind === "magnet" ? " · Torrent" : " · Direct stream") +
          '</small></span></button><span class="frame-source-remove" aria-hidden="true">' + (source.kind === "magnet" ? "MAGNET" : "HTTP") + '</span></div>'
        ).join("");
      }
      showMessage(discoveredSources.length + " source(s) returned by " + (data.provider || "the connected addon") + ".");
      if (discoveredSources.some(source => source.kind === "direct")) await autoSelectBestSource(discoveredSources);
    } catch (error) {
      discoveredSources = [];
      list.innerHTML = '<p class="frame-no-sources">' + esc(error.message || "Addon source discovery is unavailable.") + '</p>';
      showMessage(error.message || "Addon source discovery failed.", true);
    } finally {
      if (button) { button.disabled = false; button.textContent = "↻ Find sources"; }
    }
  }
  function inferMime(url) {
    const clean = url.split("?")[0].toLowerCase();
    if (clean.endsWith(".m3u8")) return "application/x-mpegURL";
    if (clean.endsWith(".webm")) return "video/webm";
    if (clean.endsWith(".ogg") || clean.endsWith(".ogv")) return "video/ogg";
    return "video/mp4";
  }
  async function ensurePlayer() {
    loadCss();
    const videojs = await loadVideoJs();
    if (!player) {
      player = videojs("frameVideo", {
        controls: true, responsive: true, fluid: true, preload: "metadata",
        playbackRates: [0.75, 1, 1.25, 1.5, 1.75, 2],
        controlBar: { pictureInPictureToggle: true }
      });
      player.on("error", () => {
        const err = player.error();
        if (autoQueueIndex >= 0 && autoQueueIndex + 1 < autoQueue.length) {
          autoQueueIndex += 1;
          const next = autoQueue[autoQueueIndex];
          showMessage("This source failed. Trying next server (" + (autoQueueIndex + 1) + "/" + autoQueue.length + ")…");
          playDirect(next, true);
          return;
        }
        autoQueue = [];
        autoQueueIndex = -1;
        showMessage(err && err.message ? err.message + " Check the format, URL, and CORS settings." : "This source could not be played. Check its format, URL, and CORS settings.", true);
      });
    }
    return player;
  }
  async function playDirect(source, isAutoFallback = false) {
    if (!isAutoFallback) {
      autoQueue = [];
      autoQueueIndex = -1;
    }
    cleanupTorrentOnly();
    showMessage("Loading direct stream…");
    try {
      const p = await ensurePlayer();
      p.src({ src: source.url, type: source.mime || inferMime(source.url) });
      p.ready(() => p.play().catch(() => showMessage("Press play to begin. Autoplay may be blocked by your browser.")));
      showMessage("Source loaded. Press play if playback does not start automatically.");
    } catch (error) { showMessage(error.message || "Unable to start the player.", true); }
  }
  function cleanupTorrentOnly() {
    if (activeTorrent) { try { activeTorrent.destroy(); } catch {} activeTorrent = null; }
    if (torrentClient) { try { torrentClient.destroy(); } catch {} torrentClient = null; }
  }
  async function playMagnet(source) {
    cleanupTorrentOnly();
    showMessage("Connecting to WebTorrent peers…");
    try {
      const module = await import("https://esm.sh/webtorrent@3.0.21/dist/webtorrent.min.js");
      const WebTorrent = module.default || module.WebTorrent;
      torrentClient = new WebTorrent();
      activeTorrent = torrentClient.add(source.url, torrent => {
        const file = torrent.files.find(f => /\.(mp4|m4v|webm|ogv|mov)$/i.test(f.name));
        if (!file) {
          showMessage("No browser-friendly video file found. Use the external magnet fallback.", true);
          return;
        }
        const video = root.querySelector("#frameVideo");
        if (!video) return;
        showMessage("Connected to " + torrent.numPeers + " peer(s). Preparing " + file.name + "…");
        file.renderTo(video, { autoplay: true }, error => {
          if (error) showMessage(error.message || "Torrent video could not be rendered.", true);
        });
      });
      activeTorrent.on("wire", () => showMessage("Connected to " + activeTorrent.numPeers + " peer(s). Buffering…"));
      activeTorrent.on("error", error => showMessage(error.message || "Torrent connection failed.", true));
      setTimeout(() => {
        if (activeTorrent && activeTorrent.numPeers === 0) {
          showMessage("No WebRTC peers found yet. This magnet may have only ordinary TCP/UDP peers; try the external client option.", true);
        }
      }, 12000);
    } catch (error) {
      showMessage("Browser torrent support could not load: " + (error.message || "unknown error"), true);
    }
  }
  function addMagnetFallback(source, foot) {
    if (!foot) return;
    foot.querySelectorAll(".frame-magnet-fallback,.frame-magnet-copy").forEach(node => node.remove());
    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "frame-magnet-fallback";
    openButton.textContent = "Open in torrent app ↗";
    openButton.addEventListener("click", () => {
      showMessage("Handing the magnet link to Android… If nothing opens, install a torrent client that supports magnet links, then try again.", false);
      window.location.href = source.url;
    });
    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "frame-magnet-copy";
    copyButton.textContent = "Copy magnet link";
    copyButton.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(source.url);
        showMessage("Magnet link copied. Open your torrent app and paste it there.");
      } catch {
        showMessage("Clipboard access is blocked. Select and copy the magnet URI from the source manager.", true);
      }
    });
    foot.appendChild(openButton);
    foot.appendChild(copyButton);
  }
  function playSource(source) {
    autoQueue = [];
    autoQueueIndex = -1;
    if (source.kind === "magnet") {
      playMagnet(source);
      addMagnetFallback(source, root.querySelector(".frame-playback-foot"));
    } else {
      const fallback = root.querySelector(".frame-magnet-fallback");
      const copy = root.querySelector(".frame-magnet-copy");
      if (fallback) fallback.remove();
      if (copy) copy.remove();
      playDirect(source);
    }
  }
  function open(item, options = {}) {
    activeItem = item;
    cleanupPlayback();
    if (options.source) {
      const existing = sourcesFor(item);
      if (!existing.some(source => source.url === options.source.url)) writeSources(item, [...existing, options.source]);
    }
    root.innerHTML = playerMarkup();
    root.querySelector(".frame-playback-title").textContent = item.title || "FRAME player";
    renderSources();
    root.querySelector(".frame-discover-button").addEventListener("click", discoverSources);
    root.querySelector(".frame-auto-button").addEventListener("click", () => autoSelectBestSource(discoveredSources.length ? discoveredSources : sourcesFor(activeItem)));
    root.querySelector(".frame-discovered-list").addEventListener("click", event => {
      const button = event.target.closest("[data-discovered]");
      if (!button) return;
      const source = discoveredSources[Number(button.dataset.discovered)];
      if (!source) return;
      playSource(source);
      const foot = root.querySelector(".frame-playback-foot");
      if (foot) {
        foot.textContent = source.kind === "magnet"
          ? "Addon result. Torrent playback depends on compatible WebRTC peers or an external torrent client. "
          : "Public-domain addon result. Verify the item's rights and playback availability. ";
        if (source.kind === "magnet") addMagnetFallback(source, foot);
      }
    });
    root.querySelector(".frame-playback-close").addEventListener("click", close);
    root.querySelector(".frame-playback-backdrop").addEventListener("click", event => {
      if (event.target.classList.contains("frame-playback-backdrop")) close();
    });
    root.querySelector(".frame-source-list").addEventListener("click", event => {
      const play = event.target.closest("[data-play]");
      const remove = event.target.closest("[data-remove]");
      if (play) {
        const source = sourcesFor(activeItem)[Number(play.dataset.play)];
        if (source) playSource(source);
      }
      if (remove) {
        const next = sourcesFor(activeItem).filter((_, i) => i !== Number(remove.dataset.remove));
        writeSources(activeItem, next);
        renderSources();
      }
    });
    root.querySelector(".frame-source-form").addEventListener("submit", event => {
      event.preventDefault();
      const form = event.currentTarget;
      const kind = form.elements.kind.value;
      const url = form.elements.url.value.trim();
      const label = form.elements.label.value.trim();
      const valid = kind === "magnet" ? url.startsWith("magnet:?") : /^https?:\/\//i.test(url);
      if (!valid) { showMessage(kind === "magnet" ? "Enter a valid magnet URI." : "Enter a valid HTTP(S) video URL.", true); return; }
      const sources = sourcesFor(activeItem);
      sources.push({ kind, url, label: label || (kind === "magnet" ? "Torrent source" : "Direct source"), mime: kind === "direct" ? inferMime(url) : "" });
      writeSources(activeItem, sources);
      form.reset();
      renderSources();
      showMessage("Source saved on this device.");
    });
    root.querySelectorAll("[data-test]").forEach(button => button.addEventListener("click", () => {
      const isHls = button.dataset.test === "hls";
      playDirect({ kind: "direct", url: isHls ? TEST_HLS : TEST_MP4, label: isHls ? "Mux HLS test stream" : "Big Buck Bunny sample", mime: isHls ? "application/x-mpegURL" : "video/mp4" });
    }));
    discoveredSources = [];
    document.body.style.overflow = "hidden";
    if (options.source) {
      showMessage("Opening your live channel…");
      playSource(options.source);
    } else if (item.tmdbId) {
      discoverSources();
      if (options.manage) root.querySelector(".frame-source-editor input[name=label]").focus();
      else if (sourcesFor(item).length) playSource(sourcesFor(item)[0]);
      else showMessage("No source saved for this title. Add an authorized source to begin playback.");
    } else {
      showMessage("Add an authorized direct video or HLS source to begin playback.");
      if (options.manage) root.querySelector(".frame-source-editor input[name=label]").focus();
    }
  }
  function close() {
    cleanupPlayback();
    root.innerHTML = "";
    document.body.style.overflow = "";
    activeItem = null;
  }
  document.addEventListener("keydown", event => { if (event.key === "Escape" && root.firstElementChild) close(); });
  window.FRAME_PLAYER = { open, close, sourcesFor };
})();