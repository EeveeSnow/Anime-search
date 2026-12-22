"""AniList search and a small, curated home shelf."""
from functools import lru_cache
from html import unescape
import json
from pathlib import Path
import re
from time import monotonic

import requests


QUERY = """
query Search($q: String, $sort: [MediaSort], $page: Int, $genre: String,
             $format: MediaFormat, $year: Int, $ids: [Int]) {
  Page(page: $page, perPage: 24) {
    pageInfo { hasNextPage }
    media(type: ANIME, isAdult: false, search: $q, sort: $sort, idMal_in: $ids,
          genre: $genre, format: $format, seasonYear: $year) {
      id idMal title { english romaji native }
      description(asHtml: false) format episodes startDate { year }
      averageScore genres coverImage { extraLarge large } bannerImage
      externalLinks { site type url isDisabled }
      trailer { id site }
      studios(isMain: true) { nodes { name } }
    }
  }
}
"""
SORTS = {"popular": "POPULARITY_DESC", "trending": "TRENDING_DESC",
         "score": "SCORE_DESC", "newest": "START_DATE_DESC"}
FORMATS = {"TV": "TV", "MOVIE": "Movie", "OVA": "OVA", "ONA": "ONA",
           "TV_SHORT": "TV short", "SPECIAL": "Special", "MUSIC": "Music"}
GENRES = ("Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror",
          "Mecha", "Music", "Mystery", "Psychological", "Romance", "Sci-Fi",
          "Slice of Life", "Sports", "Supernatural", "Thriller")


def normalize(item):
    title = item["title"]
    cover = item.get("coverImage") or {}
    trailer = item.get("trailer") or {}
    studios = (item.get("studios") or {}).get("nodes") or []
    description = unescape(re.sub(r"<[^>]*>", "", item.get("description") or ""))
    return {
        "id": item["id"], "mal": item.get("idMal"),
        "title": title.get("english") or title["romaji"],
        "romaji": title.get("romaji"), "native": title.get("native"),
        "year": (item.get("startDate") or {}).get("year"),
        "format": item.get("format"), "episodes": item.get("episodes"),
        "score": item.get("averageScore"), "genres": item.get("genres") or [],
        "studio": ", ".join(s["name"] for s in studios if s.get("name")),
        "description": description.split("(Source:")[0].strip(),
        "cover": cover.get("extraLarge") or cover.get("large"),
        "banner": item.get("bannerImage"),
        "trailer": trailer.get("id") if trailer.get("site") == "youtube" else None,
        "streams": {link["site"]: link["url"] for link in item.get("externalLinks") or []
                    if link.get("type") == "STREAMING" and not link.get("isDisabled")
                    and (link.get("url") or "").startswith("https://")},
    }


SHIKI_QUERY = """
query($search:String, $ids:String, $page:PositiveInt) {
  animes(search:$search, ids:$ids, page:$page, limit:24) {
    malId russian description
  }
}
"""


def russian_records(variables):
    response = requests.post("https://shikimori.one/api/graphql",
                             headers={"User-Agent": "AniScope/1.0"},
                             json={"query": SHIKI_QUERY, "variables": variables},
                             timeout=(3, 5))
    response.raise_for_status()
    records = response.json()["data"]["animes"]
    return {int(row["malId"]): row for row in records if row.get("malId")}


@lru_cache(maxsize=128)
def fetch_page(query, sort, genre, media_format, year, page, time_window, russian=False):
    """Reuse successful searches within each five-minute window."""
    order = SORTS.get(sort, "SEARCH_MATCH" if query else "POPULARITY_DESC")
    variables = {"q": query or None, "sort": [order], "genre": genre or None,
                 "format": media_format or None, "year": year, "page": page}
    cyrillic = bool(re.search("[а-яё]", query, re.I))
    records = {}
    if cyrillic:
        records = russian_records({"search": query, "page": page})
        if not records:
            return {"items": [], "more": False, "offline": False}
        variables.update(q=None, ids=list(records), page=1, sort=[SORTS.get(sort, "POPULARITY_DESC")])
    # AniList treats an explicit null as a filter, unlike an omitted variable.
    variables = {key: value for key, value in variables.items() if value is not None}
    response = requests.post("https://graphql.anilist.co",
                             json={"query": QUERY, "variables": variables},
                             timeout=(3, 6))
    response.raise_for_status()
    payload = response.json()
    if payload.get("errors"):
        raise ValueError("AniList query failed")
    result = payload["data"]["Page"]
    items = [normalize(item) for item in result["media"]]
    more = result["pageInfo"]["hasNextPage"]
    if cyrillic:
        more = len(records) == 24
        if not sort:
            items.sort(key=lambda item: list(records).index(item["mal"]))
    elif russian and items:
        ids = ",".join(str(item["mal"]) for item in items if item["mal"])
        if ids:
            try:
                records = russian_records({"ids": ids})
            except (requests.RequestException, ValueError, KeyError, TypeError):
                pass  # Keep the original AniList records when translation is unavailable.
    for item in items:
        translation = records.get(item["mal"])
        if translation:
            item["ruTitle"] = translation.get("russian")
            item["ruDescription"] = re.sub(r"\[/?[a-z][^\]]*\]", "", translation.get("description") or "")
    return {"items": items, "more": more, "offline": False}


def search(query, sort, genre, media_format, year, page, russian=False):
    try:
        return fetch_page(query, sort, genre, media_format, year, page, int(monotonic() // 300), russian)
    except (requests.RequestException, ValueError, KeyError, TypeError):
        if page > 1:
            return {"error": "Could not load more titles. Try again."}, 503
        matches = [
            item for item in PICKS
            if any(query.casefold() in (item[key] or "").casefold()
                   for key in ("title", "romaji", "native", "ruTitle"))
            and (not genre or genre in item["genres"])
            and (not media_format or item["format"] == media_format)
            and (not year or item["year"] == year)
        ]
        if sort in ("score", "newest"):
            key = "score" if sort == "score" else "year"
            matches.sort(key=lambda item: item[key] or 0, reverse=True)
        return {"items": matches, "more": False, "offline": True}


PICKS = json.loads(Path(__file__).with_name("picks.json").read_text(encoding="utf-8"))
RU_PICKS = json.loads(Path(__file__).with_name("picks_ru.json").read_text(encoding="utf-8"))
for pick in PICKS:
    pick["ruTitle"], pick["ruDescription"] = RU_PICKS[str(pick["id"])]
