import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { z } from '@excepio/shared';
import { ZodValidationPipe } from '@app/common/pipes/zod-validation.pipe';

const schema = z.object({
  name: z.string().min(1),
  nested: z.object({ port: z.number().int() }),
});

const metadata = { type: 'body' as const };

function getError(fn: () => unknown): BadRequestException {
  try {
    fn();
  } catch (error) {
    return error as BadRequestException;
  }
  throw new Error('Expected the pipe to throw');
}

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(schema);

  it('should return the parsed value without unknown keys', () => {
    const result = pipe.transform({ name: 'ok', nested: { port: 1 }, extra: true }, metadata);
    expect(result).toEqual({ name: 'ok', nested: { port: 1 } });
  });

  it('should throw BadRequestException with one error per invalid field', () => {
    const error = getError(() => pipe.transform({ name: '', nested: { port: 'x' } }, metadata));

    expect(error).toBeInstanceOf(BadRequestException);
    const body = error.getResponse() as {
      statusCode: number;
      errors: { field: string; message: string }[];
      message: string[];
    };
    expect(body.statusCode).toBe(400);
    expect(body.errors.map((e) => e.field).sort()).toEqual(['name', 'nested.port']);
    expect(body.message).toHaveLength(2);
    expect(body.message[0]).toMatch(/^(name|nested\.port): /);
  });

  it('should not include the received values in the errors', () => {
    const strict = new ZodValidationPipe(z.object({ password: z.string().max(3) }));
    const error = getError(() => strict.transform({ password: 'Sup3r-Secret!' }, metadata));

    expect(JSON.stringify(error.getResponse())).not.toContain('Sup3r-Secret!');
  });
});
