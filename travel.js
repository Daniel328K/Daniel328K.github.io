(() => {
  "use strict";

  const DATA_URL = "data/travel.json?v=20261228-6";
  const COUNTRIES_URL = "data/countries-lite.geojson?v=20261228-6";
  const TEXTURE_URLS = {
    earth: "assets/travel/textures/earth-blue-marble-2048.jpg",
    bump: "assets/travel/textures/earth-topology-1024.jpg",
  };
  const MICROSTATE_CODES = new Set([
    "AD",
    "BH",
    "FM",
    "KI",
    "KM",
    "LI",
    "MC",
    "MH",
    "MT",
    "MV",
    "NR",
    "PW",
    "SC",
    "SG",
    "SM",
    "ST",
    "TO",
    "TV",
    "VA",
    "WS",
  ]);
  const INITIAL_VIEW = { lat: 21, lng: 66, altitude: 2.05 };
  const COMPACT_ALTITUDE = 2.56;
  const WIDE_ALTITUDE = 1.75;
  const INTERACTION_RESUME_DELAY = 2600;
  const WHEEL_RESUME_DELAY = 850;
  const MULTITOUCH_CLICK_GUARD = 750;
  const DATA_TIMEOUT = 25000;
  const STARTUP_TIMEOUT = 40000;
  const GLOBE_READY_GRACE = 4500;

  const dom = {
    experience: document.querySelector("#travel-experience"),
    viewport: document.querySelector("#globe-viewport"),
    container: document.querySelector("#globe-container"),
    loading: document.querySelector("#globe-loading"),
    loadingLabel: document.querySelector("#globe-loading-label"),
    fallback: document.querySelector("#globe-fallback"),
    fallbackMessage: document.querySelector("#globe-fallback-message"),
    retry: document.querySelector("#globe-retry"),
    notice: document.querySelector("#data-notice"),
    rotationToggle: document.querySelector("#rotation-toggle"),
    resetView: document.querySelector("#reset-view"),
    drawer: document.querySelector("#travel-drawer"),
    drawerContent: document.querySelector("#drawer-content"),
    drawerClose: document.querySelector("#drawer-close"),
    scrim: document.querySelector("#drawer-scrim"),
    lightbox: document.querySelector("#photo-lightbox"),
    lightboxImage: document.querySelector("#lightbox-image"),
    lightboxError: document.querySelector("#lightbox-error"),
    lightboxCaption: document.querySelector("#lightbox-caption"),
    lightboxCounter: document.querySelector("#lightbox-counter"),
    lightboxClose: document.querySelector("#lightbox-close"),
    lightboxPrev: document.querySelector("#lightbox-prev"),
    lightboxNext: document.querySelector("#lightbox-next"),
    liveRegion: document.querySelector("#travel-live-region"),
    stats: {
      countries: document.querySelector("#stat-countries"),
      cities: document.querySelector("#stat-cities"),
      continents: document.querySelector("#stat-continents"),
      trips: document.querySelector("#stat-trips"),
    },
  };

  if (!dom.experience || !dom.container) {
    return;
  }

  const reducedMotionQuery = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  );

  const state = {
    globe: null,
    countries: [],
    featureByCode: new Map(),
    travelByCode: new Map(),
    cityPoints: [],
    microstatePoints: [],
    selectedCode: null,
    activeCityIndex: null,
    hoveredCountryCode: null,
    hoveredMicrostateCode: null,
    hoveredPointKey: null,
    panelOpen: false,
    isInteracting: false,
    interactionCooldown: false,
    rotationEnabled: !reducedMotionQuery.matches,
    pageVisible: !document.hidden,
    inView: true,
    interactionTimer: null,
    cityHighlightTimer: null,
    pointClickGuardUntil: 0,
    drawerPhotos: [],
    lightboxPhotos: [],
    lightboxIndex: 0,
    lightboxReturnFocus: null,
    resizeObserver: null,
    startupWatchdog: null,
    globeReadyTimer: null,
    startupCompleted: false,
  };

  function escapeHTML(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function normalizeCountryCode(value) {
    const code = String(value ?? "")
      .trim()
      .toUpperCase();

    if (code === "UK") {
      return "GB";
    }

    return code;
  }

  function safeAssetUrl(value) {
    const raw = String(value ?? "").trim();

    if (!raw) {
      return "";
    }

    const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(raw);
    if (hasScheme && !/^https?:/i.test(raw)) {
      return "";
    }

    return raw.replaceAll("\\", "/");
  }

  function normalizePhotos(photos) {
    if (!Array.isArray(photos)) {
      return [];
    }

    return photos
      .map((photo, index) => {
        if (typeof photo === "string") {
          return {
            src: safeAssetUrl(photo),
            thumb: "",
            caption: `Travel photo ${index + 1}`,
            alt: `Travel photo ${index + 1}`,
            takenAt: "",
          };
        }

        if (!photo || typeof photo !== "object") {
          return null;
        }

        const src = safeAssetUrl(photo.src ?? photo.path ?? photo.url);
        if (!src) {
          return null;
        }

        const thumb = safeAssetUrl(photo.thumb ?? photo.thumbnail ?? "");
        const caption = String(photo.caption ?? photo.title ?? "").trim();
        const alt = String(photo.alt ?? caption ?? `Travel photo ${index + 1}`).trim();

        return {
          src,
          thumb,
          caption: caption || `Travel photo ${index + 1}`,
          alt: alt || `Travel photo ${index + 1}`,
          takenAt: String(photo.takenAt ?? photo.date ?? "").trim(),
        };
      })
      .filter(Boolean);
  }

  function toCoordinate(value, min, max) {
    if (value === "" || value === null || value === undefined) {
      return null;
    }

    const number = Number(value);
    return Number.isFinite(number) && number >= min && number <= max
      ? number
      : null;
  }

  function uniqueStrings(values) {
    return [...new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean))];
  }

  function normalizeCity(city, countryCode, index) {
    if (!city || typeof city !== "object") {
      return null;
    }

    const name = String(
      city.name ?? city.cityName ?? city.nameEn ?? city.city ?? "",
    ).trim();
    const lat = toCoordinate(city.lat ?? city.latitude, -90, 90);
    const lng = toCoordinate(city.lng ?? city.lon ?? city.longitude, -180, 180);

    if (!name && lat === null && lng === null) {
      return null;
    }

    return {
      key: `${countryCode}:${index}`,
      cityIndex: index,
      countryCode,
      name: name || "Unnamed city",
      nameEn: name,
      nameZh: String(city.nameZh ?? "").trim(),
      lat,
      lng,
      visitDate: String(city.visitDate ?? city.date ?? "").trim(),
      lastVisit: String(city.lastVisit ?? city.lastVisitDate ?? "").trim(),
      note: String(city.note ?? city.notes ?? "").trim(),
      photos: normalizePhotos(city.photos),
    };
  }

  function normalizeTravelData(raw) {
    if (!raw || !Array.isArray(raw.countries)) {
      throw new Error("travel.json must contain a countries array.");
    }

    const records = new Map();

    raw.countries.forEach((entry) => {
      if (!entry || typeof entry !== "object") {
        return;
      }

      const countryCode = normalizeCountryCode(entry.countryCode ?? entry.code);
      if (!countryCode) {
        return;
      }

      const cities = Array.isArray(entry.cities)
        ? entry.cities
            .map((city, index) => normalizeCity(city, countryCode, index))
            .filter(Boolean)
        : [];

      const visits = Array.isArray(entry.visits)
        ? entry.visits
            .map((visit, index) => {
              if (typeof visit === "string") {
                return { date: visit.trim(), cities: [], notes: "", photos: [] };
              }

              if (!visit || typeof visit !== "object") {
                return null;
              }

              return {
                date: String(visit.date ?? visit.startDate ?? "").trim(),
                endDate: String(visit.endDate ?? "").trim(),
                cities: uniqueStrings(
                  Array.isArray(visit.cities) ? visit.cities : [],
                ),
                notes: String(visit.notes ?? visit.note ?? "").trim(),
                photos: normalizePhotos(visit.photos),
                index,
              };
            })
            .filter(Boolean)
        : [];

      const visitDates = uniqueStrings([
        ...(Array.isArray(entry.visitDates) ? entry.visitDates : []),
        entry.visitDate,
        ...visits.map((visit) => visit.date),
      ]);

      const visited = entry.visited === true;
      const tripCount = visited
        ? visits.length || visitDates.length || 1
        : 0;

      records.set(countryCode, {
        countryCode,
        countryNameEn: String(
          entry.countryNameEn ??
            entry.countryName ??
            entry.nameEn ??
            entry.name ??
            "",
        ).trim(),
        continent: String(entry.continent ?? "").trim(),
        visited,
        visitDate: String(entry.visitDate ?? visitDates[0] ?? "").trim(),
        visitDates,
        visits,
        cities,
        photos: normalizePhotos(entry.photos),
        notes: String(entry.notes ?? entry.note ?? "").trim(),
        tripCount,
      });
    });

    return records;
  }

  function getFeatureCode(feature) {
    const properties = feature?.properties ?? {};
    const candidates = [
      properties.ISO_A2_EH,
      properties.ISO_A2,
      properties.ISO_A2_EH === "-99" ? "" : properties.ISO_A2_EH,
    ];
    const validCode = candidates.find(
      (code) => code && code !== "-99" && /^[A-Z]{2}$/i.test(code),
    );

    if (validCode) {
      return normalizeCountryCode(validCode);
    }

    const fallbackName = getFeatureEnglishName(feature)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    return `N-${fallbackName || "region"}`;
  }

  function getFeatureEnglishName(feature) {
    const properties = feature?.properties ?? {};
    return String(
      properties.NAME_EN || properties.ADMIN || properties.NAME || "Unknown",
    ).trim();
  }

  function getRecord(countryCode) {
    return state.travelByCode.get(normalizeCountryCode(countryCode)) ?? null;
  }

  function isCountryVisited(countryCode) {
    return getRecord(countryCode)?.visited === true;
  }

  function countryIdentity(countryCode, feature = null, record = getRecord(countryCode)) {
    const code = normalizeCountryCode(countryCode);
    const geoFeature = feature ?? state.featureByCode.get(code) ?? null;

    return {
      code,
      codeLabel: /^[A-Z]{2}$/.test(code) ? code : "WORLD",
      nameEn:
        record?.countryNameEn ||
        (geoFeature ? getFeatureEnglishName(geoFeature) : code || "Unknown"),
      continent:
        record?.continent ||
        String(geoFeature?.properties?.CONTINENT ?? "").replace(
          "Seven seas (open ocean)",
          "Oceania",
        ),
      feature: geoFeature,
    };
  }

  function formatTravelDate(value) {
    const raw = String(value ?? "").trim();
    if (!raw) {
      return "";
    }

    const fullDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (fullDate) {
      const date = new Date(
        Date.UTC(
          Number(fullDate[1]),
          Number(fullDate[2]) - 1,
          Number(fullDate[3]),
        ),
      );

      if (!Number.isNaN(date.getTime())) {
        return new Intl.DateTimeFormat("en", {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).format(date);
      }
    }

    const monthDate = raw.match(/^(\d{4})-(\d{2})$/);
    if (monthDate) {
      const date = new Date(
        Date.UTC(Number(monthDate[1]), Number(monthDate[2]) - 1, 1),
      );

      if (!Number.isNaN(date.getTime())) {
        return new Intl.DateTimeFormat("en", {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).format(date);
      }
    }

    return raw;
  }

  function latestTravelDate(record) {
    if (!record) {
      return "";
    }

    const dates = [...record.visitDates, ...record.visits.map((visit) => visit.endDate || visit.date)]
      .filter(Boolean)
      .sort();

    return dates.at(-1) ?? "";
  }

  function computeStats() {
    const visitedRecords = [...state.travelByCode.values()].filter(
      (record) => record.visited,
    );
    const uniqueCities = new Set();
    const continents = new Set();
    let trips = 0;

    visitedRecords.forEach((record) => {
      trips += record.tripCount;

      const identity = countryIdentity(record.countryCode, null, record);
      if (identity.continent) {
        continents.add(identity.continent);
      }

      record.cities.forEach((city) => {
        const coordinateKey =
          city.lat !== null && city.lng !== null
            ? `${city.lat.toFixed(2)}:${city.lng.toFixed(2)}`
            : "";
        uniqueCities.add(
          `${record.countryCode}:${(city.nameEn || city.name || coordinateKey).toLowerCase()}`,
        );
      });
    });

    return {
      countries: visitedRecords.length,
      cities: uniqueCities.size,
      continents: continents.size,
      trips,
    };
  }

  function animateNumber(element, target) {
    const next = Math.max(0, Number(target) || 0);
    const previous = Number(element.textContent) || 0;

    if (previous === next || reducedMotionQuery.matches) {
      element.textContent = String(next);
      return;
    }

    const start = performance.now();
    const duration = 520;

    function step(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = String(Math.round(previous + (next - previous) * eased));

      if (progress < 1) {
        requestAnimationFrame(step);
      }
    }

    requestAnimationFrame(step);
  }

  function updateStats() {
    const stats = computeStats();
    animateNumber(dom.stats.countries, stats.countries);
    animateNumber(dom.stats.cities, stats.cities);
    animateNumber(dom.stats.continents, stats.continents);
    animateNumber(dom.stats.trips, stats.trips);
  }

  function showNotice(message) {
    dom.notice.textContent = message;
    dom.notice.hidden = false;
  }

  function clearStartupTimers() {
    window.clearTimeout(state.startupWatchdog);
    window.clearTimeout(state.globeReadyTimer);
    window.clearTimeout(window.__travelStartupTimer);
  }

  function setLoadingMessage(message) {
    if (dom.loadingLabel) {
      dom.loadingLabel.textContent = message;
    }
  }

  function announce(message) {
    dom.liveRegion.textContent = "";
    window.setTimeout(() => {
      dom.liveRegion.textContent = message;
    }, 20);
  }

  function showFatal(message) {
    state.startupCompleted = true;
    clearStartupTimers();
    dom.loading.classList.add("is-hidden");
    dom.fallback.hidden = false;
    dom.fallbackMessage.textContent = message;
    dom.experience.setAttribute("aria-busy", "false");
  }

  function hideLoading() {
    state.startupCompleted = true;
    clearStartupTimers();
    dom.loading.classList.add("is-hidden");
    dom.experience.setAttribute("aria-busy", "false");
  }

  async function fetchJSON(url) {
    const controller =
      typeof AbortController === "function" ? new AbortController() : null;
    const timeoutId = controller
      ? window.setTimeout(() => controller.abort(), DATA_TIMEOUT)
      : null;

    try {
      const response = await fetch(url, {
        cache: "force-cache",
        signal: controller?.signal,
      });

      if (!response.ok) {
        throw new Error(`${url} returned ${response.status}.`);
      }

      return await response.json();
    } catch (error) {
      if (error?.name === "AbortError") {
        throw new Error(`${url} timed out after ${DATA_TIMEOUT}ms.`);
      }

      throw error;
    } finally {
      if (timeoutId) {
        window.clearTimeout(timeoutId);
      }
    }
  }

  function buildMicrostatePoints() {
    return state.countries
      .filter((feature) => MICROSTATE_CODES.has(getFeatureCode(feature)))
      .map((feature) => {
        const properties = feature.properties ?? {};
        const lat = toCoordinate(
          properties.LABEL_Y ?? properties.LATITUDE,
          -90,
          90,
        );
        const lng = toCoordinate(
          properties.LABEL_X ?? properties.LONGITUDE,
          -180,
          180,
        );

        if (lat === null || lng === null) {
          return null;
        }

        return {
          key: `country:${getFeatureCode(feature)}`,
          kind: "country",
          countryCode: getFeatureCode(feature),
          nameEn: getFeatureEnglishName(feature),
          lat,
          lng,
          feature,
        };
      })
      .filter(Boolean);
  }

  function settlePromise(promise) {
    return promise.then(
      (value) => ({ status: "fulfilled", value }),
      (reason) => ({ status: "rejected", reason }),
    );
  }

  function buildCityPoints() {
    const points = [];

    state.travelByCode.forEach((record) => {
      if (!record.visited) {
        return;
      }

      record.cities.forEach((city) => {
        if (city.lat === null || city.lng === null) {
          return;
        }

        const identity = countryIdentity(record.countryCode, null, record);
        points.push({
          ...city,
          lat: city.lat,
          lng: city.lng,
          countryNameEn: identity.nameEn,
        });
      });
    });

    return points;
  }

  function getPolygonCapColor(feature) {
    const code = getFeatureCode(feature);

    if (state.selectedCode === code) {
      return "rgba(115, 215, 255, 0.78)";
    }

    if (isCountryVisited(code)) {
      return state.hoveredCountryCode === code
        ? "rgba(76, 191, 247, 0.66)"
        : "rgba(43, 148, 219, 0.48)";
    }

    if (state.hoveredCountryCode === code) {
      return "rgba(88, 179, 233, 0.48)";
    }

    return "rgba(49, 126, 184, 0.32)";
  }

  function getPolygonSideColor(feature) {
    const code = getFeatureCode(feature);

    if (state.selectedCode === code) {
      return "rgba(58, 174, 236, 0.9)";
    }

    if (isCountryVisited(code)) {
      return "rgba(34, 128, 196, 0.84)";
    }

    return "rgba(27, 96, 151, 0.78)";
  }

  function getPolygonStrokeColor(feature) {
    const code = getFeatureCode(feature);

    if (state.selectedCode === code) {
      return "#b9efff";
    }

    if (isCountryVisited(code)) {
      return "rgba(126, 214, 250, 0.88)";
    }

    if (state.hoveredCountryCode === code) {
      return "rgba(154, 227, 255, 0.9)";
    }

    return "rgba(27, 92, 145, 0.86)";
  }

  function getPolygonAltitude(feature) {
    const code = getFeatureCode(feature);

    if (state.selectedCode === code) {
      return 0.022;
    }

    if (isCountryVisited(code)) {
      return 0.014;
    }

    return 0.01;
  }

  function getMicrostateFeature(datum) {
    return datum?.feature ?? datum;
  }

  function getMicrostateColor(datum) {
    const feature = getMicrostateFeature(datum);
    const code = datum?.countryCode ?? getFeatureCode(feature);

    if (isCountryVisited(code)) {
      if (state.selectedCode === code) {
        return "#e0d7ff";
      }

      return state.hoveredMicrostateCode === code ||
        state.hoveredCountryCode === code
        ? "#f0ebff"
        : "#ad96f5";
    }

    if (state.selectedCode === code) {
      return "#7fe2ff";
    }

    if (
      state.hoveredMicrostateCode === code ||
      state.hoveredCountryCode === code
    ) {
      return "#c5f3ff";
    }

    return "rgba(47, 142, 204, 0.88)";
  }

  function getMicrostateRadius(datum) {
    const feature = getMicrostateFeature(datum);
    const code = datum?.countryCode ?? getFeatureCode(feature);

    if (state.selectedCode === code) {
      return 0.46;
    }

    if (
      state.hoveredMicrostateCode === code ||
      state.hoveredCountryCode === code
    ) {
      return 0.43;
    }

    return isCountryVisited(code) ? 0.36 : 0.28;
  }

  function getPointColor(point) {
    if (point.kind === "country") {
      return getMicrostateColor(point);
    }

    if (state.hoveredPointKey === point.key) {
      return "#f0ebff";
    }

    if (state.selectedCode === point.countryCode) {
      return state.activeCityIndex === point.cityIndex ? "#e0d7ff" : "#b9a4f7";
    }

    return "#ad96f5";
  }

  function getPointRadius(point) {
    if (point.kind === "country") {
      return getMicrostateRadius(point);
    }

    if (state.hoveredPointKey === point.key) {
      return 0.5;
    }

    if (state.selectedCode === point.countryCode) {
      return 0.4;
    }

    return 0.32;
  }

  function getPointAltitude(point) {
    if (point.kind === "country") {
      if (state.hoveredPointKey === point.key) {
        return 0.034;
      }

      if (state.selectedCode === point.countryCode) {
        return 0.032;
      }

      return isCountryVisited(point.countryCode) ? 0.03 : 0.018;
    }

    if (state.hoveredPointKey === point.key) {
      return 0.035;
    }

    if (state.selectedCode === point.countryCode) {
      return 0.031;
    }

    return 0.028;
  }

  function refreshPolygonStyles() {
    if (!state.globe) {
      return;
    }

    state.globe
      .polygonCapColor((feature) => getPolygonCapColor(feature))
      .polygonSideColor((feature) => getPolygonSideColor(feature))
      .polygonStrokeColor((feature) => getPolygonStrokeColor(feature))
      .polygonAltitude((feature) => getPolygonAltitude(feature));
  }

  function refreshPointStyles() {
    if (!state.globe) {
      return;
    }

    state.globe
      .pointColor((point) => getPointColor(point))
      .pointRadius((point) => getPointRadius(point))
      .pointAltitude((point) => getPointAltitude(point))
      .ringColor((point) => {
        if (state.selectedCode === point.countryCode) {
          return (progress) =>
            `rgba(224, 215, 255, ${Math.max(0, 0.9 * (1 - progress)).toFixed(3)})`;
        }

        return (progress) =>
          `rgba(173, 150, 245, ${Math.max(0, 0.8 * (1 - progress)).toFixed(3)})`;
      });
  }

  function syncPointerState() {
    if (!dom.viewport) {
      return;
    }

    dom.viewport.classList.toggle(
      "has-hover",
      Boolean(
        state.hoveredCountryCode ||
          state.hoveredMicrostateCode ||
          state.hoveredPointKey,
      ),
    );
  }

  function polygonLabel(feature) {
    if (!feature) {
      return "";
    }

    const code = getFeatureCode(feature);
    const name = getFeatureEnglishName(feature);
    const status = isCountryVisited(code)
      ? "Visited - Open journal"
      : "Not logged - Open profile";

    return `
      <div class="globe-tooltip">
        <strong>${escapeHTML(name)}</strong>
        <span>${status}</span>
      </div>
    `;
  }

  function pointLabel(point) {
    if (!point) {
      return "";
    }

    if (point.kind === "country") {
      return polygonLabel(point.feature);
    }

    const secondary =
      formatTravelDate(point.visitDate) ||
      point.countryNameEn ||
      "City record";

    return `
      <div class="globe-tooltip globe-tooltip--city">
        <strong>${escapeHTML(point.nameEn || point.name)}</strong>
        <span>${escapeHTML(secondary)}</span>
      </div>
    `;
  }

  function handlePolygonHover(feature) {
    const nextCode = feature ? getFeatureCode(feature) : null;

    if (state.hoveredCountryCode === nextCode) {
      return;
    }

    state.hoveredCountryCode = nextCode;
    refreshPolygonStyles();
    refreshPointStyles();
    syncPointerState();
  }

  function handlePointHover(point) {
    const nextKey = point?.key ?? null;

    if (state.hoveredPointKey === nextKey) {
      return;
    }

    state.hoveredPointKey = nextKey;
    state.hoveredMicrostateCode =
      point?.kind === "country" ? point.countryCode : null;
    refreshPointStyles();
    refreshPolygonStyles();
    syncPointerState();
  }

  function handleCountryClick(feature) {
    if (!feature || performance.now() < state.pointClickGuardUntil) {
      return;
    }

    const code = getFeatureCode(feature);
    openCountryPanel(code, { feature });
  }

  function handlePointClick(point) {
    if (!point || performance.now() < state.pointClickGuardUntil) {
      return;
    }

    state.pointClickGuardUntil = performance.now() + 800;

    if (point.kind === "country") {
      openCountryPanel(point.countryCode, { feature: point.feature });
      return;
    }

    openCountryPanel(point.countryCode, {
      cityIndex: point.cityIndex,
      feature: state.featureByCode.get(point.countryCode) ?? null,
    });
  }

  function flagMarkup(identity) {
    const isIsoCode = /^[A-Z]{2}$/.test(identity.code);
    const fallback = isIsoCode
      ? identity.code
      : identity.nameEn.slice(0, 3).toUpperCase();
    const src = isIsoCode
      ? `https://flagcdn.com/w320/${identity.code.toLowerCase()}.png`
      : "";

    return `
      <div class="country-flag">
        ${
          isIsoCode
            ? `<img data-country-flag src="${escapeHTML(src)}" alt="${escapeHTML(
                `${identity.nameEn} flag`,
              )}" referrerpolicy="no-referrer" />`
            : ""
        }
        <span class="country-flag__fallback" data-flag-fallback ${
          isIsoCode ? "hidden" : ""
        }>${escapeHTML(fallback)}</span>
      </div>
    `;
  }

  function collectDrawerPhotosLegacy(record) {
    if (!record) {
      return [];
    }

    const seen = new Set();
    const photos = [];
    const add = (items, sourceLabel) => {
      items.forEach((photo) => {
        if (seen.has(photo.src)) {
          return;
        }

        seen.add(photo.src);
        photos.push({
          ...photo,
          caption: photo.caption || sourceLabel,
          alt: photo.alt || photo.caption || sourceLabel,
        });
      });
    };

    add(record.photos, `${record.countryNameEn || "Country"} travel photo`);
    record.cities.forEach((city) => {
      add(city.photos, `${city.name} travel photo`);
    });

    return photos;
  }

  function emptyStateMarkup(identity) {
    return `
      <div class="drawer-empty-state">
        <span class="drawer-empty-state__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="8.5" />
            <path d="M3.8 10.5h16.4M3.8 14h16.4M12 3.5c2.4 2.2 3.6 5 3.6 8.5s-1.2 6.3-3.6 8.5c-2.4-2.2-3.6-5-3.6-8.5s1.2-6.3 3.6-8.5Z" />
          </svg>
        </span>
        <h3>No footprints logged here yet</h3>
        <p>
          ${escapeHTML(identity.nameEn)} has not been added to your travel journal.
          It remains on the globe for a future chapter.
        </p>
      </div>
    `;
  }

  function renderDrawerLegacy(identity, record, activeCityIndex = null) {
    const visited = record?.visited === true;
    const cities = record?.cities ?? [];
    const photos = collectDrawerPhotos(record);
    const latestDate = formatTravelDate(latestTravelDate(record));
    const notes = record?.notes?.trim() || "";
    const hasValidCities = cities.some(
      (city) => city.lat !== null && city.lng !== null,
    );

    state.drawerPhotos = photos;

    const hero = `
      <div class="drawer-country-hero">
        ${flagMarkup(identity)}
        <div class="drawer-country-hero__copy">
          <h2 id="drawer-title">
            ${escapeHTML(identity.nameEn)}
          </h2>
          <p class="drawer-status-chip ${
            visited ? "" : "drawer-status-chip--muted"
          }">
            ${visited ? "Visited" : "Not logged"}
          </p>
        </div>
      </div>
    `;

    const facts = `
      <div class="drawer-facts">
        <div>
          <small>Trips</small>
          <strong>${record?.tripCount ?? 0}</strong>
        </div>
        <div>
          <small>Cities</small>
          <strong>${cities.length}</strong>
        </div>
        <div>
          <small>Latest visit</small>
          <strong title="${escapeHTML(
            latestDate || "No date",
          )}">${escapeHTML(latestDate || "—")}</strong>
        </div>
      </div>
    `;

    if (!visited) {
      dom.drawerContent.innerHTML = `${hero}${facts}${emptyStateMarkup(identity)}`;
      bindDrawerEvents();
      return;
    }

    const datesMarkup = record.visitDates.length
      ? `<div class="date-list">${record.visitDates
          .map(
            (date) =>
              `<span class="date-chip">${escapeHTML(formatTravelDate(date))}</span>`,
          )
          .join("")}</div>`
      : `<p class="drawer-empty-inline">Travel dates have not been added to this record yet.</p>`;

    const cityPillsMarkup = cities.length
      ? `<div class="city-pills">${cities
          .map(
            (city, index) => `
              <button class="city-pill" type="button" data-city-pill="${index}">
                ${escapeHTML(city.name)}
              </button>
            `,
          )
          .join("")}</div>`
      : `<p class="drawer-empty-inline">No city records have been added for this country yet.</p>`;

    const cityRecordsMarkup = cities.length
      ? `<section class="drawer-section" aria-labelledby="city-journal-title">
          <div class="drawer-section__heading">
            <span>02</span>
            <h3 id="city-journal-title">City journal</h3>
          </div>
          <div class="city-records">
            ${cities
              .map((city, index) => {
                const cityMeta = [];
                if (city.photos.length) {
                  cityMeta.push(
                    `${city.photos.length} photo${city.photos.length > 1 ? "s" : ""} in the gallery`,
                  );
                } else if (city.lat !== null && city.lng !== null) {
                  cityMeta.push("Located on the globe");
                }

                return `
                  <article class="city-record" data-city-card="${index}">
                    <div class="city-record__top">
                      <h4>
                        ${escapeHTML(city.name)}
                      </h4>
                      <time>${escapeHTML(
                        formatTravelDate(city.visitDate) || "Undated",
                      )}</time>
                    </div>
                    <p>${
                      city.note
                        ? escapeHTML(city.note)
                        : "No personal note has been added for this city yet."
                    }</p>
                    ${
                      cityMeta.length
                        ? `<span class="city-record__meta">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <path d="M12 21s6-5.4 6-11a6 6 0 1 0-12 0c0 5.6 6 11 6 11Z" />
                              <circle cx="12" cy="10" r="2" />
                            </svg>
                            ${escapeHTML(cityMeta.join(" / "))}
                          </span>`
                        : ""
                    }
                  </article>
                `;
              })
              .join("")}
          </div>
        </section>`
      : "";

    const galleryMarkup = photos.length
      ? `<div class="photo-grid">
          ${photos
            .map(
              (photo, index) => `
                <button
                  class="photo-tile"
                  type="button"
                  data-photo-index="${index}"
                  aria-label="Open photo: ${escapeHTML(photo.caption)}"
                >
                  <img
                    src="${escapeHTML(photo.thumb || photo.src)}"
                    alt="${escapeHTML(photo.alt)}"
                    loading="lazy"
                    decoding="async"
                  />
                  <span class="photo-tile__missing">Photo unavailable<br />${escapeHTML(
                    photo.src,
                  )}</span>
                </button>
              `,
            )
            .join("")}
        </div>`
      : `<p class="drawer-empty-inline">No photos have been added yet. When images are placed in <strong>assets/travel/</strong> and listed in travel.json, they will appear here.</p>`;

    const notesMarkup = notes
      ? `<p class="drawer-notes">${escapeHTML(notes)}</p>`
      : `<p class="drawer-empty-inline">No personal notes have been added for this trip yet.</p>`;

    dom.drawerContent.innerHTML = `
      ${hero}
      ${facts}
      <section class="drawer-section" aria-labelledby="travel-dates-title">
        <div class="drawer-section__heading">
          <span>01</span>
          <h3 id="travel-dates-title">Travel time</h3>
        </div>
        ${datesMarkup}
      </section>
      <section class="drawer-section" aria-labelledby="cities-visited-title">
        <div class="drawer-section__heading">
          <span>03</span>
          <h3 id="cities-visited-title">Cities visited</h3>
        </div>
        ${cityPillsMarkup}
      </section>
      ${cityRecordsMarkup}
      <section class="drawer-section" aria-labelledby="photo-gallery-title">
        <div class="drawer-section__heading">
          <span>04</span>
          <h3 id="photo-gallery-title">Photo gallery</h3>
        </div>
        ${galleryMarkup}
      </section>
      <section class="drawer-section" aria-labelledby="travel-notes-title">
        <div class="drawer-section__heading">
          <span>05</span>
          <h3 id="travel-notes-title">Personal notes</h3>
        </div>
        ${notesMarkup}
      </section>
    `;

    bindDrawerEvents();

    if (
      activeCityIndex !== null &&
      activeCityIndex >= 0 &&
      activeCityIndex < cities.length
    ) {
      window.setTimeout(
        () => scrollToCityRecord(activeCityIndex, hasValidCities),
        state.panelOpen ? 520 : 160,
      );
    }
  }

  function bindDrawerEventsLegacy() {
    const flag = dom.drawerContent.querySelector("[data-country-flag]");
    const flagFallback = dom.drawerContent.querySelector("[data-flag-fallback]");

    if (flag && flagFallback) {
      const showFallback = () => {
        flag.hidden = true;
        flagFallback.hidden = false;
      };

      flag.addEventListener("error", showFallback);
      if (flag.complete && flag.naturalWidth === 0) {
        showFallback();
      }
    }

    dom.drawerContent
      .querySelectorAll("[data-city-pill]")
      .forEach((button) => {
        button.addEventListener("click", () => {
          scrollToCityRecord(Number(button.dataset.cityPill));
        });
      });

    dom.drawerContent.querySelectorAll(".photo-tile").forEach((tile) => {
      const image = tile.querySelector("img");
      const index = Number(tile.dataset.photoIndex);

      const markMissing = () => {
        tile.classList.add("is-missing");
        tile.disabled = true;
        tile.setAttribute("aria-disabled", "true");
      };

      image.addEventListener("error", markMissing);
      if (image.complete && image.naturalWidth === 0) {
        markMissing();
      }

      tile.addEventListener("click", () => {
        if (!tile.disabled) {
          openLightbox(index, tile);
        }
      });
    });
  }

  function getDefaultCityIndex(cities) {
    if (!cities.length) {
      return null;
    }

    return cities.reduce(
      (bestIndex, city, index) =>
        city.photos.length > cities[bestIndex].photos.length
          ? index
          : bestIndex,
      0,
    );
  }

  function renderDrawer(identity, record, activeCityIndex = null) {
    const visited = record?.visited === true;
    const cities = record?.cities ?? [];
    const defaultCityIndex = getDefaultCityIndex(cities);
    const resolvedCityIndex =
      Number.isInteger(activeCityIndex) &&
      activeCityIndex >= 0 &&
      activeCityIndex < cities.length
        ? activeCityIndex
        : defaultCityIndex;
    const activeCity =
      resolvedCityIndex === null ? null : cities[resolvedCityIndex];
    const photos = activeCity?.photos ?? [];
    const latestDate = formatTravelDate(latestTravelDate(record));
    const notes = record?.notes?.trim() || "";

    state.activeCityIndex = resolvedCityIndex;
    state.drawerPhotos = photos;

    const hero = `
      <div class="drawer-country-hero">
        ${flagMarkup(identity)}
        <div class="drawer-country-hero__copy">
          <h2 id="drawer-title">
            ${escapeHTML(identity.nameEn)}
          </h2>
          <p class="drawer-status-chip ${
            visited ? "" : "drawer-status-chip--muted"
          }">
            ${visited ? "Visited" : "Not logged"}
          </p>
        </div>
      </div>
    `;

    const facts = `
      <div class="drawer-facts">
        <div>
          <small>Trips</small>
          <strong>${record?.tripCount ?? 0}</strong>
        </div>
        <div>
          <small>Cities</small>
          <strong>${cities.length}</strong>
        </div>
        <div>
          <small>Latest visit</small>
          <strong title="${escapeHTML(
            latestDate || "No date",
          )}">${escapeHTML(latestDate || "—")}</strong>
        </div>
      </div>
    `;

    if (!visited) {
      dom.drawerContent.innerHTML = `${hero}${facts}${emptyStateMarkup(identity)}`;
      bindDrawerEvents(identity, record);
      return;
    }

    const dateLabels = record.visits.length
      ? record.visits.map((visit) => {
          const start = formatTravelDate(visit.date);
          const end = formatTravelDate(visit.endDate);
          return start && end && end !== start ? `${start} – ${end}` : start || end;
        })
      : record.visitDates.map((date) => formatTravelDate(date));

    const datesMarkup = dateLabels.length
      ? `<div class="date-list">${dateLabels
          .filter(Boolean)
          .map(
            (label) =>
              `<span class="date-chip">${escapeHTML(label)}</span>`,
          )
          .join("")}</div>`
      : `<p class="drawer-empty-inline">Travel dates have not been added to this record yet.</p>`;

    const orderedCities = cities
      .map((city, index) => ({ city, index }))
      .sort(
        (a, b) =>
          b.city.photos.length - a.city.photos.length || a.index - b.index,
      );

    const cityPillsMarkup = orderedCities.length
      ? `<div class="city-pills">${orderedCities
          .map(
            ({ city, index }) => `
              <button
                class="city-pill ${
                  index === resolvedCityIndex ? "is-active" : ""
                }"
                type="button"
                data-city-pill="${index}"
                aria-pressed="${index === resolvedCityIndex}"
              >
                ${escapeHTML(city.name)}
                <small>${city.photos.length}</small>
              </button>
            `,
          )
          .join("")}</div>`
      : `<p class="drawer-empty-inline">No city records have been added for this country yet.</p>`;

    const galleryMarkup = photos.length
      ? `<div class="photo-grid">
          ${photos
            .map(
              (photo, index) => `
                <button
                  class="photo-tile"
                  type="button"
                  data-photo-index="${index}"
                  aria-label="Open photo: ${escapeHTML(photo.caption)}"
                >
                  <img
                    src="${escapeHTML(photo.thumb || photo.src)}"
                    alt="${escapeHTML(photo.alt)}"
                    loading="lazy"
                    decoding="async"
                  />
                  <span class="photo-tile__missing">Photo unavailable<br />${escapeHTML(
                    photo.src,
                  )}</span>
                </button>
              `,
            )
            .join("")}
        </div>`
      : `<p class="drawer-empty-inline">No photos are attached to ${escapeHTML(
          activeCity?.name || "this city",
        )} yet.</p>`;

    const activeCityMarkup = activeCity
      ? (() => {
          const firstDate = formatTravelDate(activeCity.visitDate);
          const lastDate = formatTravelDate(activeCity.lastVisit);
          const dateRange =
            firstDate && lastDate && lastDate !== firstDate
              ? `${firstDate} – ${lastDate}`
              : firstDate || lastDate || "Undated";
          const cityMeta = `${activeCity.photos.length} photo${
            activeCity.photos.length === 1 ? "" : "s"
          }`;

          return `
            <section class="drawer-section" aria-labelledby="city-journal-title">
              <div class="drawer-section__heading">
                <span>03</span>
                <h3 id="city-journal-title">City journal</h3>
              </div>
              <article
                class="city-record city-record--selected is-highlighted"
                data-city-card="${resolvedCityIndex}"
              >
                <div class="city-record__top">
                  <h4>
                    ${escapeHTML(activeCity.name)}
                  </h4>
                  <time>${escapeHTML(dateRange)}</time>
                </div>
                ${
                  activeCity.note
                    ? `<p>${escapeHTML(activeCity.note)}</p>`
                    : ""
                }
                <span class="city-record__meta">
                  ${escapeHTML(cityMeta)}
                </span>
                <div class="city-record__gallery">
                  ${galleryMarkup}
                </div>
              </article>
            </section>
          `;
        })()
      : `<p class="drawer-empty-inline">Select a city to view its photos.</p>`;

    const notesMarkup = notes
      ? `<p class="drawer-notes">${escapeHTML(notes)}</p>`
      : `<p class="drawer-empty-inline">No personal notes have been added for this trip yet.</p>`;

    dom.drawerContent.innerHTML = `
      ${hero}
      ${facts}
      <section class="drawer-section" aria-labelledby="travel-dates-title">
        <div class="drawer-section__heading">
          <span>01</span>
          <h3 id="travel-dates-title">Travel time</h3>
        </div>
        ${datesMarkup}
      </section>
      <section class="drawer-section" aria-labelledby="cities-visited-title">
        <div class="drawer-section__heading">
          <span>02</span>
          <h3 id="cities-visited-title">Cities visited</h3>
        </div>
        ${cityPillsMarkup}
      </section>
      ${activeCityMarkup}
      <section class="drawer-section" aria-labelledby="travel-notes-title">
        <div class="drawer-section__heading">
          <span>04</span>
          <h3 id="travel-notes-title">Personal notes</h3>
        </div>
        ${notesMarkup}
      </section>
    `;

    bindDrawerEvents(identity, record);
  }

  function bindDrawerEvents(identity, record) {
    const flag = dom.drawerContent.querySelector("[data-country-flag]");
    const flagFallback = dom.drawerContent.querySelector("[data-flag-fallback]");

    if (flag && flagFallback) {
      const showFallback = () => {
        flag.hidden = true;
        flagFallback.hidden = false;
      };

      flag.addEventListener("error", showFallback);
      if (flag.complete && flag.naturalWidth === 0) {
        showFallback();
      }
    }

    dom.drawerContent
      .querySelectorAll("[data-city-pill]")
      .forEach((button) => {
        button.addEventListener("click", () => {
          const cityIndex = Number(button.dataset.cityPill);
          const scrollTop = dom.drawerContent.scrollTop;
          renderDrawer(identity, record, cityIndex);
          dom.drawerContent.scrollTop = scrollTop;
          refreshPointStyles();
          const cityName = record?.cities?.[cityIndex]?.name || "City";
          announce(
            `${cityName} selected. ${state.drawerPhotos.length} photos shown.`,
          );
        });
      });

    dom.drawerContent.querySelectorAll(".photo-tile").forEach((tile) => {
      const image = tile.querySelector("img");
      const index = Number(tile.dataset.photoIndex);

      const markMissing = () => {
        tile.classList.add("is-missing");
        tile.disabled = true;
        tile.setAttribute("aria-disabled", "true");
      };

      image.addEventListener("error", markMissing);
      if (image.complete && image.naturalWidth === 0) {
        markMissing();
      }

      tile.addEventListener("click", () => {
        if (!tile.disabled) {
          openLightbox(index, tile);
        }
      });
    });
  }

  function scrollToCityRecord(cityIndex, hasCoordinates = true) {
    const card = dom.drawerContent.querySelector(
      `[data-city-card="${cityIndex}"]`,
    );

    if (!card) {
      return;
    }

    window.clearTimeout(state.cityHighlightTimer);
    card.scrollIntoView({
      behavior: reducedMotionQuery.matches ? "auto" : "smooth",
      block: "center",
    });
    card.classList.add("is-highlighted");
    state.cityHighlightTimer = window.setTimeout(() => {
      card.classList.remove("is-highlighted");
    }, 2600);

    if (!hasCoordinates) {
      announce("This city does not have valid coordinates for the globe.");
    }
  }

  function openCountryPanel(
    countryCode,
    { cityIndex = null, feature = null } = {},
  ) {
    const code = normalizeCountryCode(countryCode);
    const record = getRecord(code);
    const geoFeature = feature ?? state.featureByCode.get(code) ?? null;

    if (!record && !geoFeature) {
      return;
    }

    const identity = countryIdentity(code, geoFeature, record);
    const wasOpen = state.panelOpen;

    const initialCityIndex =
      cityIndex ??
      getDefaultCityIndex(record?.cities ?? []);

    state.selectedCode = code;
    state.activeCityIndex = initialCityIndex;
    state.panelOpen = true;
    state.interactionCooldown = false;
    window.clearTimeout(state.interactionTimer);
    refreshPolygonStyles();
    refreshPointStyles();
    renderDrawer(identity, record, initialCityIndex);
    syncAutoRotate();

    dom.drawer.setAttribute("aria-hidden", "false");

    if (!wasOpen) {
      dom.scrim.hidden = false;
      void dom.drawer.offsetWidth;
      dom.scrim.classList.add("is-open");
      dom.drawer.classList.add("is-open");
      dom.drawer.focus({ preventScroll: true });
    }

    announce(
      `${identity.nameEn}, ${
        record?.visited ? "visited country" : "not logged as visited"
      }. Travel details opened.`,
    );
  }

  function closeCountryPanel() {
    if (!state.panelOpen) {
      return;
    }

    if (dom.lightbox.open) {
      dom.lightbox.close();
    }

    const previousIdentity = state.selectedCode
      ? countryIdentity(state.selectedCode)
      : null;

    state.panelOpen = false;
    state.selectedCode = null;
    state.activeCityIndex = null;
    state.drawerPhotos = [];
    window.clearTimeout(state.cityHighlightTimer);
    dom.drawer.classList.remove("is-open");
    dom.drawer.setAttribute("aria-hidden", "true");
    dom.scrim.classList.remove("is-open");

    window.setTimeout(() => {
      if (!state.panelOpen) {
        dom.scrim.hidden = true;
      }
    }, reducedMotionQuery.matches ? 20 : 430);

    refreshPolygonStyles();
    refreshPointStyles();
    startInteractionCooldown(1000);
    syncAutoRotate();
    dom.viewport.focus({ preventScroll: true });

    if (previousIdentity) {
      announce(`${previousIdentity.nameEn} details closed.`);
    }
  }

  function startInteractionCooldown(delay = INTERACTION_RESUME_DELAY) {
    state.isInteracting = false;
    state.interactionCooldown = true;
    window.clearTimeout(state.interactionTimer);
    state.interactionTimer = window.setTimeout(() => {
      state.interactionCooldown = false;
      syncAutoRotate();
    }, delay);
  }

  function syncAutoRotate() {
    const shouldRotate =
      state.rotationEnabled &&
      !state.isInteracting &&
      !state.interactionCooldown &&
      !state.panelOpen &&
      state.pageVisible &&
      state.inView;

    if (state.globe?.controls) {
      const controls = state.globe.controls();
      if (controls) {
        controls.autoRotate = shouldRotate;
      }
    }

    if (dom.rotationToggle) {
      dom.rotationToggle.setAttribute(
        "aria-pressed",
        String(state.rotationEnabled),
      );
      const label = state.rotationEnabled
        ? "Pause automatic rotation"
        : "Resume automatic rotation";
      dom.rotationToggle.setAttribute("aria-label", label);
      dom.rotationToggle.title = label;
    }
  }

  function toggleRotation() {
    state.rotationEnabled = !state.rotationEnabled;

    if (state.rotationEnabled && !state.panelOpen) {
      state.interactionCooldown = false;
      window.clearTimeout(state.interactionTimer);
    }

    syncAutoRotate();
    announce(
      state.rotationEnabled
        ? "Automatic rotation enabled."
        : "Automatic rotation paused.",
    );
  }

  function getInitialView() {
    const rect = dom.viewport.getBoundingClientRect();
    let altitude = INITIAL_VIEW.altitude;

    if (rect.width <= 760) {
      altitude = COMPACT_ALTITUDE;
    } else {
      const wideProgress = Math.min(
        1,
        Math.max(0, (rect.width - 760) / (1100 - 760)),
      );
      altitude =
        INITIAL_VIEW.altitude +
        (WIDE_ALTITUDE - INITIAL_VIEW.altitude) * wideProgress;
    }

    return {
      ...INITIAL_VIEW,
      altitude,
    };
  }

  function resetView() {
    if (!state.globe) {
      return;
    }

    state.globe.pointOfView(
      getInitialView(),
      reducedMotionQuery.matches ? 0 : 850,
    );
    announce("Globe view reset.");
  }

  function handleViewportKeydown(event) {
    if (!state.globe || state.panelOpen || dom.lightbox.open) {
      return;
    }

    const current = state.globe.pointOfView() ?? INITIAL_VIEW;
    const altitude = Number.isFinite(current.altitude)
      ? current.altitude
      : INITIAL_VIEW.altitude;
    let next = null;

    if (event.key === "ArrowLeft") {
      next = { ...current, lng: current.lng - 12, altitude };
    } else if (event.key === "ArrowRight") {
      next = { ...current, lng: current.lng + 12, altitude };
    } else if (event.key === "ArrowUp") {
      next = {
        ...current,
        lat: Math.min(82, current.lat + 9),
        altitude,
      };
    } else if (event.key === "ArrowDown") {
      next = {
        ...current,
        lat: Math.max(-82, current.lat - 9),
        altitude,
      };
    } else if (event.key === "+" || event.key === "=") {
      next = {
        ...current,
        altitude: Math.max(0.34, altitude - 0.22),
      };
    } else if (event.key === "-" || event.key === "_") {
      next = {
        ...current,
        altitude: Math.min(2.5, altitude + 0.22),
      };
    } else if (event.key.toLowerCase() === "r") {
      event.preventDefault();
      resetView();
      return;
    }

    if (next) {
      event.preventDefault();
      state.globe.pointOfView(next, 320);
      pauseForWheel();
    }
  }

  function pauseForWheel() {
    state.isInteracting = false;
    startInteractionCooldown(WHEEL_RESUME_DELAY);
    syncAutoRotate();
  }

  function bindGlobeControls() {
    const controls = state.globe.controls();

    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.72;
    controls.autoRotateSpeed = 0.38;
    controls.minDistance = 126;
    controls.maxDistance = 360;
    controls.target.set(0, 0, 0);

    controls.addEventListener("start", () => {
      state.isInteracting = true;
      state.interactionCooldown = false;
      window.clearTimeout(state.interactionTimer);
      syncAutoRotate();
    });

    controls.addEventListener("end", () => {
      startInteractionCooldown(INTERACTION_RESUME_DELAY);
      syncAutoRotate();
    });

    let pointerStartedOnGlobe = false;
    let multiTouchGesture = false;
    const activePointers = new Set();

    const suppressGlobeClicks = (delay = MULTITOUCH_CLICK_GUARD) => {
      state.pointClickGuardUntil = Math.max(
        state.pointClickGuardUntil,
        performance.now() + delay,
      );
    };

    dom.viewport.addEventListener(
      "pointerdown",
      (event) => {
        activePointers.add(event.pointerId);
        if (activePointers.size > 1) {
          multiTouchGesture = true;
          suppressGlobeClicks();
        }

        pointerStartedOnGlobe = true;
        state.isInteracting = true;
        state.interactionCooldown = false;
        window.clearTimeout(state.interactionTimer);
        syncAutoRotate();
      },
      { passive: true },
    );

    const releasePointer = (event) => {
      if (event?.pointerId !== undefined) {
        activePointers.delete(event.pointerId);
      }

      const wasMultiTouch = multiTouchGesture;
      if (activePointers.size === 0) {
        multiTouchGesture = false;
      }

      if (wasMultiTouch || activePointers.size > 0) {
        suppressGlobeClicks();
      }

      if (!pointerStartedOnGlobe) {
        return;
      }

      pointerStartedOnGlobe = false;
      startInteractionCooldown(INTERACTION_RESUME_DELAY);
      syncAutoRotate();
    };

    window.addEventListener("pointerup", releasePointer, { passive: true });
    window.addEventListener("pointercancel", releasePointer, { passive: true });

    dom.viewport.addEventListener(
      "touchstart",
      (event) => {
        if (event.touches.length > 1) {
          multiTouchGesture = true;
          suppressGlobeClicks();
        }
      },
      { passive: true },
    );

    dom.viewport.addEventListener(
      "touchend",
      (event) => {
        if (multiTouchGesture || event.touches.length > 0) {
          suppressGlobeClicks();
        }

        if (event.touches.length === 0) {
          multiTouchGesture = false;
        }
      },
      { passive: true },
    );

    dom.viewport.addEventListener(
      "wheel",
      () => {
        pauseForWheel();
      },
      { passive: true },
    );
  }

  function setupResizeObserver() {
    if ("ResizeObserver" in window) {
      state.resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || !state.globe) {
          return;
        }

        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          state.globe.width(width).height(height);
        }
      });
      state.resizeObserver.observe(dom.container);
      return;
    }

    window.addEventListener("resize", () => {
      if (!state.globe) {
        return;
      }

      const rect = dom.container.getBoundingClientRect();
      state.globe.width(rect.width).height(rect.height);
    });
  }

  function setupVisibilityHandling() {
    document.addEventListener("visibilitychange", () => {
      state.pageVisible = !document.hidden;

      if (!state.globe) {
        return;
      }

      if (document.hidden) {
        state.globe.pauseAnimation?.();
      } else {
        state.globe.resumeAnimation?.();
      }

      syncAutoRotate();
    });

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          state.inView = entries[0]?.isIntersecting ?? true;
          if (state.globe) {
            if (state.inView && state.pageVisible) {
              state.globe.resumeAnimation?.();
            } else {
              state.globe.pauseAnimation?.();
            }
          }
          syncAutoRotate();
        },
        { threshold: 0.03 },
      );
      observer.observe(dom.experience);
    }
  }

  function openLightbox(index, trigger) {
    if (!state.drawerPhotos[index]) {
      return;
    }

    state.lightboxPhotos = state.drawerPhotos;
    state.lightboxIndex = index;
    state.lightboxReturnFocus = trigger ?? document.activeElement;
    renderLightboxPhoto();

    if (!dom.lightbox.open) {
      if (typeof dom.lightbox.showModal === "function") {
        dom.lightbox.showModal();
      } else {
        dom.lightbox.setAttribute("open", "");
      }
    }
  }

  function renderLightboxPhoto() {
    const photos = state.lightboxPhotos;
    const photo = photos[state.lightboxIndex];

    if (!photo) {
      return;
    }

    dom.lightboxImage.hidden = false;
    dom.lightboxError.hidden = true;
    dom.lightboxImage.src = photo.src;
    dom.lightboxImage.alt = photo.alt || photo.caption || "Travel photo";
    dom.lightboxCaption.textContent = photo.caption || "Travel photo";
    dom.lightboxCounter.textContent = `${state.lightboxIndex + 1} / ${photos.length}`;
    dom.lightboxPrev.hidden = photos.length < 2;
    dom.lightboxNext.hidden = photos.length < 2;
  }

  function stepLightbox(direction) {
    const total = state.lightboxPhotos.length;
    if (total < 2) {
      return;
    }

    state.lightboxIndex = (state.lightboxIndex + direction + total) % total;
    renderLightboxPhoto();
  }

  function closeLightbox() {
    if (dom.lightbox.open) {
      if (typeof dom.lightbox.close === "function") {
        dom.lightbox.close();
      } else {
        dom.lightbox.removeAttribute("open");
      }
    }
  }

  function bindStaticInterfaceEvents() {
    dom.retry.addEventListener("click", () => window.location.reload());
    dom.rotationToggle.addEventListener("click", toggleRotation);
    dom.resetView.addEventListener("click", resetView);
    dom.drawerClose.addEventListener("click", closeCountryPanel);
    dom.viewport.addEventListener("keydown", handleViewportKeydown);

    // The scrim remains intentionally non-blocking so another country can be
    // chosen while the desktop panel is open.
    dom.scrim.addEventListener("click", closeCountryPanel);

    dom.lightboxClose.addEventListener("click", closeLightbox);
    dom.lightboxPrev.addEventListener("click", () => stepLightbox(-1));
    dom.lightboxNext.addEventListener("click", () => stepLightbox(1));

    dom.lightbox.addEventListener("click", (event) => {
      if (event.target === dom.lightbox) {
        closeLightbox();
      }
    });

    dom.lightbox.addEventListener("close", () => {
      if (state.lightboxReturnFocus?.isConnected) {
        state.lightboxReturnFocus.focus({ preventScroll: true });
      }
      state.lightboxReturnFocus = null;
    });

    dom.lightboxImage.addEventListener("error", () => {
      dom.lightboxImage.hidden = true;
      dom.lightboxError.hidden = false;
    });

    document.addEventListener("keydown", (event) => {
      if (dom.lightbox.open) {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          stepLightbox(-1);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          stepLightbox(1);
        }
        return;
      }

      if (event.key === "Escape" && state.panelOpen) {
        event.preventDefault();
        closeCountryPanel();
      }
    });

    reducedMotionQuery.addEventListener?.("change", (event) => {
      if (event.matches) {
        state.rotationEnabled = false;
      }
      syncAutoRotate();
    });
  }

  async function createGlobe() {
    if (state.startupCompleted || !dom.fallback.hidden) {
      return;
    }

    if (typeof window.Globe !== "function") {
      throw new Error("Globe.gl did not load.");
    }

    const rect = dom.container.getBoundingClientRect();
    dom.container.innerHTML = "";

    const globe = window.Globe()(dom.container, {
      rendererConfig: {
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      },
    });

    if (!globe) {
      throw new Error("The WebGL renderer could not be created.");
    }

    state.globe = globe;
    state.cityPoints = buildCityPoints();
    state.microstatePoints = buildMicrostatePoints();
    const markerPoints = [...state.microstatePoints, ...state.cityPoints];
    let readyHandled = false;

    const markGlobeReady = () => {
      if (readyHandled) {
        return;
      }

      readyHandled = true;
      window.clearTimeout(state.globeReadyTimer);
      state.globeReadyTimer = null;
      globe.resumeAnimation?.();
      syncAutoRotate();
      hideLoading();
    };

    globe
      .width(Math.max(1, rect.width))
      .height(Math.max(1, rect.height))
      .backgroundColor("#eaf6fc")
      .globeImageUrl(TEXTURE_URLS.earth)
      .bumpImageUrl(TEXTURE_URLS.bump)
      .showAtmosphere(true)
      .atmosphereColor("#6fcaff")
      .atmosphereAltitude(0.18)
      .showGraticules(true)
      .polygonsData(state.countries)
      .polygonCapColor((feature) => getPolygonCapColor(feature))
      .polygonSideColor((feature) => getPolygonSideColor(feature))
      .polygonStrokeColor((feature) => getPolygonStrokeColor(feature))
      .polygonAltitude((feature) => getPolygonAltitude(feature))
      .polygonCapCurvatureResolution(5)
      .polygonsTransitionDuration(360)
      .polygonLabel((feature) => polygonLabel(feature))
      .onPolygonHover((feature) => handlePolygonHover(feature))
      .onPolygonClick((feature) => handleCountryClick(feature))
      .pointsData(markerPoints)
      .pointLat("lat")
      .pointLng("lng")
      .pointColor((point) => getPointColor(point))
      .pointAltitude((point) => getPointAltitude(point))
      .pointRadius((point) => getPointRadius(point))
      .pointResolution(14)
      .pointsMerge(false)
      .pointLabel((point) => pointLabel(point))
      .onPointHover((point) => handlePointHover(point))
      .onPointClick((point) => handlePointClick(point))
      .ringsData(state.cityPoints)
      .ringLat("lat")
      .ringLng("lng")
      .ringAltitude(0.029)
      .ringResolution(48)
      .ringMaxRadius(0.8)
      .ringPropagationSpeed(1.25)
      .ringRepeatPeriod(2100)
      .ringColor((point) => {
        if (state.selectedCode === point.countryCode) {
          return (progress) =>
            `rgba(224, 215, 255, ${Math.max(0, 0.9 * (1 - progress)).toFixed(3)})`;
        }

        return (progress) =>
          `rgba(173, 150, 245, ${Math.max(0, 0.8 * (1 - progress)).toFixed(3)})`;
      })
      .onGlobeReady(markGlobeReady);

    // Some mobile WebViews never emit onGlobeReady after losing the GPU
    // context. The renderer already exists at this point, so reveal the page
    // after a short grace period instead of trapping the user on the loader.
    state.globeReadyTimer = window.setTimeout(
      markGlobeReady,
      GLOBE_READY_GRACE,
    );

    const material = globe.globeMaterial();
    if (material) {
      material.color?.set("#d9efff");
      material.emissive?.set("#082941");
      material.specular?.set("#000000");
      if ("emissiveIntensity" in material) {
        material.emissiveIntensity = 0.3;
      }
      if ("shininess" in material) {
        material.shininess = 0;
      }
      if ("bumpScale" in material) {
        material.bumpScale = 1.4;
      }
      material.needsUpdate = true;
    }

    globe.scene().traverse((object) => {
      if (object.isAmbientLight) {
        object.intensity = 0.72;
      }

      if (object.isDirectionalLight) {
        object.intensity = 1.85;
        object.position.set(-130, 170, 150);
      }
    });

    bindGlobeControls();
    setupResizeObserver();
    setupVisibilityHandling();

    globe.pointOfView(getInitialView(), 0);
    syncAutoRotate();
  }

  async function init() {
    state.startupWatchdog = window.setTimeout(() => {
      if (!state.startupCompleted) {
        showFatal(
          "The globe took too long to start on this device. Please check your connection and try again.",
        );
      }
    }, STARTUP_TIMEOUT);

    try {
      bindStaticInterfaceEvents();
      syncAutoRotate();
      updateStats();
    } catch (error) {
      console.error(error);
      showFatal(
        "The travel page could not finish starting in this browser. Please try again.",
      );
      return;
    }

    setLoadingMessage("Loading travel map…");

    const [geoResult, travelResult] = await Promise.all([
      settlePromise(fetchJSON(COUNTRIES_URL)),
      settlePromise(fetchJSON(DATA_URL)),
    ]);

    if (state.startupCompleted || !dom.fallback.hidden) {
      return;
    }

    if (geoResult.status === "rejected") {
      console.error(geoResult.reason);
      showFatal(
        "The country map could not be loaded. Check your connection and try again.",
      );
      return;
    }

    const geoJSON = geoResult.value;
    if (!geoJSON || !Array.isArray(geoJSON.features)) {
      showFatal("The country boundary file is not a valid GeoJSON FeatureCollection.");
      return;
    }

    state.countries = geoJSON.features.filter(
      (feature) =>
        feature &&
        feature.geometry &&
        feature.properties &&
        feature.geometry.type,
    );

    state.countries.forEach((feature) => {
      state.featureByCode.set(getFeatureCode(feature), feature);
    });

    if (travelResult.status === "fulfilled") {
      try {
        state.travelByCode = normalizeTravelData(travelResult.value);
      } catch (error) {
        console.error(error);
        showNotice(
          "Travel records could not be read. The globe is available in its empty state.",
        );
      }
    } else {
      console.error(travelResult.reason);
      showNotice(
        "Travel records are temporarily unavailable. The globe is still ready to explore.",
      );
    }

    updateStats();
    setLoadingMessage("Building your 3D world…");

    try {
      await createGlobe();
    } catch (error) {
      console.error(error);
      state.globe = null;
      showFatal(
        "WebGL or Globe.gl could not start in this browser. Update the browser or enable hardware acceleration, then try again.",
      );
    }
  }

  init().catch((error) => {
    console.error(error);
    if (!state.startupCompleted) {
      showFatal(
        "The globe could not start because of an unexpected browser error. Please try again.",
      );
    }
  });
})();
