import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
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
import { FakeMssqlDriver, PROBE_RESULT, driverErrors } from '@test/helpers/fake-mssql-driver';
import {
  catalogHandler,
  createDataSourceTestContext,
} from '@test/helpers/data-source-test-context';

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
  let fake: FakeMssqlDriver;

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
    const context = createDataSourceTestContext();
    repository = context.repository;
    fake = context.fake;
    const service = context.service;

    const moduleRef = await Test.createTestingModule({
      controllers: [DataSourceController],
      providers: [{ provide: DataSourceService, useValue: service }],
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
    // Catálogo simulado de dbo.Logs y dbo.Exception_Manager para validar al guardar
    fake.succeed().onQuery(catalogHandler());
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

    it('POST with an invented column should return 400 with the field path and store nothing', async () => {
      const res = await request(app.getHttpServer())
        .post(BASE)
        .set(asAdmin())
        .send({
          ...createBody,
          fieldMapping: {
            ...createBody.fieldMapping,
            message: { column: 'ColumnaInventada', sqlType: 'nvarchar', maxLength: -1 },
          },
        });
      const list = await request(app.getHttpServer()).get(BASE).set(asAdmin());

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual([
        { field: 'fieldMapping.message.column', message: expect.any(String) },
      ]);
      expect(list.body).toEqual([]);
      expectNoPassword(res.body);
    });

    it('POST with an unknown platform should return 400 on platformId', async () => {
      const res = await request(app.getHttpServer())
        .post(BASE)
        .set(asAdmin())
        .send({ ...createBody, platformValueMap: [{ value: 'Bra.Api', platformId: 99 }] });

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual([
        expect.objectContaining({ field: 'platformValueMap.0.platformId' }),
      ]);
    });

    it('POST when the server is unreachable should return 400 on host', async () => {
      fake.failConnect(driverErrors.refused());

      const res = await request(app.getHttpServer()).post(BASE).set(asAdmin()).send(createBody);

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'host' })]);
    });

    it('PATCH with an invalid value should return 400 and keep the source', async () => {
      const { id } = await createSource();

      const res = await request(app.getHttpServer())
        .patch(`${BASE}/${id}`)
        .set(asAdmin())
        .send({
          ...updateBody,
          name: 'No debe guardarse',
          fieldMapping: {
            ...createBody.fieldMapping,
            platform: { column: 'Id', sqlType: 'int', maxLength: null },
          },
        });
      const get = await request(app.getHttpServer()).get(`${BASE}/${id}`).set(asAdmin());

      expect(res.status).toBe(400);
      // 'Bra.Api' no es un valor válido para la columna int Id
      expect(res.body.errors).toEqual([
        expect.objectContaining({ field: 'platformValueMap.0.value' }),
      ]);
      expect(get.body.name).toBe(createBody.name);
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

  describe('connection test', () => {
    const { host, port, database, username, password, encrypt, trustServerCertificate } =
      createBody;
    const connection = { host, port, database, username, password, encrypt, trustServerCertificate };

    it('POST /test-connection should return 200 with the compatibility level', async () => {
      const res = await request(app.getHttpServer())
        .post(`${BASE}/test-connection`)
        .set(asAdmin())
        .send(connection);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(PROBE_RESULT);
    });

    it('POST /test-connection with bad credentials should return 503 without the password', async () => {
      fake.failConnect(driverErrors.login());

      const res = await request(app.getHttpServer())
        .post(`${BASE}/test-connection`)
        .set(asAdmin())
        .send(connection);

      expect(res.status).toBe(503);
      expect(res.body).toEqual(
        expect.objectContaining({
          code: 'DATA_SOURCE_UNAVAILABLE',
          reason: 'LOGIN_FAILED',
          dataSourceName: null,
        }),
      );
      expectNoPassword(res.body);
    });

    it('POST /test-connection without password and without dataSourceId should return 400', async () => {
      const { password: _p, ...withoutPassword } = connection;

      const res = await request(app.getHttpServer())
        .post(`${BASE}/test-connection`)
        .set(asAdmin())
        .send(withoutPassword);

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'password' })]),
      );
    });

    it('POST /:id/test should return 200 and update the last check', async () => {
      const { id } = await createSource();

      const res = await request(app.getHttpServer()).post(`${BASE}/${id}/test`).set(asAdmin());
      const get = await request(app.getHttpServer()).get(`${BASE}/${id}`).set(asAdmin());

      expect(res.status).toBe(200);
      expect(res.body).toEqual(PROBE_RESULT);
      expect(get.body.lastCheckOk).toBe(true);
    });

    it('POST /:id/test with a timeout should return 503 and store the failed check', async () => {
      const { id } = await createSource();
      fake.failConnect(driverErrors.connectTimeout());

      const res = await request(app.getHttpServer()).post(`${BASE}/${id}/test`).set(asAdmin());
      const get = await request(app.getHttpServer()).get(`${BASE}/${id}`).set(asAdmin());

      expect(res.status).toBe(503);
      expect(res.body).toEqual(
        expect.objectContaining({ reason: 'TIMEOUT', dataSourceName: createBody.name }),
      );
      expect(get.body.lastCheckOk).toBe(false);
      expectNoPassword(res.body);
    });

    it('POST /:id/test with an unknown id should return 404', async () => {
      const res = await request(app.getHttpServer())
        .post(`${BASE}/00000000-0000-4000-8000-000000000000/test`)
        .set(asAdmin());
      expect(res.status).toBe(404);
    });
  });

  describe('introspection', () => {
    const { host, port, database, username, password, encrypt, trustServerCertificate } =
      createBody;
    const connection = { host, port, database, username, password, encrypt, trustServerCertificate };
    const logs = { tableSchema: 'dbo', tableName: 'Logs' };

    beforeEach(() => {
      fake.onQuery((text, inputs) => {
        if (text.includes('sys.columns')) {
          return inputs.tableName === 'Logs'
            ? [
                { name: 'Id', sqlType: 'int', maxLength: 4, nullable: false },
                { name: 'ApplicationContext', sqlType: 'varchar', maxLength: 250, nullable: true },
              ]
            : [];
        }
        if (text.includes('sys.objects')) return [{ schema: 'dbo', name: 'Logs', type: 'TABLE' }];
        if (text.includes('[ApplicationContext]')) return [{ value: 'Bra.Api', count: 10 }];
        return driverErrors.selectDenied();
      });
    });

    it('POST /introspect/tables should return the tables', async () => {
      const res = await request(app.getHttpServer())
        .post(`${BASE}/introspect/tables`)
        .set(asAdmin())
        .send(connection);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([{ schema: 'dbo', name: 'Logs', type: 'TABLE' }]);
    });

    it('POST /introspect/columns should return the columns', async () => {
      const res = await request(app.getHttpServer())
        .post(`${BASE}/introspect/columns`)
        .set(asAdmin())
        .send({ ...connection, ...logs });

      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        { name: 'Id', sqlType: 'int', maxLength: null, nullable: false },
        { name: 'ApplicationContext', sqlType: 'varchar', maxLength: 250, nullable: true },
      ]);
    });

    it('POST /introspect/columns with an unknown table should return 400 on tableName', async () => {
      const res = await request(app.getHttpServer())
        .post(`${BASE}/introspect/columns`)
        .set(asAdmin())
        .send({ ...connection, tableSchema: 'dbo', tableName: 'NoExiste' });

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'tableName' })]);
    });

    it('POST /introspect/distinct-values should return values with count', async () => {
      const res = await request(app.getHttpServer())
        .post(`${BASE}/introspect/distinct-values`)
        .set(asAdmin())
        .send({ ...connection, ...logs, column: 'ApplicationContext' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual([{ value: 'Bra.Api', count: 10 }]);
    });

    it('POST /introspect/distinct-values with an unknown column should return 400 on column', async () => {
      const res = await request(app.getHttpServer())
        .post(`${BASE}/introspect/distinct-values`)
        .set(asAdmin())
        .send({ ...connection, ...logs, column: 'NoExiste' });

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'column' })]);
    });

    it('POST /introspect/distinct-values without SELECT permission should return 403 with code', async () => {
      const res = await request(app.getHttpServer())
        .post(`${BASE}/introspect/distinct-values`)
        .set(asAdmin())
        .send({ ...connection, ...logs, column: 'Id' });

      expect(res.status).toBe(403);
      expect(res.body).toEqual(
        expect.objectContaining({ code: 'DATA_SOURCE_PERMISSION_DENIED', dataSourceName: null }),
      );
      expectNoPassword(res.body);
    });

    it('POST /introspect/tables with bad credentials should return 503', async () => {
      fake.failConnect(driverErrors.login());

      const res = await request(app.getHttpServer())
        .post(`${BASE}/introspect/tables`)
        .set(asAdmin())
        .send(connection);

      expect(res.status).toBe(503);
      expect(res.body.reason).toBe('LOGIN_FAILED');
    });

    it('POST /preview should return the mapped rows', async () => {
      fake.onQuery((text, inputs) => {
        if (text.includes('sys.columns')) {
          return inputs.tableName === 'Logs'
            ? [
                { name: 'Id', sqlType: 'int', maxLength: 4, nullable: false },
                { name: 'Message', sqlType: 'nvarchar', maxLength: -1, nullable: true },
                { name: 'TimeStamp', sqlType: 'datetime', maxLength: 8, nullable: true },
                { name: 'Level', sqlType: 'nvarchar', maxLength: -1, nullable: true },
                { name: 'ApplicationContext', sqlType: 'varchar', maxLength: 250, nullable: true },
              ]
            : [];
        }
        return [
          {
            Id: 7,
            Message: 'Petición completada',
            TimeStamp: new Date('2026-12-03T09:00:00.000Z'),
            Level: 'Error',
            ApplicationContext: 'Bra.Api',
          },
        ];
      });
      const { name: _n, type: _t, ...previewBody } = createBody;

      const res = await request(app.getHttpServer())
        .post(`${BASE}/preview`)
        .set(asAdmin())
        .send(previewBody);

      expect(res.status).toBe(200);
      expect(res.body.rows).toEqual([
        {
          id: '7',
          message: 'Petición completada',
          createdAt: '2026-12-03T09:00:00.000Z',
          levelId: 4,
          platformId: 5,
          stackTrace: null,
          userId: null,
          url: null,
          userAgent: null,
          appVersion: null,
          metadata: null,
        },
      ]);
    });

    it('POST /preview with an unknown column should return 400 with the field path', async () => {
      const { name: _n, type: _t, ...previewBody } = createBody;

      const res = await request(app.getHttpServer())
        .post(`${BASE}/preview`)
        .set(asAdmin())
        .send({
          ...previewBody,
          fieldMapping: {
            ...previewBody.fieldMapping,
            message: { column: 'NoExiste', sqlType: 'nvarchar', maxLength: -1 },
          },
        });

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'fieldMapping.message.column' })]),
      );
    });

    it('POST /introspect/columns without tableName should return 400', async () => {
      const res = await request(app.getHttpServer())
        .post(`${BASE}/introspect/columns`)
        .set(asAdmin())
        .send(connection);

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'tableName' })]),
      );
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
      ['POST', `${BASE}/test-connection`],
      ['POST', `${BASE}/${ID}/test`],
      ['POST', `${BASE}/introspect/tables`],
      ['POST', `${BASE}/introspect/columns`],
      ['POST', `${BASE}/introspect/distinct-values`],
      ['POST', `${BASE}/preview`],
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
      // 403 por rol, no por permisos en la fuente
      expect(res.body.code).toBeUndefined();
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
