const request = require('supertest');
const mongoose = require('mongoose');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const { runInTransaction, disconnectDatabase, connectDatabase } = require('../src/config/database');

describe('Phase 1 — Health Endpoint, Security Middlewares & Replica-Set Transactions', () => {
  let app;
  let env;

  beforeAll(() => {
    env = loadEnv(process.env, { loadDotenv: false, forceReload: true });
    app = createApp(env);
  });

  test('GET /api/v1/health returns 200 with replica-set transaction readiness', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('healthy');
    expect(res.body.data.service).toBe('freshbasket-backend');
    expect(res.body.data.database.connected).toBe(true);
    expect(res.body.data.database.replicaSet).toBe(true);
    expect(res.body.data.database.transactionsSupported).toBe(true);
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('GET unknown route returns standardized 404 envelope', async () => {
    const res = await request(app).get('/api/v1/non-existent');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      message: 'Route not found: GET /api/v1/non-existent',
      error: {
        code: 'ROUTE_NOT_FOUND',
        details: []
      }
    });
  });

  test('Malformed JSON returns standardized 400 INVALID_JSON envelope', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"brokenJson": ');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  test('CORS allows configured origin with credentials and blocks unauthorized origin', async () => {
    const allowedRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5173');

    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowedRes.headers['access-control-allow-credentials']).toBe('true');

    const blockedRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example.com');

    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.success).toBe(false);
    expect(blockedRes.body.error.code).toBe('CORS_FORBIDDEN');
  });

  test('MongoMemoryReplSet commits and rolls back ACID transactions cleanly', async () => {
    const TestSchema = new mongoose.Schema({ name: String, stock: Number });
    const TxSmokeModel = mongoose.models.TxSmoke || mongoose.model('TxSmoke', TestSchema);

    const created = await TxSmokeModel.create({ name: 'Apples', stock: 10 });

    // Commit path
    await runInTransaction(async (session) => {
      await TxSmokeModel.updateOne({ _id: created._id }, { $inc: { stock: -3 } }, { session });
    });
    const afterCommit = await TxSmokeModel.findById(created._id);
    expect(afterCommit.stock).toBe(7);

    // Abort/rollback path
    await expect(
      runInTransaction(async (session) => {
        await TxSmokeModel.updateOne({ _id: created._id }, { $inc: { stock: -5 } }, { session });
        throw new Error('Simulated failure after write');
      })
    ).rejects.toThrow('Simulated failure after write');

    const afterRollback = await TxSmokeModel.findById(created._id);
    expect(afterRollback.stock).toBe(7);
  });

  test('GET /api/v1/health returns 503 when database is disconnected and recovers on reconnect', async () => {
    await disconnectDatabase();
    const downRes = await request(app).get('/api/v1/health');
    expect(downRes.status).toBe(503);
    expect(downRes.body.success).toBe(false);
    expect(downRes.body.error.code).toBe('SERVICE_UNAVAILABLE');

    await connectDatabase(process.env.MONGODB_URI, { requireReplicaSet: true });
    const upRes = await request(app).get('/api/v1/health');
    expect(upRes.status).toBe(200);
    expect(upRes.body.success).toBe(true);
  });
});
