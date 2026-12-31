"""Bounded downloads from public statistics sites, with offline replay."""
import time
import urllib.parse
import urllib.request

from . import tw_market

try:
    import requests
except ImportError:
    requests = None


def reader(folder):
    def get(filename, url):
        if folder:
            return (folder / filename).read_bytes()
        limit = 190_000_000 if url.startswith(tw_market.SEASON) else 32_000_000
        timeout = 110 if limit > 32_000_000 else 45
        time.sleep(.65)
        headers = {"User-Agent": "ChinaHousePriceMap/1.0 (public statistics)"}
        if requests is not None:
            with requests.get(url, headers=headers, stream=True, timeout=timeout, allow_redirects=False) as response:
                response.raise_for_status()
                if response.is_redirect:
                    raise ValueError("来源链接变化")
                payload = bytearray()
                for block in response.iter_content(chunk_size=65536):
                    payload.extend(block)
                    if len(payload) > limit:
                        raise ValueError("来源文件超出大小限制")
                return bytes(payload)
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout) as response:
            if urllib.parse.urlsplit(response.url).netloc != urllib.parse.urlsplit(url).netloc:
                raise ValueError("来源站点变化")
            payload = response.read(limit + 1)
            if len(payload) > limit:
                raise ValueError("来源文件超出大小限制")
            return payload
    return get
