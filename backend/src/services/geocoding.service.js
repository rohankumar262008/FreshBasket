const { ApiError } = require('../utils/ApiError');
const {
  createGoogleGeocodingProvider,
  createNominatimGeocodingProvider
} = require('../integrations/geocodingProvider');

function createGeocodingService(env) {
  const ttlMs = (env.GEOCODING_CACHE_TTL_SECONDS ?? 86400) * 1000;
  const maxEntries = env.GEOCODING_CACHE_MAX_ENTRIES ?? 2000;
  const cache = new Map();

  function getCached(key) {
    if (ttlMs <= 0 || maxEntries <= 0) return null;
    const entry = cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      cache.delete(key);
      return null;
    }
    // Refresh insertion order for LRU eviction
    cache.delete(key);
    cache.set(key, entry);
    return entry.value;
  }

  function setCached(key, value) {
    if (ttlMs <= 0 || maxEntries <= 0) return;
    if (cache.has(key)) {
      cache.delete(key);
    } else if (cache.size >= maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) {
        cache.delete(oldestKey);
      }
    }
    cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  function resolveProvider() {
    const selected =
      env.GEOCODING_PROVIDER || (env.GOOGLE_MAPS_GEOCODING_API_KEY ? 'google' : 'disabled');

    if (selected === 'nominatim') {
      if (!env.NOMINATIM_USER_AGENT) {
        throw new ApiError(503, 'Geocoding is not configured; use manual address entry', {
          code: 'MAPS_NOT_CONFIGURED'
        });
      }
      return createNominatimGeocodingProvider({
        baseUrl: env.NOMINATIM_BASE_URL,
        userAgent: env.NOMINATIM_USER_AGENT,
        minIntervalMs: env.NOMINATIM_MIN_INTERVAL_MS,
        maxQueueWaitMs: env.NOMINATIM_MAX_QUEUE_WAIT_MS,
        timeoutMs: env.NOMINATIM_TIMEOUT_MS
      });
    }

    if (selected === 'google') {
      if (!env.GOOGLE_MAPS_GEOCODING_API_KEY) {
        throw new ApiError(503, 'Google Maps Geocoding is not configured; use manual address entry', {
          code: 'MAPS_NOT_CONFIGURED'
        });
      }
      return createGoogleGeocodingProvider({
        apiKey: env.GOOGLE_MAPS_GEOCODING_API_KEY,
        timeoutMs: env.NOMINATIM_TIMEOUT_MS
      });
    }

    throw new ApiError(503, 'Geocoding is not configured; use manual address entry', {
      code: 'MAPS_NOT_CONFIGURED'
    });
  }

  const provider = (() => {
    try {
      return resolveProvider();
    } catch {
      return null;
    }
  })();

  function requireProvider() {
    if (!provider) {
      return resolveProvider();
    }
    return provider;
  }

  return {
    providerName: provider ? provider.name : 'disabled',
    async geocode(address) {
      const active = requireProvider();
      const cacheKey = `fwd:${active.name}:${address.trim().toLowerCase()}`;
      const cached = getCached(cacheKey);
      if (cached) {
        return { ...cached };
      }
      const result = await active.geocode(address);
      setCached(cacheKey, result);
      return result;
    },
    async reverseGeocode(lat, lng) {
      const active = requireProvider();
      // Round cache key to 5 decimals (~1.1 m) so slight GPS jitter hits cache
      const cacheKey = `rev:${active.name}:${lat.toFixed(5)},${lng.toFixed(5)}`;
      const cached = getCached(cacheKey);
      if (cached) {
        return { ...cached, lat, lng };
      }
      const result = await active.reverseGeocode(lat, lng);
      setCached(cacheKey, result);
      return { ...result, lat, lng };
    }
  };
}

module.exports = {
  createGeocodingService
};
