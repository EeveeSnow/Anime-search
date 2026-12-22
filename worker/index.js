// The build supplies the Flask-rendered pages, static assets, and shared search data.
const { picks, formats, genres, sorts, anilistQuery, shikiQuery, entities } = catalog;
const cache = new Map();
const fold = (text) => (text ?? "").toLowerCase().replaceAll("ß", "ss").replaceAll("ς", "σ");
const json = (body, status = 200) => Response.json(body, { status });
const getInteger = (value) => /^[-+]?\d+$/.test(value?.trim() ?? "") ? Number(value) : NaN;

function descriptionText(description) {
  return (description ?? "").replace(/<[^>]*>/g, "").replace(
    /&(#x[\da-f]+;?|#\d+;?|[a-z][\da-z]*;?)/gi,
    (match, entity) => {
      if (entity.startsWith("#")) {
        const hex = entity[1].toLowerCase() === "x";
        const code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
          ? String.fromCodePoint(code) : "\ufffd";
      }
      for (let length = entity.length; length > 0; length--) {
        const prefix = entity.slice(0, length);
        if (Object.hasOwn(entities, prefix)) return entities[prefix] + entity.slice(length);
      }
      return match;
    },
  ).split("(Source:")[0].trim();
}

function normalize(media) {
  const { title, trailer, coverImage, startDate, studios } = media;
  const streams = Object.fromEntries((media.externalLinks ?? [])
    .filter(({ type, isDisabled, url }) => type === "STREAMING" && !isDisabled && url?.startsWith("https://"))
    .map(({ site, url }) => [site, url]));
  return {
    id: media.id,
    mal: media.idMal ?? null,
    title: title.english || title.romaji,
    romaji: title.romaji ?? null,
    native: title.native ?? null,
    year: startDate?.year ?? null,
    format: media.format ?? null,
    episodes: media.episodes ?? null,
    score: media.averageScore ?? null,
    genres: media.genres ?? [],
    studio: (studios?.nodes ?? []).map(({ name }) => name).filter(Boolean).join(", "),
    description: descriptionText(media.description),
    cover: coverImage?.extraLarge || coverImage?.large || null,
    banner: media.bannerImage ?? null,
    trailer: trailer?.site === "youtube" ? trailer.id : null,
    streams,
  };
}

async function graphql(url, query, variables, timeout, headers = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`Catalog returned HTTP ${response.status}`);
  const result = await response.json();
  if (result.errors || !result.data) throw new Error("Catalog query failed");
  return result.data;
}

async function russianRecords(variables) {
  const { animes } = await graphql("https://shikimori.one/api/graphql", shikiQuery, variables, 5000,
    { "User-Agent": "AniScope/1.0" });
  return new Map(animes.filter(({ malId }) => malId).map((row) => [Number(row.malId), row]));
}

async function fetchPage({ q, sort, genre, format, year, page }, ru) {
  const cyrillic = /[а-яё]/i.test(q);
  const variables = { sort: [sorts[sort] ?? (q ? "SEARCH_MATCH" : "POPULARITY_DESC")], page };
  if (q) variables.q = q;
  if (genre) variables.genre = genre;
  if (format) variables.format = format;
  if (year) variables.year = year;

  let records = new Map();
  if (cyrillic) {
    records = await russianRecords({ search: q, page });
    if (records.size === 0) return { items: [], more: false, offline: false };
    delete variables.q;
    variables.ids = [...records.keys()];
    variables.page = 1;
    variables.sort = [sorts[sort] ?? "POPULARITY_DESC"];
  }
  const { Page: result } = await graphql("https://graphql.anilist.co", anilistQuery, variables, 6000);
  const items = result.media.map(normalize);
  if (cyrillic && !sort) {
    items.sort((a, b) => variables.ids.indexOf(a.mal) - variables.ids.indexOf(b.mal));
  } else if (ru && !cyrillic) {
    const ids = items.map(({ mal }) => mal).filter(Boolean).join(",");
    if (ids) {
      try {
        records = await russianRecords({ ids });
      } catch {
        // Keep the original AniList records when translation is unavailable.
      }
    }
  }
  for (const item of items) {
    const translation = records.get(item.mal);
    if (translation) {
      item.ruTitle = translation.russian ?? null;
      item.ruDescription = (translation.description ?? "").replace(/\[\/?[a-z][^\]]*\]/g, "");
    }
  }
  return { items, more: cyrillic ? records.size === 24 : result.pageInfo.hasNextPage, offline: false };
}

async function search(params, ru) {
  const q = (params.get("q") ?? "").trim();
  const sort = params.get("sort") ?? "";
  const genre = params.get("genre") ?? "";
  const format = params.get("format") ?? "";
  const year = params.get("year") ? getInteger(params.get("year")) : null;
  const page = params.has("page") ? getInteger(params.get("page")) : 1;
  if ([...q].length > 120 || (sort && !Object.hasOwn(sorts, sort)) ||
      (genre && !genres.includes(genre)) || (format && !Object.hasOwn(formats, format)) ||
      (year !== null && !(year >= 1900 && year <= new Date().getUTCFullYear() + 1)) ||
      !(page >= 1 && page <= 1000)) {
    return json({ error: "Check the search text, filters and page number." }, 400);
  }
  const key = JSON.stringify([q, sort, genre, format, year, page, ru, Math.floor(Date.now() / 300_000)]);
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return json(cached);
  }
  try {
    const result = await fetchPage({ q, sort, genre, format, year, page }, ru);
    cache.set(key, result);
    if (cache.size > 128) cache.delete(cache.keys().next().value);
    return json(result);
  } catch {
    if (page > 1) return json({ error: "Could not load more titles. Try again." }, 503);
    const query = fold(q);
    const items = picks.filter((item) =>
      [item.title, item.romaji, item.native, item.ruTitle].some((title) => fold(title).includes(query)) &&
      (!genre || item.genres.includes(genre)) &&
      (!format || item.format === format) &&
      (!year || item.year === year));
    if (sort === "score" || sort === "newest") {
      const field = sort === "score" ? "score" : "year";
      items.sort((a, b) => (b[field] ?? 0) - (a[field] ?? 0));
    }
    return json({ items, more: false, offline: true });
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const ru = /(?:^|;\s*)lang=ru(?:;|$)/.test(request.headers.get("Cookie") ?? "");
    const head = request.method === "HEAD";
    const read = head || request.method === "GET";
    const post = request.method === "POST";
    if (path === "/api/anime" && read) {
      const response = await search(url.searchParams, ru);
      return head ? new Response(null, response) : response;
    }
    const asset = Object.hasOwn(assets, path) && assets[path];
    if (asset && read) {
      return new Response(head ? null : Uint8Array.from(atob(asset[1]), (byte) => byte.charCodeAt(0)), {
        headers: { "Content-Type": asset[0], "Cache-Control": "public, max-age=3600" },
      });
    }
    const design = path === "/" ? 1 : /^\/(\d+)\/?$/.exec(path)?.[1];
    const html = pages[`${ru ? "ru" : "en"}/${Number(design)}`];
    const legacy = /^\/search:(.+)$/.exec(path);
    if ((post && html) || ((post || read) && legacy)) {
      let query = legacy ? legacy[1] : "";
      if (legacy) {
        try {
          query = decodeURIComponent(query);
        } catch {
          return new Response("Invalid search URL", { status: 400 });
        }
      }
      if (post) {
        const form = await request.formData().catch(() => null);
        const userQuery = form?.get("search");
        if (typeof userQuery === "string") query = userQuery;
      }
      const target = new URL(legacy ? "/" : `/${Number(design)}`, url);
      target.searchParams.set("q", query);
      return new Response(null, { status: 302, headers: { Location: target.pathname + target.search } });
    }
    if (html && read) {
      return new Response(head ? null : html, {
        headers: { "Content-Type": "text/html; charset=utf-8", Vary: "Cookie" },
      });
    }
    if (html || legacy || asset || path === "/api/anime") {
      return new Response("Method not allowed", {
        status: 405, headers: { Allow: html || legacy ? "GET, HEAD, POST" : "GET, HEAD" },
      });
    }
    return new Response("Not found", { status: 404 });
  },
};
