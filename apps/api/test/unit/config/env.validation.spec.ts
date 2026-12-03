import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { randomBytes } from 'crypto';
import { validate } from '@config/env.validation';

const validEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/excepio',
  CORS_ORIGIN: 'http://localhost:3001',
  JWT_SECRET: 'test-secret',
  DATASOURCE_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
};

describe('env validation', () => {
  it('should accept a valid configuration', () => {
    const config = validate(validEnv);
    expect(config.DATASOURCE_ENCRYPTION_KEY).toBe(validEnv.DATASOURCE_ENCRYPTION_KEY);
    expect(config.PORT).toBe(3000);
  });

  it('should fail without DATASOURCE_ENCRYPTION_KEY', () => {
    const { DATASOURCE_ENCRYPTION_KEY: _omit, ...env } = validEnv;
    expect(() => validate(env)).toThrow(/DATASOURCE_ENCRYPTION_KEY/);
  });

  it.each([
    ['empty', ''],
    ['16 bytes', randomBytes(16).toString('base64')],
    ['33 bytes', randomBytes(33).toString('base64')],
    ['hex', randomBytes(32).toString('hex')],
  ])('should fail with a %s DATASOURCE_ENCRYPTION_KEY', (_name, key) => {
    expect(() => validate({ ...validEnv, DATASOURCE_ENCRYPTION_KEY: key })).toThrow(
      /DATASOURCE_ENCRYPTION_KEY/,
    );
  });

  it('should not include the key value in the error message', () => {
    const badKey = randomBytes(16).toString('base64');
    expect(() => validate({ ...validEnv, DATASOURCE_ENCRYPTION_KEY: badKey })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(badKey) }),
    );
  });
});
