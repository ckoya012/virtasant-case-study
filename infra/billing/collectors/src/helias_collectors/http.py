"""Small JSON-over-HTTPS client with retries and provider-style pagination."""

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import TYPE_CHECKING, Any, Final

if TYPE_CHECKING:
    from collections.abc import Iterator, Mapping

type Json = dict[str, Any]

TIMEOUT: Final = 60
RETRY_STATUSES: Final = {429, 500, 502, 503, 504}


def get(url: str, headers: Mapping[str, str], *, attempts: int = 4) -> Json:
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=dict(headers)), timeout=TIMEOUT) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as err:
            if err.code not in RETRY_STATUSES or attempt == attempts - 1:
                raise RuntimeError(
                    f"GET {url.split('?', maxsplit=1)[0]}: {err.code} {err.read().decode()[:300]}"
                ) from err
            time.sleep(2**attempt)
    raise AssertionError("unreachable")


def pages(base: str, params: list[tuple[str, str]], headers: Mapping[str, str], cursor: str = "page") -> Iterator[Json]:
    """Follow has_more / next_page until the last page."""
    token: str | None = None
    while True:
        query = params + ([(cursor, token)] if token else [])
        page = get(f"{base}?{urllib.parse.urlencode(query)}", headers)
        yield page
        if not page.get("has_more") or not (token := page.get("next_page")):
            return
