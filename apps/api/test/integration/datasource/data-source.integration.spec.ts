import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomBytes } from 'crypto';
import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { STATUS_ID, UserRole } from '@excepio/shared';
import type { CreateDataSourceDto } from '@excepio/shared';
import { JwtAuthGuard } from '@auth/guards/jwt-auth.guard';
import { RolesGuard } from '@auth/guards/roles.guard';
import { DataSourceController } from '@datasource/data-source.controller';
import { DataSourceService } from '@datasource/data-source.service';
import { DataSourceMemoryRepository } from '@datasource/repository';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';

const PASSWORD = 'Sup3r-Secret!';
const BASE = '/api/data-sources';

// Sustituye la autenticación JWT: el rol llega en la cabecera x-test-role.
// RolesGuard es el real.
class FakeJwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const role = req.headers['x-test-role'];
    if (!role) throw new UnauthorizedException();
    req.user = { id: 'test-user', role };
    return true;
  }
}

const createBody: CreateDataSourceDto = {
  name: 'BRA – Logs',
  type: 'SQLSERVER',
  host: 'localhost',
  port: 1433,
  database: 'EXCEPIO',
  username: 'sa',
  password: PASSWORD,
  encrypt: true,
  trustServerCertificate: true,
  tableSchema: 'dbo',
  tableName: 'Logs',
  timezone: 'UTC',
  fieldMapping: {
    id: { column: 'Id', sqlType: 'int', maxLength: null },
    message: { column: 'Message', sqlType: 'nvarchar', maxLength: -1 },
    createdAt: { column: 'TimeStamp', sqlType: 'datetime', maxLength: null },
    level: { column: 'Level', sqlType: 'nvarchar', maxLength: -1 },
    platform: { column: 'ApplicationContext', sqlType: 'varchar', maxLength: 250 },
  },
  emptyValues: [''],
  levelValueMap: [{ value: 'Error', levelId: 4 }],
  platformValueMap: [{ value: 'Bra.Api', label: 'API', platformId: 5 }],
};

const { password: _password, ...updateBody } = createBody;

describe('DataSource Integration Tests', () => {
  let app: INestApplication<App>;
  let repository: DataSourceMemoryRepository;

  const asAdmin = () => ({ 'x-test-role': UserRole.ADMINISTRADOR });
  const asUser = () => ({ 'x-test-role': UserRole.USUARIO });

  const expectNoPassword = (body: unknown) => {
    const json = JSON.stringify(body);
    expect(json).not.toContain(PASSWORD);
    expect(json).not.toContain('passwordEncrypted');
    expect(json).not.toMatch(/"password"/);
  };

  const createSource = async () => {
    const res = await request(app.getHttpServer()).post(BASE).set(asAdmin()).send(createBody);
    expect(res.status).toBe(201);
    return res.body as { id: string };
  };

  beforeAll(async () => {
    const key = randomBytes(32).toString('base64');
    const cipher = new CredentialCipherService({
      get: (name: string) => (name === 'DATASOURCE_ENCRYPTION_KEY' ? key : undefined),
    } as ConfigService);
    repository = new DataSourceMemoryRepository();

    const moduleRef = await Test.createTestingModule({
      controllers: [DataSourceController],
      providers: [
        { provide: DataSourceService, useValue: new DataSourceService(repository, cipher) },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(new FakeJwtAuthGuard())
      .overrideGuard(RolesGuard)
      .useValue(new RolesGuard(new Reflector()))
      .compile();

    app = moduleRef.createNestApplication();
    // Misma configuración que main.ts
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    repository.clear();
  });

  describe('as ADMINISTRADOR', () => {
    it('POST should create a source and never return the password', async () => {
      const res = await request(app.getHttpServer()).post(BASE).set(asAdmin()).send(createBody);

      expect(res.status).toBe(201);
      expect(res.body).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          name: createBody.name,
          hasPassword: true,
          statusId: STATUS_ID.ACTIVE,
        }),
      );
      expectNoPassword(res.body);
    });

    it('GET should list the sources without password', async () => {
      const { id } = await createSource();

      const res = await request(app.getHttpServer()).get(BASE).set(asAdmin());

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].id).toBe(id);
      expectNoPassword(res.body);
    });

    it('GET /:id should return the source without password', async () => {
      const { id } = await createSource();

      const res = await request(app.getHttpServer()).get(`${BASE}/${id}`).set(asAdmin());

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(id);
      expectNoPassword(res.body);
    });

    it('PATCH /:id without password should keep it', async () => {
      const { id } = await createSource();

      const res = await request(app.getHttpServer())
        .patch(`${BASE}/${id}`)
        .set(asAdmin())
        .send({ ...updateBody, name: 'BRA – Logs (editada)' });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe('BRA – Logs (editada)');
      expect(res.body.hasPassword).toBe(true);
      expectNoPassword(res.body);
    });

    it('DELETE /:id should soft delete and then GET /:id returns 404', async () => {
      const { id } = await createSource();

      const del = await request(app.getHttpServer()).delete(`${BASE}/${id}`).set(asAdmin());
      const get = await request(app.getHttpServer()).get(`${BASE}/${id}`).set(asAdmin());

      expect(del.status).toBe(200);
      expect(del.body.statusId).toBe(STATUS_ID.DELETED);
      expect(get.status).toBe(404);
    });

    it('POST /:id/activate should reactivate a deleted source', async () => {
      const { id } = await createSource();
      await request(app.getHttpServer()).delete(`${BASE}/${id}`).set(asAdmin());

      const res = await request(app.getHttpServer()).post(`${BASE}/${id}/activate`).set(asAdmin());

      expect(res.status).toBe(200);
      expect(res.body.statusId).toBe(STATUS_ID.ACTIVE);
    });

    it('POST without password should return 400 with the field error', async () => {
      const res = await request(app.getHttpServer()).post(BASE).set(asAdmin()).send(updateBody);

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'password' })]),
      );
    });

    it('POST with an invalid timezone should return 400 with the field error', async () => {
      const res = await request(app.getHttpServer())
        .post(BASE)
        .set(asAdmin())
        .send({ ...createBody, timezone: 'Europe/Atlantis' });

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'timezone' })]),
      );
      expectNoPassword(res.body);
    });

    it('GET /:id with a non UUID id should return 400', async () => {
      const res = await request(app.getHttpServer()).get(`${BASE}/123`).set(asAdmin());
      expect(res.status).toBe(400);
    });

    it('GET /:id with an unknown id should return 404', async () => {
      const res = await request(app.getHttpServer())
        .get(`${BASE}/00000000-0000-4000-8000-000000000000`)
        .set(asAdmin());
      expect(res.status).toBe(404);
    });
  });

  describe('as USUARIO', () => {
    const ID = '00000000-0000-4000-8000-000000000000';

    it.each([
      ['GET', BASE],
      ['GET', `${BASE}/${ID}`],
      ['POST', BASE],
      ['PATCH', `${BASE}/${ID}`],
      ['DELETE', `${BASE}/${ID}`],
      ['POST', `${BASE}/${ID}/activate`],
    ])('%s %s should return 403', async (method, url) => {
      const server = request(app.getHttpServer());
      const req =
        method === 'GET'
          ? server.get(url)
          : method === 'POST'
            ? server.post(url).send(createBody)
            : method === 'PATCH'
              ? server.patch(url).send(updateBody)
              : server.delete(url);

      const res = await req.set(asUser());

      expect(res.status).toBe(403);
    });

    it('should not create anything when USUARIO tries to POST', async () => {
      await request(app.getHttpServer()).post(BASE).set(asUser()).send(createBody);
      expect(await repository.findAll()).toEqual([]);
    });
  });

  describe('without authentication', () => {
    it('GET should return 401', async () => {
      const res = await request(app.getHttpServer()).get(BASE);
      expect(res.status).toBe(401);
    });
  });
});
