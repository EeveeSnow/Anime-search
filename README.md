# AniScope

Run the Flask app with Python 3.10 or later.

```sh
python -m pip install -r requirements.txt
python view.py
```

Open [localhost](http://127.0.0.1:5000/). The layers button switches designs and keeps the query, filters and active collection. Press `/` to focus search and Escape to dismiss details. Bookmarks live in this browser's local storage for the current origin.

| Page | Layout |
| --- | --- |
| [1](http://127.0.0.1:5000/1) | Spotlight carousel and poster grid |
| [2](http://127.0.0.1:5000/2) | Blossom search and poster fan |
| [3](http://127.0.0.1:5000/3) | Manga panels |
| [4](http://127.0.0.1:5000/4) | Library list with a desktop preview pane |
| [5](http://127.0.0.1:5000/5) | Cinema film showcase and landscape cards |

## Languages

Use RU or EN to switch languages. The selection is saved in a browser cookie. Cyrillic searches use [Shikimori](https://shikimori.one) in either language. Its results are matched to AniList by MyAnimeList ID. For Cyrillic searches, filters and sorting apply to each page of matches. Russian titles and descriptions fall back to the original metadata when unavailable. The 24 home titles include offline Russian text.

## Search

`GET /api/anime?q=naruto&format=TV&page=1` returns JSON with `items`, `more`, and `offline`. Optional parameters include `q` (up to 120 characters), `genre`, `format`, `year`, `sort` (popular, trending, score, newest), and `page` (1–1000). Search uses [AniList GraphQL](https://docs.anilist.co/guide/graphql/queries/media) without a key. Successful requests share a bounded in-memory cache in five-minute windows. The home shelf contains 24 handpicked titles. If AniList is unavailable, the first page filters that shelf and reports `offline: true`. Further pages return HTTP 503 for retry. Streaming links depend on the title and region.

Run the offline tests with `python -m unittest -v`.

## Sites deployment

Install the Flask requirements and Pillow. Create a Site and save its project
ID in a local `.openai/hosting.json` file with the following shape.

```json
{"project_id": "<your project ID>"}
```

Run `python worker/build.py` from the checkout. The build renders both
languages of all five Flask templates, packages the static assets, and writes
the Worker entry point to `dist/server/index.js`. The Worker serves the pages
and search endpoint using AniList, Shikimori, and the offline shelf.

## Credits

The catalog uses [AniList](https://anilist.co) metadata and cover and banner art. The two showcase images come from [Wallpaper Alchemy](https://www.wallpaperalchemy.com/wallpaper/frieren-elf-wallpaper-with-blue-flowers-4k-1773) and [Nengoro on Wallpaper Abyss](https://wall.alphacoders.com/big.php?i=916023). Artwork belongs to its respective owners. Check permissions and [AniList's terms](https://docs.anilist.co/guide/terms-of-use) before public or commercial distribution.

The project includes [Lucide](https://lucide.dev) icons and DM Sans, Outfit, Archivo and Fraunces from [Fontsource](https://fontsource.org). License files are alongside the assets.
