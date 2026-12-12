const { ApiError } = require('../utils/ApiError');

function extractGoogleStructuredAddress(result) {
  const components = Array.isArray(result?.address_components) ? result.address_components : [];
  const findComp = (...types) => {
    for (const type of types) {
      const match = components.find((c) => Array.isArray(c.types) && c.types.includes(type));
      if (match && match.long_name) {
        return String(match.long_name).trim();
      }
    }
    return '';
  };

  const subpremise = findComp('subpremise');
  const premise = findComp('premise');
  const streetNumber = findComp('street_number');
  const route = findComp('route');
  const line1Parts = [subpremise, premise, streetNumber, route].filter(Boolean);
  let line1 = line1Parts.join(', ');
  if (!line1 && typeof result?.formatted_address === 'string') {
    line1 = result.formatted_address.split(',')[0].trim();
  }

  const line2 = findComp('sublocality_level_1', 'sublocality_level_2', 'sublocality', 'neighborhood');
  // Only use explicit 'landmark' type; never populate arbitrary nearby businesses (establishment/POI)
  const landmark = findComp('landmark');
  const city = findComp('locality', 'postal_town', 'administrative_area_level_3', 'administrative_area_level_2');
  const state = findComp('administrative_area_level_1');
  const postalCode = findComp('postal_code');

  return { line1, line2, landmark, city, state, postalCode };
}

function extractNominatimStructuredAddress(payload) {
  const addr = payload?.address && typeof payload.address === 'object' ? payload.address : {};
  const str = (val) => (typeof val === 'string' ? val.trim() : '');

  const house = str(addr.house_number) || str(addr.house_name);
  const road =
    str(addr.road) ||
    str(addr.pedestrian) ||
    str(addr.footway) ||
    str(addr.residential) ||
    str(addr.path);
  const building = str(addr.building);

  const line1Parts = [house, road].filter(Boolean);
  let line1 = line1Parts.join(', ');
  if (!line1) {
    line1 = building;
  }
  if (!line1 && typeof payload?.display_name === 'string') {
    line1 = payload.display_name.split(',')[0].trim();
  }

  let line2 =
    str(addr.suburb) ||
    str(addr.neighbourhood) ||
    str(addr.city_district) ||
    str(addr.quarter) ||
    str(addr.residential);
  if (line2 && line2 === line1) {
    line2 = '';
  }

  // Never treat nearby businesses/POIs as landmarks.
  const landmark = '';
  const city =
    str(addr.city) ||
    str(addr.town) ||
    str(addr.village) ||
    str(addr.municipality) ||
    str(addr.county) ||
    str(addr.state_district);
  const state = str(addr.state);
  const postalCode = str(addr.postcode);

  return {
    formattedAddress: str(payload?.display_name),
    line1,
    line2,
    landmark,
    city,
    state,
    postalCode,
    attribution: '© OpenStreetMap contributors'
  };
}

function createGoogleGeocodingProvider({ apiKey, timeoutMs = 5000 }) {
  async function fetchJson(url) {
    let response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      if (err && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
        throw new ApiError(503, 'Geocoding service timed out; enter address manually', {
          code: 'GEOCODING_UNAVAILABLE'
        });
      }
      throw new ApiError(503, 'Geocoding service unavailable; enter address manually', {
        code: 'GEOCODING_UNAVAILABLE'
      });
    }

    if (!response.ok) {
      throw new ApiError(503, 'Geocoding service unavailable; enter address manually', {
        code: 'GEOCODING_UNAVAILABLE'
      });
    }
    return response.json();
  }

  return {
    name: 'google',
    async geocode(address) {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
        address
      )}&key=${encodeURIComponent(apiKey)}`;
      const payload = await fetchJson(url);
      const first = payload?.results?.[0];
      if (!first) {
        throw ApiError.notFound('No matching location found for address', 'GEOCODE_NOT_FOUND');
      }
      return {
        formattedAddress: first.formatted_address,
        lat: first.geometry?.location?.lat,
        lng: first.geometry?.location?.lng,
        attribution: ''
      };
    },
    async reverseGeocode(lat, lng) {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(
        apiKey
      )}`;
      const payload = await fetchJson(url);
      const first = payload?.results?.[0];
      if (!first) {
        throw ApiError.notFound('No address found for coordinates', 'REVERSE_GEOCODE_NOT_FOUND');
      }
      const structured = extractGoogleStructuredAddress(first);
      return {
        formattedAddress: first.formatted_address,
        ...structured,
        lat,
        lng,
        attribution: ''
      };
    }
  };
}

/**
 * OpenStreetMap Nominatim provider for development, testing, and low-volume
 * user-triggered lookups ONLY (not for autocomplete, bulk geocoding, or high-volume commercial traffic).
 * Enforces a process-wide serialized queue of >= minIntervalMs (default 1000ms) across all users.
 */
function createNominatimGeocodingProvider({
  baseUrl = 'https://nominatim.openstreetmap.org',
  userAgent,
  minIntervalMs = 1000,
  maxQueueWaitMs = 5000,
  timeoutMs = 5000
}) {
  const normalizedBaseUrl = String(baseUrl).replace(/\/+$/, '');
  let queueTail = Promise.resolve();
  let nextSlotAt = 0;

  function scheduleRateLimited(task) {
    const now = Date.now();
    const scheduledStart = Math.max(now, nextSlotAt);
    const projectedWait = scheduledStart - now;
    if (projectedWait > maxQueueWaitMs) {
      return Promise.reject(
        new ApiError(429, 'Geocoding service is busy; please enter address manually', {
          code: 'GEOCODING_RATE_LIMITED'
        })
      );
    }

    nextSlotAt = scheduledStart + minIntervalMs;

    const run = queueTail.then(async () => {
      const delay = scheduledStart - Date.now();
      if (delay > 0) {
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      return task();
    });

    queueTail = run.catch(() => {});
    return run;
  }

  async function requestNominatim(pathWithQuery) {
    return scheduleRateLimited(async () => {
      const url = `${normalizedBaseUrl}${pathWithQuery}`;
      let response;
      try {
        // Privacy: transmit ONLY coordinates/query and required User-Agent; never send customer PII or tokens.
        response = await fetch(url, {
          headers: {
            'User-Agent': userAgent,
            'Accept-Language': 'en-IN,en;q=0.9',
            Accept: 'application/json'
          },
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (err) {
        if (err && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
          throw new ApiError(503, 'Geocoding service timed out; enter address manually', {
            code: 'GEOCODING_UNAVAILABLE'
          });
        }
        throw new ApiError(503, 'Geocoding service unavailable; enter address manually', {
          code: 'GEOCODING_UNAVAILABLE'
        });
      }

      if (response.status === 429) {
        throw new ApiError(429, 'Geocoding rate limit reached; please enter address manually', {
          code: 'GEOCODING_RATE_LIMITED'
        });
      }

      if (response.status === 403 || response.status >= 500 || !response.ok) {
        throw new ApiError(503, 'Geocoding service unavailable; enter address manually', {
          code: 'GEOCODING_UNAVAILABLE'
        });
      }

      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new ApiError(503, 'Invalid response from geocoding service; enter address manually', {
          code: 'GEOCODING_UNAVAILABLE'
        });
      }
      return payload;
    });
  }

  return {
    name: 'nominatim',
    async geocode(address) {
      const query = new URLSearchParams({
        format: 'jsonv2',
        q: address,
        addressdetails: '1',
        limit: '1'
      }).toString();
      const payload = await requestNominatim(`/search?${query}`);
      const first = Array.isArray(payload) ? payload[0] : null;
      if (!first) {
        throw ApiError.notFound('No matching location found for address', 'GEOCODE_NOT_FOUND');
      }
      return {
        formattedAddress: first.display_name || '',
        lat: Number(first.lat),
        lng: Number(first.lon),
        attribution: '© OpenStreetMap contributors'
      };
    },
    async reverseGeocode(lat, lng) {
      const query = new URLSearchParams({
        format: 'jsonv2',
        lat: String(lat),
        lon: String(lng),
        addressdetails: '1',
        zoom: '18'
      }).toString();
      const payload = await requestNominatim(`/reverse?${query}`);
      if (!payload || payload.error) {
        throw ApiError.notFound('No address found for coordinates', 'REVERSE_GEOCODE_NOT_FOUND');
      }
      const structured = extractNominatimStructuredAddress(payload);
      return {
        ...structured,
        lat,
        lng
      };
    }
  };
}

module.exports = {
  extractGoogleStructuredAddress,
  extractNominatimStructuredAddress,
  createGoogleGeocodingProvider,
  createNominatimGeocodingProvider
};
