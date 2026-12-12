const express = require('express');
const { z } = require('zod');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const { sendSuccess } = require('../utils/ApiResponse');
const { createGeocodingService } = require('../services/geocoding.service');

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
  const geocodingService = createGeocodingService(env);

  router.use(authenticate, authorize('customer', 'admin'));

  router.get('/geocode', validate(geocodeSchema), async (req, res) => {
    const { address } = req.validatedQuery;
    const data = await geocodingService.geocode(address);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Address geocoded',
      data
    });
  });

  router.get('/reverse-geocode', validate(reverseGeocodeSchema), async (req, res) => {
    const { lat, lng } = req.validatedQuery;
    const data = await geocodingService.reverseGeocode(lat, lng);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Coordinates reverse-geocoded',
      data
    });
  });

  return router;
}

module.exports = {
  createMapsRouter
};
