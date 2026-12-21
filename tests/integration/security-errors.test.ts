import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createAdmin, registerUser } from '../helpers/api.js';
import { closeDatabase, resetDatabase } from '../helpers/db.js';

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await closeDatabase();
});

describe('Инфраструктура API и безопасность', () => {
  it('предоставляет health-check, OpenAPI JSON и Swagger UI', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({
      success: true,
      data: { status: 'ok', database: 'up' },
    });
    expect(health.headers['x-request-id']).toEqual(expect.any(String));
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-powered-by']).toBeUndefined();

    const openApi = await request(app).get('/api/openapi.json');
    expect(openApi.status).toBe(200);
    expect(openApi.body.openapi).toBe('3.0.3');
    expect(openApi.body.info.title).toBe('ResourceBooking API');
    expect(openApi.body.servers[0].url).toBe('/api/v1');
    expect(openApi.body.components.securitySchemes.bearerAuth.scheme).toBe('bearer');
    expect(Object.keys(openApi.body.paths)).toEqual(
      expect.arrayContaining([
        '/auth/register',
        '/auth/login',
        '/users/me',
        '/resources',
        '/resources/{id}/managers',
        '/bookings',
        '/bookings/{id}/participants',
        '/calendar/resources/{resourceId}/availability',
        '/notifications/{id}/read',
      ]),
    );
    expect(Object.keys(openApi.body.paths).length).toBeGreaterThanOrEqual(28);

    const docs = await request(app).get('/api/docs/');
    expect(docs.status).toBe(200);
    expect(docs.headers['content-type']).toContain('text/html');
    expect(docs.text).toContain('swagger-ui');
    expect(docs.headers['content-security-policy']).toContain("script-src 'self' 'unsafe-inline'");
    expect(docs.headers['x-content-type-options']).toBe('nosniff');
  });

  it('возвращает единый формат ошибок для неизвестного маршрута и некорректного JSON', async () => {
    const missing = await request(app)
      .get('/api/v1/unknown-endpoint')
      .set('X-Request-Id', 'test-request-123');
    expect(missing.status).toBe(404);
    expect(missing.headers['x-request-id']).toBe('test-request-123');
    expect(missing.body).toEqual({
      success: false,
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'Маршрут GET /api/v1/unknown-endpoint не найден',
        requestId: 'test-request-123',
      },
    });

    const malformed = await request(app)
      .post('/api/v1/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken"');
    expect(malformed.status).toBe(400);
    expect(malformed.body).toMatchObject({
      success: false,
      error: { code: 'INVALID_JSON' },
    });
    expect(malformed.body.error).not.toHaveProperty('stack');
    expect(malformed.body.error.requestId).toEqual(expect.any(String));
  });

  it('возвращает структурированные ошибки валидации и не пропускает неизвестные поля', async () => {
    const invalid = await request(app).post('/api/v1/auth/register').send({
      email: 'not-an-email',
      password: 'short',
      firstName: '',
      lastName: 'User',
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body.success).toBe(false);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalid.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'email' }),
        expect.objectContaining({ path: 'password' }),
        expect.objectContaining({ path: 'firstName' }),
      ]),
    );
    expect(JSON.stringify(invalid.body)).not.toContain('short');

    const user = await registerUser(app);
    const selfEscalation = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', user.authHeader)
      .send({ role: 'ADMIN' });
    expect(selfEscalation.status).toBe(422);
    expect(selfEscalation.body.error.code).toBe('VALIDATION_ERROR');
    expect(await prismaRole(user.id)).toBe('USER');
  });

  it('настраивает CORS только для разрешённых источников', async () => {
    const allowed = await request(app).get('/health').set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const preflight = await request(app)
      .options('/api/v1/bookings')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Authorization, Content-Type');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-methods']).toContain('POST');
    expect(preflight.headers['access-control-allow-headers']).toContain('Authorization');

    const denied = await request(app).get('/health').set('Origin', 'https://evil.example');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('CORS_ORIGIN_DENIED');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('применяет ограничение частоты запросов и защитные HTTP-заголовки к API', async () => {
    const admin = await createAdmin(app);
    const response = await request(app)
      .get('/api/v1/resources')
      .set('Authorization', admin.authHeader);
    expect(response.status).toBe(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['ratelimit-policy']).toContain('10000');
    expect(response.headers['ratelimit']).toEqual(expect.any(String));
    expect(response.headers['referrer-policy']).toBe('no-referrer');
  });
});

async function prismaRole(userId: string): Promise<string> {
  const { prisma } = await import('../../src/lib/prisma.js');
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { role: true },
  });
  return user.role;
}
