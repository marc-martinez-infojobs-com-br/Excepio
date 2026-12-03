import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

// Clave de 32 bytes en base64 estándar (43 caracteres + '=').
// Se genera con: openssl rand -base64 32
export const ENCRYPTION_KEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/;

export const INVALID_ENCRYPTION_KEY_MESSAGE =
  'DATASOURCE_ENCRYPTION_KEY debe ser una clave de 32 bytes en base64 (openssl rand -base64 32)';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/**
 * Cifra y descifra las contraseñas de las fuentes de datos externas.
 * AES-256-GCM con IV aleatorio. Formato: v1:iv:tag:ciphertext (base64).
 * Los errores nunca incluyen la clave, el texto cifrado ni el texto en claro.
 */
@Injectable()
export class CredentialCipherService {
  private readonly key: Buffer;

  constructor(configService: ConfigService) {
    const key = configService.get<string>('DATASOURCE_ENCRYPTION_KEY');
    if (!key || !ENCRYPTION_KEY_PATTERN.test(key)) {
      throw new Error(INVALID_ENCRYPTION_KEY_MESSAGE);
    }
    this.key = Buffer.from(key, 'base64');
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, this.key, iv, { authTagLength: TAG_LENGTH });
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return [VERSION, iv, tag, ciphertext]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64')))
      .join(':');
  }

  decrypt(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 4 || parts[0] !== VERSION) {
      throw new Error('Formato de credencial cifrada no válido');
    }

    const [, iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, 'base64'));
    if (iv.length !== IV_LENGTH || tag.length !== TAG_LENGTH) {
      throw new Error('Formato de credencial cifrada no válido');
    }

    try {
      const decipher = createDecipheriv(ALGORITHM, this.key, iv, { authTagLength: TAG_LENGTH });
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    } catch {
      throw new Error('No se pudo descifrar la credencial');
    }
  }
}
