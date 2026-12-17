(() => {
  const BASE = "https://hdgawtdlquqjkxebxsat.supabase.co/functions/v1/tmdb-proxy";
  const IMAGE = "https://image.tmdb.org/t/p/";
  const genres = {
    28:"Action",12:"Adventure",16:"Animation",35:"Comedy",80:"Crime",99:"Documentary",
    18:"Drama",10751:"Family",14:"Fantasy",36:"History",27:"Horror",10402:"Music",
    9648:"Mystery",10749:"Romance",878:"Science Fiction",10770:"TV Movie",53:"Thriller",
    10752:"War",37:"Western",10759:"Action & Adventure",10762:"Kids",10763:"News",
    10764:"Reality",10765:"Sci-Fi & Fantasy",10766:"Soap",10767:"Talk",10768:"War & Politics"
  };
  async function request(path, params = {}) {
    const url = new URL(BASE + "/" + path);
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, value);
    });
    const response = await fetch(url);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.status_message || data.error || "TMDB request failed (" + response.status + ")");
    return data;
  }
  function normalize(item, forcedType) {
    const media = forcedType || item.media_type || (item.title ? "movie" : "tv");
    const ids = item.genre_ids || (item.genres || []).map(g => g.id);
    const names = item.genres ? item.genres.map(g => g.name) : ids.map(id => genres[id]).filter(Boolean);
    const documentary = ids.includes(99) || names.includes("Documentary");
    return {
      id: media + "-" + item.id,
      tmdbId: item.id,
      mediaType: media,
      title: item.title || item.name || "Untitled",
      year: (item.release_date || item.first_air_date || "").slice(0, 4) || "—",
      type: documentary ? "Documentary" : media === "tv" ? "Series" : "Film",
      genre: names.slice(0, 2).join(" / ") || "Uncategorized",
      rating: Number(item.vote_average || 0).toFixed(1),
      runtime: item.runtime ? item.runtime + " min" : item.number_of_seasons ? item.number_of_seasons + (item.number_of_seasons === 1 ? " season" : " seasons") : media === "tv" ? "Series" : "Feature film",
      poster: item.poster_path ? IMAGE + "w500" + item.poster_path : "",
      backdrop: item.backdrop_path ? IMAGE + "w1280" + item.backdrop_path : "",
      description: item.overview || "No description is available for this title.",
      popularity: item.popularity || 0
    };
  }
  async function getCatalog({ query = "", filter = "All", page = 1 } = {}) {
    let items;
    if (query.trim()) {
      const [movies, shows] = await Promise.all([
        request("search/movie", { query: query.trim(), page, include_adult: "false" }),
        request("search/tv", { query: query.trim(), page })
      ]);
      items = [
        ...(movies.results || []).map(item => normalize(item, "movie")),
        ...(shows.results || []).map(item => normalize(item, "tv"))
      ].sort((a, b) => b.popularity - a.popularity);
    } else {
      const data = await request("trending");
      items = (data.results || []).filter(item => item.media_type === "movie" || item.media_type === "tv").map(item => normalize(item));
    }
    if (filter === "Documentary") return items.filter(item => item.type === "Documentary");
    if (filter === "Film") return items.filter(item => item.mediaType === "movie" && item.type !== "Documentary");
    if (filter === "Series") return items.filter(item => item.mediaType === "tv");
    return items;
  }
  async function getDetails(item) {
    const data = await request(item.mediaType + "/" + item.tmdbId, { language: "en-US" });
    return normalize(data, item.mediaType);
  }
  window.FRAME_API = { getCatalog, getDetails };
  window.FRAME_CATALOG = [];
})();