from pathlib import Path

import visualizer


ROOT = Path(__file__).resolve().parents[1]


def test_python_tile_url_encodes_the_project_key() -> None:
    url = visualizer.carto_tile_url(6985, 3172, 13, "project key/value")

    assert url == (
        "https://a.basemaps.cartocdn.com/light_all/13/6985/3172.png"
        "?key=project+key%2Fvalue"
    )


def test_pages_publishes_only_the_recap_site_without_a_carto_key() -> None:
    workflow = (ROOT / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8")

    assert "node scripts/make-recap-site.mjs" in workflow
    assert "path: web/site" in workflow
    assert "path: web/dist" not in workflow
    assert "CARTO_WEB_BASEMAP_API_KEY" not in workflow


def test_android_release_requires_dedicated_android_key() -> None:
    workflow = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
    assert "CARTO_ANDROID_BASEMAP_API_KEY: ${{ secrets.CARTO_ANDROID_BASEMAP_API_KEY }}" in workflow
    assert "secrets.CARTO_BASEMAP_API_KEY" not in workflow
