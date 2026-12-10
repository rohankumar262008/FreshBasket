const express = require('express');
const request = require('supertest');
const { z } = require('zod');
const { loadEnv } = require('../src/config/env');
const { redactSensitive } = require('../src/config/logger');
const { assertPaise, rupeesToPaise, paiseToRupeesString, calculatePercentagePaise } = require('../src/utils/money');
const { validate } = require('../src/middlewares/validate');
const { createOtpIpRateLimiter, createOtpPhoneRateLimiter } = require('../src/middlewares/rateLimiter');
const { createErrorHandler } = require('../src/middlewares/errorHandler');

describe('Phase 1 — Config, Security Redaction, Money Utils & Middleware Unit Tests', () => {
  const baseEnv = {
    NODE_ENV: 'development',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/freshbasket?replicaSet=rs0',
    JWT_ACCESS_SECRET: 'a_very_strong_test_access_secret_32chars',
    JWT_REFRESH_SECRET: 'a_very_strong_test_refresh_secret_32chars',
    OTP_HASH_SECRET: 'a_very_strong_test_otp_hash_secret_32chars'
  };

  test('loadEnv enforces required secrets, explicit CORS origins, and production hardening', () => {
    expect(() => loadEnv({ ...baseEnv, JWT_ACCESS_SECRET: 'short' }, { loadDotenv: false })).toThrow(
      /JWT_ACCESS_SECRET/
    );
    expect(() => loadEnv({ ...baseEnv, CORS_ORIGINS: '*' }, { loadDotenv: false })).toThrow(/CORS_ORIGINS/);
    expect(() =>
      loadEnv(
        {
          ...baseEnv,
          NODE_ENV: 'production',
          COOKIE_SECURE: 'false',
          OTP_MODE: 'provider'
        },
        { loadDotenv: false }
      )
    ).toThrow(/COOKIE_SECURE/);
    expect(() =>
      loadEnv(
        {
          ...baseEnv,
          NODE_ENV: 'production',
          COOKIE_SECURE: 'true',
          OTP_MODE: 'console'
        },
        { loadDotenv: false }
      )
    ).toThrow(/OTP_MODE=console/);

    // Staging enforces strong secrets & COOKIE_SECURE=true, while allowing OTP_MODE=console
    expect(() =>
      loadEnv(
        {
          ...baseEnv,
          NODE_ENV: 'staging',
          COOKIE_SECURE: 'true',
          OTP_HASH_SECRET: 'replace_with_strong_random_otp_secret_32chars'
        },
        { loadDotenv: false }
      )
    ).toThrow(/placeholder text in staging/);

    expect(() =>
      loadEnv(
        {
          ...baseEnv,
          NODE_ENV: 'staging',
          COOKIE_SECURE: 'false',
          OTP_MODE: 'console'
        },
        { loadDotenv: false }
      )
    ).toThrow(/COOKIE_SECURE must be true in staging/);

    const stagingEnv = loadEnv(
      {
        ...baseEnv,
        NODE_ENV: 'staging',
        COOKIE_SECURE: 'true',
        OTP_MODE: 'console'
      },
      { loadDotenv: false }
    );
    expect(stagingEnv.NODE_ENV).toBe('staging');
    expect(stagingEnv.OTP_MODE).toBe('console');
  });

  test('errorHandler suppresses internal error messages and stack traces in staging and production', async () => {
    const stagingApp = express();
    stagingApp.get('/boom', () => {
      throw new Error('Sensitive internal DB connection detail');
    });
    stagingApp.use(
      createErrorHandler({
        NODE_ENV: 'staging'
      })
    );

    const res = await request(stagingApp).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.debug).toBeUndefined();
    expect(res.body.error.stack).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('Sensitive internal DB connection detail');
  });

  test('redactSensitive removes OTP values, secrets, tokens, and auth headers', () => {
    const clean = redactSensitive({
      phone: '+919999999999',
      otp: '123456',
      OTP_HASH_SECRET: 'supersecret',
      authorization: 'Bearer abc.def.ghi',
      nested: {
        refreshToken: 'rt_123',
        razorpay_signature: 'sig_abc'
      }
    });

    expect(clean.phone).toBe('+919999999999');
    expect(clean.otp).toBe('[REDACTED]');
    expect(clean.OTP_HASH_SECRET).toBe('[REDACTED]');
    expect(clean.authorization).toBe('[REDACTED]');
    expect(clean.nested.refreshToken).toBe('[REDACTED]');
    expect(clean.nested.razorpay_signature).toBe('[REDACTED]');
  });

  test('integer paise money helpers prevent floating-point drift and reject invalid values', () => {
    expect(rupeesToPaise(19.99)).toBe(1999);
    expect(paiseToRupeesString(1999)).toBe('19.99');
    expect(calculatePercentagePaise(25000, 15)).toBe(3750);
    expect(assertPaise(0)).toBe(0);
    expect(() => assertPaise(19.5)).toThrow();
    expect(() => assertPaise(-100)).toThrow();
  });

  test('validate middleware parses body & query cleanly without mutating Express 5 req.query getter', async () => {
    const env = loadEnv(process.env, { loadDotenv: false, forceReload: true });
    const app = express();
    app.use(express.json());
    app.post(
      '/items',
      validate({
        query: z.object({ page: z.coerce.number().int().min(1).default(1) }),
        body: z.object({ name: z.string().min(2), pricePaise: z.number().int().nonnegative() })
      }),
      (req, res) => {
        res.json({ query: req.validatedQuery, body: req.body });
      }
    );
    app.use(createErrorHandler(env));

    const okRes = await request(app).post('/items?page=2').send({ name: 'Mango', pricePaise: 12000, extra: 'stripped' });
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({
      query: { page: 2 },
      body: { name: 'Mango', pricePaise: 12000 }
    });

    const badRes = await request(app).post('/items?page=0').send({ name: 'M', pricePaise: -5 });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('OTP phone-based and IP-based rate limiters enforce configured thresholds', async () => {
    const env = loadEnv(
      {
        ...baseEnv,
        OTP_IP_RATE_LIMIT_MAX: '5',
        OTP_PHONE_RATE_LIMIT_MAX: '2'
      },
      { loadDotenv: false }
    );

    const app = express();
    app.use(express.json());
    app.post('/otp-test', createOtpIpRateLimiter(env), createOtpPhoneRateLimiter(env), (_req, res) => {
      res.status(200).json({ ok: true });
    });

    // Same phone limited after 2 requests
    expect((await request(app).post('/otp-test').send({ phone: '+919876543210' })).status).toBe(200);
    expect((await request(app).post('/otp-test').send({ phone: '+919876543210' })).status).toBe(200);
    const phoneBlocked = await request(app).post('/otp-test').send({ phone: '+919876543210' });
    expect(phoneBlocked.status).toBe(429);
    expect(phoneBlocked.body.error.code).toBe('OTP_COOLDOWN');

    // Different phones still hit IP limit after total 5 requests
    expect((await request(app).post('/otp-test').send({ phone: '+919876543211' })).status).toBe(200);
    expect((await request(app).post('/otp-test').send({ phone: '+919876543212' })).status).toBe(200);
    const ipBlocked = await request(app).post('/otp-test').send({ phone: '+919876543213' });
    expect(ipBlocked.status).toBe(429);
    expect(ipBlocked.body.error.code).toBe('RATE_LIMITED');
  });
});
