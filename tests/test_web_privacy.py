from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_web_app_links_its_own_privacy_policy() -> None:
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    policy = (ROOT / "docs" / "privacy-web.md").read_text(encoding="utf-8")

    assert "docs/privacy-web.md" in html
    assert "Cloudflare Web Analytics" in policy
    assert "Timeline file contents" in policy


def test_web_privacy_copy_does_not_claim_analytics_are_absent() -> None:
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    readme = (ROOT / "web" / "README.md").read_text(encoding="utf-8")

    assert "No app account, location permission, or Timeline upload is required." in html
    assert "No app account, location permission, analytics, or upload is required." not in html
    assert "Cloudflare Web Analytics" in readme


def test_web_app_links_directly_to_public_play_listing() -> None:
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")

    listing = "https://play.google.com/store/apps/details?id=dev.mahlernim.timelinevisualizer"
    enrollment = "https://play.google.com/apps/testing/dev.mahlernim.timelinevisualizer"
    assert f'href="{listing}" data-flow="playTesting"' in html
    assert f'href="{enrollment}" data-flow="enrolled"' in html
    assert "https://github.com/mahlernim/google-timeline-visualizer/discussions/165" not in html
    assert 'https://forms.gle/mmM1ErM8nwtxNHez9' not in html
    assert 'href="/google-timeline-visualizer/app/"' in html
    app = (ROOT / 'web' / 'app' / 'index.html').read_text(encoding='utf-8')
    assert 'docs/privacy-web.md' in app


def test_web_pages_carry_no_google_tracking_or_ads() -> None:
    web = ROOT / "web"
    pages = [web / "index.html", web / "app" / "index.html", web / "recap" / "index.html", web / "src" / "seo" / "guides.ts"]
    policy = (ROOT / "docs" / "privacy-web.md").read_text(encoding="utf-8")

    for page in pages:
        source = page.read_text(encoding="utf-8")
        for marker in ("googletagmanager", "googlesyndication", "adsbygoogle", "google-adsense", "gtag(", "ca-pub-"):
            assert marker not in source, f"{marker} in {page}"

    assert "no Google Analytics code" in policy
    assert "no advertising code" in policy
