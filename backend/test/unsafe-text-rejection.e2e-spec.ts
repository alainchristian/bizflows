import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { createOrganizationWithOwner } from './utils/tenant-fixtures.js';

describe('Central NUL & lone-surrogate rejection (INSTRUCTION-017 Part A)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects NUL and lone surrogates in body (top-level, nested, array, key), query, and path across tenant, platform, and public routes with 400', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Safe Text Co',
    });

    // 1. Tenant route: body top-level NUL and lone surrogates -> 400
    for (const badName of ['Acme\u0000Corp', 'Acme\ud800Corp', 'Acme\udfffCorp']) {
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: badName })
        .expect(400);
    }

    // 2. Tenant route: nested object and array -> 400
    await request(app.getHttpServer())
      .post('/api/v1/sales/quotations')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({
        customerId: '00000000-0000-0000-0000-000000000000',
        currencyCode: 'USD',
        items: [{ catalogItemId: '00000000-0000-0000-0000-000000000000', quantity: 1, name: 'Bad\ud800Item' }],
      })
      .expect(400);

    // 3. Tenant route: object key containing NUL -> 400
    await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({ 'bad\u0000key': 'value', name: 'Valid Name' })
      .expect(400);

    // 4. Tenant route: query string NUL and lone surrogate -> 400
    await request(app.getHttpServer())
      .get('/api/v1/crm/customers?search=foo%00bar')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/crm/customers?search=foo%ED%A0%80bar')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(400);

    // 5. Tenant route: path containing %00 -> 400
    await request(app.getHttpServer())
      .get('/api/v1/crm/customers/abc%00def')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(400);

    // 6. Platform route: body & query NUL / lone surrogate -> 400
    await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin\u0000@example.com', password: 'password1234' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin\ud800@example.com', password: 'password1234' })
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/platform/organizations?search=bad%00query')
      .expect(400);

    // 7. Public route: path %00 and body lone surrogate -> 400 (with public security headers)
    const pubPathRes = await request(app.getHttpServer())
      .get('/api/v1/public/documents/abc%00def')
      .expect(400);
    expect(pubPathRes.headers['cache-control']).toBe('no-store');
    expect(pubPathRes.headers['referrer-policy']).toBe('no-referrer');
    expect(pubPathRes.headers['x-robots-tag']).toBe('noindex');

    await request(app.getHttpServer())
      .post('/api/v1/public/documents/abc/accept')
      .send({ responderName: 'ab\ud800' })
      .expect(400);

    // 8. Valid Unicode including surrogate pair (emoji / supplementary CJK) is preserved unaltered!
    const validRes = await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({ name: 'Rocket 🚀 𠀀 Ltd' })
      .expect(201);
    expect(validRes.body.name).toBe('Rocket 🚀 𠀀 Ltd');
  });

  it('rejects bodies nested deeper than 32 levels (including 5,000 nested arrays) with 400 and never 500', async () => {
    const owner = await createOrganizationWithOwner(app);

    // 35 nested objects (exceeds 32-level limit; even with a NUL at the bottom)
    let deepObj: Record<string, unknown> = { leaf: 'ok\u0000' };
    for (let i = 0; i < 35; i += 1) {
      deepObj = { nested: deepObj };
    }
    await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(deepObj)
      .expect(400);

    // 5,000 nested arrays sent as raw JSON — must return 400, never 500 stack overflow
    const deepArraysJson = `${'['.repeat(5000)}${']'.repeat(5000)}`;
    const deepArrRes = await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Content-Type', 'application/json')
      .send(deepArraysJson);
    expect(deepArrRes.status).toBe(400);
  });
});
