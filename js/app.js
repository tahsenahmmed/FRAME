(() => {
  const grid = document.getElementById("movieGrid");
  const empty = document.getElementById("emptyState");
  const search = document.getElementById("searchInput");
  const backdrop = document.getElementById("modalBackdrop");
  const toast = document.getElementById("toast");
  const savedKey = "frame.saved.v2";
  let activeFilter = "All";
  let selected = null;
  let currentItems = [];
  let toastTimer;
  let requestNumber = 0;
  let searchTimer;

  const getSaved = () => {
    try { return JSON.parse(localStorage.getItem(savedKey) || "[]"); }
    catch { return []; }
  };
  const setSaved = items => localStorage.setItem(savedKey, JSON.stringify(items));
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
  function notify(message) {
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2100);
  }
  function setStatus(message, isError = false) {
    grid.innerHTML = "";
    empty.classList.remove("hidden");
    empty.querySelector("h3").textContent = isError ? "Couldn't load titles" : message;
    empty.querySelector("p").textContent = isError
      ? "Check your connection and try again."
      : "FRAME is fetching the latest catalog from TMDB.";
  }
  function render(items) {
    currentItems = items;
    grid.innerHTML = items.map((m, i) => '<article class="movie-card" data-id="' + esc(m.id) + '" style="animation-delay:' + Math.min(i * 35, 240) + 'ms"><div class="poster-wrap">' +
      (m.poster ? '<img loading="lazy" src="' + esc(m.poster) + '" alt="' + esc(m.title) + ' poster" onerror="this.style.opacity=\'.15\'">' : '<div class="poster-fallback">FRAME</div>') +
      '<span class="card-type">' + esc(m.type) + '</span><div class="poster-overlay"><span class="poster-play">▶</span></div></div><div class="card-info"><div class="card-title">' +
      esc(m.title) + '</div><div class="card-sub"><span>' + esc(m.year) + ' · ' + esc(m.genre) + '</span><span>★ ' + esc(m.rating) + '</span></div></div></article>'
    ).join("");
    empty.classList.toggle("hidden", items.length !== 0);
    if (!items.length) {
      empty.querySelector("h3").textContent = "No titles found";
      empty.querySelector("p").textContent = "Try another search or choose a different category.";
    }
  }
  async function loadCatalog() {
    const id = ++requestNumber;
    setStatus("Loading your collection…");
    try {
      const items = await window.FRAME_API.getCatalog({ query: search.value.trim(), filter: activeFilter });
      if (id !== requestNumber) return;
      render(items);
    } catch (error) {
      if (id !== requestNumber) return;
      setStatus(error.message || "TMDB is temporarily unavailable.", true);
      console.error("FRAME catalog:", error);
    }
  }
  function showSaved() {
    const items = getSaved();
    render(items);
    document.getElementById("browse").scrollIntoView({ behavior: "smooth" });
    notify(items.length + " saved title" + (items.length === 1 ? "" : "s"));
  }
  function openDetails(item) {
    selected = item;
    document.getElementById("modalPoster").style.backgroundImage = item.poster ? "url('" + item.poster + "')" : "none";
    document.getElementById("modalType").textContent = item.type.toUpperCase() + " · TMDB";
    document.getElementById("modalTitle").textContent = item.title;
    document.getElementById("modalMeta").textContent = item.year + " · " + item.genre + " · ★ " + item.rating;
    document.getElementById("modalDescription").textContent = item.description;
    document.getElementById("saveButton").textContent = getSaved().some(saved => saved.id === item.id) ? "✓ Saved to my list" : "＋ Add to my list";
    document.getElementById("watchButton").onclick = () => window.FRAME_PLAYER.open(selected);
    document.getElementById("sourcesButton").onclick = () => window.FRAME_PLAYER.open(selected, { manage: true });
    backdrop.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    window.FRAME_API.getDetails(item).then(details => {
      if (selected && selected.id === item.id) {
        selected = { ...item, ...details };
        document.getElementById("modalDescription").textContent = details.description;
        document.getElementById("modalMeta").textContent = details.year + " · " + details.genre + " · " + details.runtime + " · ★ " + details.rating;
        if (details.backdrop) document.getElementById("modalPoster").style.backgroundImage = "url('" + details.backdrop + "')";
      }
    }).catch(error => console.warn("FRAME detail lookup:", error));
  }
  function closeDetails() {
    backdrop.classList.add("hidden");
    document.body.style.overflow = "";
    selected = null;
  }

  grid.addEventListener("click", event => {
    const card = event.target.closest(".movie-card");
    if (!card) return;
    const item = currentItems.find(m => m.id === card.dataset.id);
    if (item) openDetails(item);
  });
  document.getElementById("filters").addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;
    activeFilter = button.dataset.filter;
    document.querySelectorAll(".filter").forEach(b => b.classList.toggle("active", b === button));
    loadCatalog();
  });
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadCatalog, 260);
  });
  document.getElementById("saveButton").addEventListener("click", () => {
    if (!selected) return;
    const saved = getSaved();
    const exists = saved.some(item => item.id === selected.id);
    const next = exists ? saved.filter(item => item.id !== selected.id) : [selected, ...saved];
    setSaved(next);
    document.getElementById("saveButton").textContent = exists ? "＋ Add to my list" : "✓ Saved to my list";
    notify(exists ? "Removed from your list" : "Added to your list");
  });
  document.getElementById("modalClose").addEventListener("click", closeDetails);
  document.getElementById("closeDetails").addEventListener("click", closeDetails);
  backdrop.addEventListener("click", event => { if (event.target === backdrop) closeDetails(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeDetails(); });
  document.getElementById("showSaved").addEventListener("click", showSaved);
  document.getElementById("heroInfo").addEventListener("click", () => notify("FRAME uses TMDB metadata and supports authorized video sources."));
  document.getElementById("menuToggle").addEventListener("click", () => document.getElementById("browse").scrollIntoView({ behavior: "smooth" }));
  loadCatalog();
})();