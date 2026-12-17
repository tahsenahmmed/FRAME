(() => {
 const catalog = window.FRAME_CATALOG || [];
 const grid = document.getElementById('movieGrid');
 const empty = document.getElementById('emptyState');
 const search = document.getElementById('searchInput');
 const backdrop = document.getElementById('modalBackdrop');
 const toast = document.getElementById('toast');
 let activeFilter = 'All';
 let selected = null;
 let toastTimer;
 const savedKey = 'frame.saved.v1';
 const getSaved = () => { try { return JSON.parse(localStorage.getItem(savedKey) || '[]'); } catch { return []; } };
 const setSaved = ids => localStorage.setItem(savedKey, JSON.stringify(ids));
 const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function render(items) {
   grid.innerHTML = items.map((m,i) => '<article class="movie-card" data-id="' + esc(m.id) + '" style="animation-delay:' + Math.min(i*45,240) + 'ms"><div class="poster-wrap"><img loading="lazy" src="' + esc(m.poster) + '" alt="' + esc(m.title) + ' poster" onerror="this.style.opacity=\'.15\'"><span class="card-type">' + esc(m.type) + '</span><div class="poster-overlay"><span class="poster-play">▶</span></div></div><div class="card-info"><div class="card-title">' + esc(m.title) + '</div><div class="card-sub"><span>' + esc(m.year) + ' · ' + esc(m.genre) + '</span><span>★ ' + esc(m.rating) + '</span></div></div></article>').join('');
   empty.classList.toggle('hidden', items.length !== 0);
 }
 function filterCatalog() {
   const q = search.value.trim().toLowerCase();
   let items = catalog.filter(m => (activeFilter === 'All' || m.type === activeFilter) && (!q || (m.title + ' ' + m.genre + ' ' + m.year).toLowerCase().includes(q)));
   if (activeFilter === 'Saved') items = catalog.filter(m => getSaved().includes(m.id));
   render(items);
 }
 function notify(message) { toast.textContent = message; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2100); }
 function openDetails(id) {
   selected = catalog.find(m => m.id === id); if (!selected) return;
   document.getElementById('modalPoster').style.backgroundImage = "url('" + selected.poster + "')";
   document.getElementById('modalType').textContent = selected.type.toUpperCase();
   document.getElementById('modalTitle').textContent = selected.title;
   document.getElementById('modalMeta').textContent = selected.year + ' · ' + selected.genre + ' · ' + selected.runtime + ' · ★ ' + selected.rating;
   document.getElementById('modalDescription').textContent = selected.description;
   document.getElementById('saveButton').textContent = getSaved().includes(id) ? '✓ Saved to my list' : '＋ Add to my list';
   backdrop.classList.remove('hidden'); document.body.style.overflow = 'hidden';
 }
 function closeDetails() { backdrop.classList.add('hidden'); document.body.style.overflow = ''; }
 grid.addEventListener('click', e => { const card = e.target.closest('.movie-card'); if (card) openDetails(card.dataset.id); });
 document.getElementById('filters').addEventListener('click', e => { const btn = e.target.closest('[data-filter]'); if (!btn) return; activeFilter = btn.dataset.filter; document.querySelectorAll('.filter').forEach(b => b.classList.toggle('active', b === btn)); filterCatalog(); });
 search.addEventListener('input', filterCatalog);
 document.getElementById('saveButton').addEventListener('click', () => { if (!selected) return; let ids = getSaved(); ids = ids.includes(selected.id) ? ids.filter(id => id !== selected.id) : [...ids, selected.id]; setSaved(ids); document.getElementById('saveButton').textContent = ids.includes(selected.id) ? '✓ Saved to my list' : '＋ Add to my list'; notify(ids.includes(selected.id) ? 'Added to your list' : 'Removed from your list'); });
 document.getElementById('modalClose').addEventListener('click', closeDetails); document.getElementById('closeDetails').addEventListener('click', closeDetails);
 backdrop.addEventListener('click', e => { if (e.target === backdrop) closeDetails(); }); document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDetails(); });
 document.getElementById('showSaved').addEventListener('click', () => { activeFilter = 'Saved'; document.querySelectorAll('.filter').forEach(b => b.classList.remove('active')); document.getElementById('filters').querySelector('.filter').classList.add('active'); filterCatalog(); document.getElementById('browse').scrollIntoView({behavior:'smooth'}); notify(getSaved().length + ' saved title' + (getSaved().length === 1 ? '' : 's')); });
 document.getElementById('heroInfo').addEventListener('click', () => notify('FRAME brings your authorized media sources into one library.'));
 document.getElementById('menuToggle').addEventListener('click', () => { document.getElementById('browse').scrollIntoView({behavior:'smooth'}); });
 render(catalog);
})();