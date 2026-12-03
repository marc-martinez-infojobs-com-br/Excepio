import { describe, it, expect } from 'vitest';
import { randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';

const KEY = randomBytes(32).toString('base64');
const OTHER_KEY = randomBytes(32).toString('base64');

function configWith(key: string | undefined): ConfigService {
  return {
    get: (name: string) => (name === 'DATASOURCE_ENCRYPTION_KEY' ? key : undefined),
  } as ConfigService;
}

function cipherWith(key: string | undefined): CredentialCipherService {
  return new CredentialCipherService(configWith(key));
}

// Sustituye una parte (iv, tag o ciphertext) del texto cifrado
function replacePart(payload: string, index: number, replace: (bytes: Buffer) => Buffer): string {
  const parts = payload.split(':');
  parts[index] = replace(Buffer.from(parts[index], 'base64')).toString('base64');
  return parts.join(':');
}

const flipFirstByte = (bytes: Buffer) => {
  const copy = Buffer.from(bytes);
  copy[0] ^= 0xff;
  return copy;
};

describe('CredentialCipherService', () => {
  describe('roundtrip', () => {
    it.each(['secret', 'Pässwörd_ñ@2026!', 'a', 'x'.repeat(128)])(
      'should decrypt what it encrypts (%s)',
      (plaintext) => {
        const cipher = cipherWith(KEY);
        expect(cipher.decrypt(cipher.encrypt(plaintext))).toBe(plaintext);
      },
    );

    it('should decrypt with another instance using the same key', () => {
      const encrypted = cipherWith(KEY).encrypt('secret');
      expect(cipherWith(KEY).decrypt(encrypted)).toBe('secret');
    });
  });

  describe('format', () => {
    it('should use the format v1:iv:tag:ciphertext in base64', () => {
      const encrypted = cipherWith(KEY).encrypt('secret');
      const [version, iv, tag, ciphertext, ...rest] = encrypted.split(':');

      expect(version).toBe('v1');
      expect(Buffer.from(iv, 'base64')).toHaveLength(12);
      expect(Buffer.from(tag, 'base64')).toHaveLength(16);
      expect(Buffer.from(ciphertext, 'base64').length).toBeGreaterThan(0);
      expect(rest).toEqual([]);
    });

    it('should not contain the plaintext', () => {
      const encrypted = cipherWith(KEY).encrypt('my-db-password');
      expect(encrypted).not.toContain('my-db-password');
      expect(encrypted).not.toContain(Buffer.from('my-db-password').toString('base64'));
    });
  });

  describe('random IV', () => {
    it('should produce a different result each time for the same plaintext', () => {
      const cipher = cipherWith(KEY);
      const first = cipher.encrypt('secret');
      const second = cipher.encrypt('secret');

      expect(first).not.toBe(second);
      expect(first.split(':')[1]).not.toBe(second.split(':')[1]);
      expect(cipher.decrypt(first)).toBe('secret');
      expect(cipher.decrypt(second)).toBe('secret');
    });
  });

  describe('tampered payload', () => {
    const cipher = cipherWith(KEY);
    const encrypted = cipher.encrypt('secret');

    it.each([
      ['iv', 1],
      ['tag', 2],
      ['ciphertext', 3],
    ])('should reject a modified %s', (_name, index) => {
      expect(() => cipher.decrypt(replacePart(encrypted, index, flipFirstByte))).toThrow();
    });

    it.each([
      ['an unknown version', encrypted.replace(/^v1:/, 'v2:')],
      ['missing parts', encrypted.split(':').slice(0, 3).join(':')],
      ['extra parts', `${encrypted}:extra`],
      ['a short IV', replacePart(encrypted, 1, (iv) => iv.subarray(0, 8))],
      ['a short tag', replacePart(encrypted, 2, (tag) => tag.subarray(0, 8))],
      ['an empty string', ''],
      ['plain text', 'secret'],
    ])('should reject %s', (_name, payload) => {
      expect(() => cipher.decrypt(payload)).toThrow();
    });

    it('should not include the payload in the error message', () => {
      const tampered = replacePart(encrypted, 3, flipFirstByte);
      expect(() => cipher.decrypt(tampered)).toThrow(
        expect.objectContaining({ message: expect.not.stringContaining(tampered) }),
      );
    });
  });

  describe('different key', () => {
    it('should not decrypt with a different key', () => {
      const encrypted = cipherWith(KEY).encrypt('secret');
      expect(() => cipherWith(OTHER_KEY).decrypt(encrypted)).toThrow();
    });
  });

  describe('invalid key', () => {
    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['not base64', 'esto no es base64 !!!'.padEnd(44, '*')],
      ['16 bytes', randomBytes(16).toString('base64')],
      ['31 bytes', randomBytes(31).toString('base64')],
      ['33 bytes', randomBytes(33).toString('base64')],
      ['64 bytes', randomBytes(64).toString('base64')],
      ['32 bytes in hex', randomBytes(32).toString('hex')],
    ])('should refuse to start with a %s key', (_name, key) => {
      expect(() => cipherWith(key)).toThrow(/DATASOURCE_ENCRYPTION_KEY/);
    });

    it('should not include the key in the error message', () => {
      const badKey = randomBytes(16).toString('base64');
      expect(() => cipherWith(badKey)).toThrow(
        expect.objectContaining({ message: expect.not.stringContaining(badKey) }),
      );
    });
  });
});
