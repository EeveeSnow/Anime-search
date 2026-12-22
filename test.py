"""Offline regression tests for routes, search, and the local shelf."""
import unittest
from unittest.mock import patch

import requests

from api.searcher.search import PICKS, fetch_page
from view import app


class AnimeSearchTest(unittest.TestCase):
    def setUp(self):
        fetch_page.cache_clear()
        self.client = app.test_client()

    def test_designs(self):
        for path in ["/", "/1", "/2", "/3", "/4", "/5"]:
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200)
                self.assertIn(b'id="switcher"', response.data)
                self.assertIn(f'data-design="{path[1:] or 1}"'.encode(), response.data)
        self.assertEqual(self.client.get("/6").status_code, 404)

    def test_old_search_links(self):
        self.assertEqual(self.client.get("/search:22/7").location, "/?q=22/7")
        response = self.client.post("/3", data={"search": "A & B"})
        self.assertEqual(response.location, "/3?q=A+%26+B")

    @patch("api.searcher.search.requests.post")
    def test_validation(self, post):
        for query in ["page=0", "page=abc", "format=book", "genre=abc", "year=1800",
                      "sort=unknown", "q=" + "a" * 121]:
            self.assertEqual(self.client.get("/api/anime?" + query).status_code, 400)
        post.assert_not_called()

    @patch("api.searcher.search.requests.post")
    def test_query_and_cache(self, post):
        post.return_value.json.return_value = {"data": {"Page": {
            "pageInfo": {"hasNextPage": True},
            "media": [{"id": 20, "title": {"romaji": "Naruto"},
                       "description": "<i>Ninja</i> &amp; friends",
                       "externalLinks": [
                           {"site": "Stream", "url": "https://example.com", "type": "STREAMING"},
                           {"site": "Unsafe", "url": "javascript:alert()", "type": "STREAMING"},
                       ]}],
        }}}
        with patch("api.searcher.search.monotonic", return_value=100):
            result = self.client.get("/api/anime?q=Naruto").json
            self.client.get("/api/anime?q=Naruto")
        post.assert_called_once()
        variables = post.call_args.kwargs["json"]["variables"]
        self.assertEqual(variables, {"q": "Naruto", "sort": ["SEARCH_MATCH"], "page": 1})
        self.assertTrue(result["more"])
        self.assertFalse(result["offline"])
        item = result["items"][0]
        self.assertEqual(item["title"], "Naruto")
        self.assertEqual(item["description"], "Ninja & friends")
        self.assertEqual(item["streams"], {"Stream": "https://example.com"})

    @patch("api.searcher.search.requests.post", side_effect=requests.Timeout)
    def test_fallback(self, post):
        response = self.client.get("/api/anime?q=frieren&genre=Fantasy&format=TV&year=2023")
        self.assertTrue(response.json["offline"])
        self.assertEqual([item["id"] for item in response.json["items"]], [154587])
        self.assertEqual(self.client.get("/api/anime?q=frieren&format=MOVIE").json["items"], [])
        self.assertEqual(self.client.get("/api/anime?page=2").status_code, 503)

    def test_russian_designs(self):
        self.client.set_cookie("lang", "ru")
        for design in range(1, 6):
            page = self.client.get(f"/{design}").get_data(as_text=True)
            self.assertIn('lang="ru"', page)
            self.assertIn('value="Action">Экшен', page)
            self.assertIn('Мой список', page)

    @patch("api.searcher.search.requests.post")
    def test_russian_title_lookup(self, post):
        post.return_value.json.side_effect = [
            {"data": {"animes": [{"malId": "20", "russian": "Наруто",
                                   "description": "[character=1]Наруто[/character] мечтает."}]}},
            {"data": {"Page": {"pageInfo": {"hasNextPage": False},
                               "media": [{"id": 20, "idMal": 20, "title": {"romaji": "Naruto"}}]}}},
        ]
        result = self.client.get("/api/anime?q=Наруто").json["items"][0]
        self.assertEqual(post.call_args.kwargs["json"]["variables"]["ids"], [20])
        self.assertEqual(result["ruTitle"], "Наруто")
        self.assertEqual(result["ruDescription"], "Наруто мечтает.")
        self.assertEqual(result["title"], "Naruto")

    @patch("api.searcher.search.requests.post", side_effect=requests.Timeout)
    def test_offline_cyrillic(self, post):
        response = self.client.get("/api/anime?q=фрирен")
        self.assertEqual(response.json["items"][0]["id"], 154587)

    def test_shelf_art(self):
        for item in PICKS:
            for field in ("cover", "banner"):
                with self.client.get(item[field]) as response:
                    self.assertEqual(response.status_code, 200)


if __name__ == "__main__":
    unittest.main()
