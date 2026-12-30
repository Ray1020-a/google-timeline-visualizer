# Timeline Visualizer web app privacy

[Bahasa Indonesia](privacy-web.id.md) · [Bahasa Melayu](privacy-web.ms.md)

**Effective date:** December 30, 2026

**Developer:** MahlerLab

**Contact:** [mahlerlabdiy@gmail.com](mailto:mahlerlabdiy@gmail.com)

Timeline Visualizer processes sensitive location history locally in the browser.

## Timeline data

The web app reads only the `Timeline.json` file that you explicitly select. The
file, route coordinates, selected dates, title, video frames, and generated MP4
are not uploaded to the developer or to an application server. Video processing
and MP4 creation happen in the browser tab.

The web app does not request a Google account, device location, contacts, photos,
advertising identifier, or broad file permission.

## Hosting and aggregate traffic analytics

The public site is hosted with GitHub Pages and served through Cloudflare. Normal
web requests expose standard network information such as the IP address, user
agent, requested page, and request timing to those hosting providers.

Cloudflare Web Analytics may measure aggregate site traffic. The web app contains
no Google Analytics code, sets no analytics cookies, and sends no workflow events.
Timeline file contents, route coordinates, selected dates, titles, and generated
media are never sent to analytics.

## Map requests

After you accept the map privacy notice, the web app requests vector map tiles
from CARTO by default. You can select image maps as a compatibility option. If
the vector map fails to load during preview or export, the web app switches to
CARTO image map tiles once automatically and displays a notice. The vector
renderer also requests style, font, and symbol resources from CARTO. Map
tile requests contain zoom, x, and y tile identifiers plus normal
network information such as the IP address and user agent. Tile identifiers
correspond to geographic areas in the selected journey and may reveal those
areas to CARTO.

The web app does not send the Timeline JSON, a complete route list, titles, video
frames, or generated videos to CARTO. You can load and inspect a Timeline file
without accepting the notice or requesting map tiles.

Under CARTO's current Basemap Terms, CARTO processes request information on the
developer's behalf, truncates IP addresses when requests arrive, and stores the
resulting request logs in the United States for 30 days. CARTO may also process
this information under its privacy notice and data-processing agreement.

## Advertising

The web app contains no advertising code and shows no advertisements.

## Browser storage

Selected Timeline data remains in the current browser page. In browsers that
support the Origin Private File System (OPFS), the web app may write the
generated MP4 to a temporary local OPFS file so preview, download, and sharing
do not need to keep the entire video in page memory. That temporary file stays
only on your device while the result is available for preview, download, or
sharing. It is deleted when replaced, and the web app attempts to delete idle
files when the page closes. Because browser teardown can interrupt cleanup and
active downloads or shares are left intact, any leftover files are removed on
the next visit. In other browsers, the generated MP4 stays in page memory
until replaced or closed.

The service worker may cache static application files so the interface can load
reliably. It does not cache the selected Timeline JSON or generated MP4. Closing
or reloading the page clears the active Timeline data. Browser site settings can
be used to remove cached application files and temporary local storage.

The renderer keeps map resources and a reusable background image in page memory
while preparing or rendering a journey, then releases them when the work finishes
or is cancelled. The application service worker does not store CARTO resources.
The browser may cache network responses according to the provider's HTTP headers.

## Third parties

- [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)
- [Cloudflare Privacy Policy](https://www.cloudflare.com/privacypolicy/)
- [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/)
- [CARTO Privacy Notice](https://carto.com/privacy/)
- [CARTO Basemap Terms](https://carto.com/legal/basemap-terms/)
- [OpenStreetMap Privacy Policy](https://osmfoundation.org/wiki/Privacy_Policy)
