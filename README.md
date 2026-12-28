# Daniel328K.github.io

Daniel Ma's personal website, built with plain HTML, CSS, and JavaScript. The site is fully static and can be deployed directly to GitHub Pages without a backend.

## Pages

- `index.html`: Personal homepage with navigation, profile information, education, experience, interests, and contact details.
- `travel.html`: Interactive 3D travel globe with country highlighting, city markers, travel journals, statistics, and a photo viewer.
- `styles.css`: Shared base styles, responsive layout, and the warm nude homepage theme.
- `travel.css`: Travel page visual design and responsive styles.
- `script.js`: Homepage year update and reveal-on-scroll behavior.
- `travel.js`: Globe rendering, map interaction, travel data, statistics, country panels, and photo lightbox behavior.
- `preview-server.js`: Zero-dependency local static preview server.

## Local Preview

The pages load JSON and GeoJSON with `fetch()`, so preview them through an HTTP server rather than opening the HTML files directly.

```powershell
node preview-server.js
```

Open `http://localhost:4173/index.html` or `http://localhost:4173/travel.html`.

Any other static server is also supported, such as `python -m http.server 4173`.

## Travel Data

All travel records are stored in `data/travel.json`. The globe code contains no
personal travel data. `recordTemplate` documents the expected fields.

Photos are displayed with the city as the smallest grouping unit:

```text
country -> city -> photos
```

Website-ready JPEG derivatives live under `assets/travel/photos/<country>/<city>/`.
They are resized, rotated according to EXIF orientation, and have metadata such as
GPS stripped. The original full-size static images are kept outside the repository
and are not loaded by the browser.

The photo grid loads 480px WebP thumbnails from
`assets/travel/thumbs/<country>/<city>/`. Selecting a thumbnail opens the existing
1600px JPEG in the lightbox, so the grid stays fast without reducing the full-photo
viewing resolution.

iCloud Live Photos are represented by their still JPEG image. Their companion MOV
videos are not copied into the website assets. Photos whose location cannot be
determined from GPS or a reliable same-trip time neighbor stay in the local
`未定位/无GPS` archive rather than being assigned to a guessed country.

Supported fields:

- `countryCode`: ISO 3166-1 alpha-2 country code used to match the boundary data and flag.
- `countryNameEn`: English country name.
- `continent`: Optional continent name. It is derived from the GeoJSON when omitted.
- `visited`: Set to `true` for a visited country.
- `visitDate` / `visitDates`: Travel dates using `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`. Add multiple dates for repeated trips.
- `cities`: Array of visited cities. Each item supports `name`, `nameZh`, `lat`, `lng`, `visitDate`, `lastVisit`, `note`, and `photos`.
- `photos`: Country photo array. Each city photo object supports `src`, `takenAt`, `caption`, and `alt`.
- `notes`: Personal travel notes. Line breaks are supported.
- `visits`: Optional array of detailed trip objects containing dates, cities, notes, and photos.

Example record structure:

```json
{
  "countryCode": "XX",
  "countryNameEn": "Country Name",
  "continent": "",
  "visited": true,
  "visitDate": "",
  "visitDates": [],
  "cities": [
    {
      "name": "City Name",
      "lat": null,
      "lng": null,
      "visitDate": "",
      "note": "",
      "photos": []
    }
  ],
  "photos": [],
  "notes": ""
}
```

Store new photos under `assets/travel/photos/`, then add their relative paths to
`travel.json`. Missing images display a safe placeholder and do not break the
page. The normalized country/city names and automatic time-neighbor mappings
used during the iCloud import are recorded in
`scripts/travel-location-map.json`.

Statistics are calculated automatically from the JSON:

- `Countries Visited`: Number of records with `visited: true`.
- `Cities Explored`: Number of unique cities in visited countries.
- `Continents Explored`: Number of unique continents represented by visited countries.
- `Total Trips`: Total trip count across visited countries, using `visits`, then `visitDates`, with at least one trip for each visited country.

## Travel Page Features

- Globe.gl 2.32.4 and Three.js render the complete 3D globe from locally stored dependencies.
- Local Natural Earth 1:50m GeoJSON contains 242 countries and territories, including Vatican City, Andorra, Monaco, San Marino, and Liechtenstein.
- Twenty microstates receive additional clickable markers so they remain accessible from the global view.
- Automatic slow rotation pauses during dragging and resumes about 2.6 seconds after interaction ends.
- Mouse, touch, wheel, and pinch gestures control rotation and bounded zoom.
- Hovering displays English country or city names. Selecting a country or city opens its travel journal.
- WebGL animation pauses while the page is hidden and resumes when it returns. Reduced-motion preferences are supported.
- Data requests and startup include explicit timeouts and error fallbacks, preventing the loading overlay from remaining indefinitely.
- Mobile and desktop use the same high-quality globe textures and polygon curvature settings.
- Earth textures are stored in `assets/travel/textures/`. Country flags load from FlagCDN with a country-code fallback.

## Data and Visual Sources

- Country boundaries: Natural Earth `ne_50m_admin_0_countries`.
- Globe.gl, Three.js, and three-globe: MIT License.
- Earth and topology textures: Official Three Globe example assets.
- China University of Mining and Technology emblem: Official CUMT website asset.
- AGH University of Krakow logo: Wikimedia Commons, public domain.
