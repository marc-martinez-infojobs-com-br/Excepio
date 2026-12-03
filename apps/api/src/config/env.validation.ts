import { IsEnum, IsNotEmpty, IsNumber, IsString, Matches, validateSync } from 'class-validator';
import { plainToInstance, Transform } from 'class-transformer';
import {
  ENCRYPTION_KEY_PATTERN,
  INVALID_ENCRYPTION_KEY_MESSAGE,
} from '@datasource/crypto/credential-cipher.service';

export enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

export class EnvironmentVariables {
  @IsEnum(Environment)
  NODE_ENV: Environment = Environment.Development;

  @IsNumber()
  @Transform(({ value }) => parseInt(value, 10))
  PORT: number = 3000;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL: string;

  @IsString()
  @IsNotEmpty()
  CORS_ORIGIN: string;

  @IsString()
  @IsNotEmpty()
  JWT_SECRET: string;

  @IsString()
  JWT_EXPIRES_IN: string = '24h';

  // Cifrado de las credenciales de las fuentes de datos externas
  @Matches(ENCRYPTION_KEY_PATTERN, { message: INVALID_ENCRYPTION_KEY_MESSAGE })
  DATASOURCE_ENCRYPTION_KEY: string;
}

// Si falta alguna variable o no es válida, la API no arranca.
// El mensaje solo incluye el nombre de la variable y la regla, nunca su valor.
export function validate(config: Record<string, unknown>) {
  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validatedConfig, { skipMissingProperties: false });
  if (errors.length > 0) {
    const details = errors
      .map((error) => `${error.property}: ${Object.values(error.constraints ?? {}).join(', ')}`)
      .join('; ');
    throw new Error(`Variables de entorno no válidas: ${details}`);
  }

  return validatedConfig;
}
