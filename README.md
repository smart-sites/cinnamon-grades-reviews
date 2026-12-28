# Grades.com Reviews for Cinnamon (Linux Mint desklet and applet)

See your [Grades.com](https://www.grades.com) reviews on the Cinnamon desktop: your star rating, review count, the reviews that need a reply and the latest reviews from Google, Facebook and the other review sites Grades.com collects for your businesses.

This repository holds two Cinnamon spices:

| Spice | UUID | What it shows |
|:-|:-|:-|
| Desklet | `grades-reviews@mikemelen` | Business name, star rating, review count, how many reviews need a reply, and the latest reviews (click one to open it on its review site) |
| Applet | `grades-reviews-applet@mikemelen` | Panel label such as `4.8 · 3 to reply`; hover for details, click to open the Grades.com dashboard |

![Desklet, sample](docs/desklet-sample.png)

_Sample: drawn in headless Chrome from the desklet's real data code with sample data. Not a capture of Cinnamon._

![Applet, sample](docs/applet-sample.png)

_Sample: drawn preview of the applet's label and tooltip with sample data. Not a capture of Cinnamon._

Both spices are read-only. They never post, reply or contact anyone.

## Install

Once the spices are accepted on [Cinnamon Spices](https://cinnamon-spices.linuxmint.com), install them from **System Settings > Desklets** or **System Settings > Applets** (Download tab, search for "Grades.com").

To try them from this repository, copy a spice folder into place and reload Cinnamon:

```bash
cp -r grades-reviews@mikemelen/files/grades-reviews@mikemelen ~/.local/share/cinnamon/desklets/
cp -r grades-reviews-applet@mikemelen/files/grades-reviews-applet@mikemelen ~/.local/share/cinnamon/applets/
```

## Settings

1. Create a Grades.com API key in my.grades.com > Reviews MCP (https://my.grades.com/connect) with the `companies:read` and `reviews:read` scopes.
2. Open the desklet's or applet's settings and paste the key into **API key**.

| Setting | Desklet | Applet | Default |
|:-|:-:|:-:|:-|
| API key | yes | yes | empty |
| Business: empty combines all your businesses (up to 10); or a business name or ID | yes | yes | empty |
| Latest reviews to show (0 to 10) | yes | | 3 |
| Width (200 to 800 pixels) | yes | | 320 |
| Refresh every (5 to 240 minutes) | yes | yes | 15 |

## How it works

Each refresh calls the [Grades.com Reviews API](https://app.grades.com/openapi.json) with GET requests only:

- `GET /api/v1/companies` (your businesses)
- `GET /api/v1/companies/{uuid}/stats` (average rating and review count)
- `GET /api/v1/companies/{uuid}/reviews?needs_reply=true&limit=1&include_total_quantity=true` (how many need a reply)
- `GET /api/v1/companies/{uuid}/reviews?limit=N` (latest reviews, desklet only)

HTTP uses libsoup asynchronously and works with both libsoup 2.4 (Cinnamon before 6.0) and libsoup 3. Redirects are not followed. With several businesses, the rating is the average weighted by review count.

The shared code is `lib/grades.js`. Each spice ships an identical copy as `grades.js` (spices must be self-contained); `node tools/sync.mjs` copies it after a change and a test fails if the copies differ.

## Privacy and data

- The spices talk only to `app.grades.com` over HTTPS, and opening links only starts your browser on `my.grades.com` or a review's own `https` link.
- Your key is stored in the spice's Cinnamon settings file in your home folder (`~/.config/cinnamon/spices/<uuid>/`), sent only in the Authorization header, and never logged.
- Review text is written by customers and is shown as plain text, with control characters removed.

## Tests

```bash
npm test
```

The tests load `lib/grades.js` in Node with a mocked Grades.com API transport and a fake libsoup (versions 2 and 3), and check both spice folders against the Cinnamon Spices layout rules (`validate-spice`). No key and no network are needed. `node tools/draw-samples.mjs` redraws the sample screenshots with headless Chrome.

Tested with mocked API responses; not yet run on a real Cinnamon install.

## License

MIT. See [LICENSE](LICENSE).

[Grades.com](https://www.grades.com) · Support: support@grades.com
