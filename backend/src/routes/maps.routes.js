const express = require('express');
const { z } = require('zod');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const { sendSuccess } = require('../utils/ApiResponse');
const { ApiError } = require('../utils/ApiError');

const geocodeSchema = {
  query: z.object({
    address: z.string().trim().min(3).max(300)
  })
};

const reverseGeocodeSchema = {
  query: z.object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180)
  })
};

function createMapsRouter(env) {
  const router = express.Router();
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('customer', 'admin'));

  router.get('/geocode', validate(geocodeSchema), async (req, res) => {
    const apiKey = env.GOOGLE_MAPS_GEOCODING_API_KEY;
    if (!apiKey) {
      throw new ApiError(503, 'Google Maps Geocoding is not configured; use manual address entry', {
        code: 'MAPS_NOT_CONFIGURED'
      });
    }

    const { address } = req.validatedQuery;
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
      address
    )}&key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url);
    const payload = await response.json();
    const first = payload?.results?.[0];
    if (!first) {
      throw ApiError.notFound('No matching location found for address', 'GEOCODE_NOT_FOUND');
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Address geocoded',
      data: {
        formattedAddress: first.formatted_address,
        lat: first.geometry?.location?.lat,
        lng: first.geometry?.location?.lng
      }
    });
  });

  router.get('/reverse-geocode', validate(reverseGeocodeSchema), async (req, res) => {
    const apiKey = env.GOOGLE_MAPS_GEOCODING_API_KEY;
    if (!apiKey) {
      throw new ApiError(503, 'Google Maps Geocoding is not configured; use manual address entry', {
        code: 'MAPS_NOT_CONFIGURED'
      });
    }

    const { lat, lng } = req.validatedQuery;
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(
      apiKey
    )}`;
    const response = await fetch(url);
    const payload = await response.json();
    const first = payload?.results?.[0];
    if (!first) {
      throw ApiError.notFound('No address found for coordinates', 'REVERSE_GEOCODE_NOT_FOUND');
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Coordinates reverse-geocoded',
      data: {
        formattedAddress: first.formatted_address,
        lat,
        lng
      }
    });
  });

  return router;
}

module.exports = { createMapsRouter };
