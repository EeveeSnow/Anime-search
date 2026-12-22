import json
from pathlib import Path
from datetime import date
from urllib.parse import urlencode

from flask import Flask, abort, redirect, render_template, request, url_for

from api.searcher.search import FORMATS, GENRES, PICKS, SORTS, search

app = Flask(__name__)
RU = json.loads(Path(app.root_path, "api/searcher/ru.json").read_text(encoding="utf-8"))
DESIGNS = ("Spotlight", "Blossom", "Manga", "Library", "Cinema")


@app.route("/", methods=["GET", "POST"])
@app.route("/<int:design>", methods=["GET", "POST"], strict_slashes=False)
def index(design=1):
    if not 1 <= design <= len(DESIGNS):
        abort(404)
    if request.method == "POST":
        return redirect(f"/{design}?" + urlencode({"q": request.form.get("search", "")}))
    lang = request.cookies.get("lang", "en")
    translations = RU if lang == "ru" else {}
    return render_template(f"pages/{design}.html", design=design, designs=DESIGNS,
                           picks=PICKS, formats=FORMATS, genres=GENRES,
                           year=date.today().year, ru=lang == "ru", translations=translations,
                           t=lambda text: translations.get(text, text))


@app.route("/search:<path:title>", methods=["GET", "POST"])
def legacy_search(title):
    return redirect(url_for("index", q=request.form.get("search", title)))


@app.get("/api/anime")
def anime():
    args = request.args
    query = args.get("q", "").strip()
    sort = args.get("sort", "")
    genre = args.get("genre", "")
    media_format = args.get("format", "")
    year = args.get("year", type=int)
    page = args.get("page", type=int) if "page" in args else 1
    if (len(query) > 120 or (sort and sort not in SORTS)
            or (genre and genre not in GENRES) or (media_format and media_format not in FORMATS)
            or (args.get("year") and (year is None or not 1900 <= year <= date.today().year + 1))
            or page is None or not 1 <= page <= 1000):
        return {"error": "Check the search text, filters and page number."}, 400
    return search(query, sort, genre, media_format, year, page, request.cookies.get("lang") == "ru")


if __name__ == "__main__":
    app.run()
