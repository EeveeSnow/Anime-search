"""Render the existing Flask views and package an executable Sites Worker."""

import base64
import gzip
from html.entities import html5
from io import BytesIO
import json
from pathlib import Path
import shutil
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from api.searcher.search import FORMATS, GENRES, PICKS, QUERY, SHIKI_QUERY, SORTS
from view import app


def build():
    pages = {}
    with app.test_client() as client:
        for language in ("en", "ru"):
            client.set_cookie("lang", language)
            for design in range(1, 6):
                response = client.get(f"/{design}")
                if response.status_code != 200:
                    raise ValueError(f"Could not render {language} design {design}")
                pages[f"{language}/{design}"] = response.get_data(as_text=True)

    assets = {}
    mime_types = {
        ".webp": "image/webp", ".svg": "image/svg+xml",
        ".woff2": "font/woff2", ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
    }
    for path in sorted((ROOT / "static").rglob("*")):
        mime_type = mime_types.get(path.suffix)
        if not path.is_file() or mime_type is None:
            continue
        data = path.read_bytes()
        if path.suffix == ".webp":
            with Image.open(path) as image:
                image.thumbnail((440, 660) if path.stem.endswith("p") else (1280, 900))
                output = BytesIO()
                image.save(output, format="WEBP", quality=78)
                data = output.getvalue()
        assets["/" + path.relative_to(ROOT).as_posix()] = (
            mime_type, base64.b64encode(data).decode("ascii"),
        )

    catalog = dict(picks=PICKS, formats=FORMATS, genres=GENRES, sorts=SORTS,
                   anilistQuery=QUERY, shikiQuery=SHIKI_QUERY, entities=html5)
    worker = (ROOT / "worker/index.js").read_text(encoding="utf-8")
    for name, value in (("pages", pages), ("assets", assets), ("catalog", catalog)):
        worker = f"const {name} = {json.dumps(value, ensure_ascii=True)};\n" + worker

    worker_bytes = worker.encode("utf-8")
    if len(gzip.compress(worker_bytes)) > 3_000_000:
        raise ValueError("Worker exceeds the 3 MB compressed deployment limit")
    output = ROOT / "dist"
    (output / "server").mkdir(parents=True, exist_ok=True)
    (output / "server/index.js").write_bytes(worker_bytes)
    (output / ".openai").mkdir(exist_ok=True)
    shutil.copyfile(ROOT / ".openai/hosting.json", output / ".openai/hosting.json")


if __name__ == "__main__":
    build()
