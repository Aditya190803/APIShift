from unittest.mock import MagicMock, patch

from APIShift.providers import OpenRouterProvider, retry_after_seconds

def test_retry_after_reads_duration_style_reset_headers():
    response = MagicMock()
    response.headers = {
        "x-ratelimit-reset-requests": "2m59.5s",
        "x-ratelimit-reset-tokens": "7.66s",
    }

    assert retry_after_seconds(response) == 179.5


def test_retry_after_reads_millisecond_reset_headers():
    response = MagicMock()
    response.headers = {"x-ratelimit-reset-tokens": "500ms"}

    assert retry_after_seconds(response) == 0.5


def test_retry_after_ignores_unparseable_reset_headers():
    response = MagicMock()
    response.headers = {"x-ratelimit-reset-requests": "soon"}

    assert retry_after_seconds(response) is None


def test_openrouter_requests_use_a_timeout():
    provider = OpenRouterProvider(["key"], timeout=12.5)
    fake_response = MagicMock()
    fake_response.ok = True
    fake_response.json.return_value = {"choices": [{"message": {"content": "hi"}}]}

    with patch("requests.post", return_value=fake_response) as post:
        assert provider.generate_response([{"role": "user", "content": "hi"}]) == "hi"

    assert post.call_args.kwargs["timeout"] == 12.5
