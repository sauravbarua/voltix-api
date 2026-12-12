import { HttpException, NotFoundException } from '@nestjs/common';
import { ZodValidationException } from 'nestjs-zod';
import { z } from 'zod';
import { AppError } from '../errors/app-error';
import { toErrorBody } from './all-exceptions.filter';

describe('toErrorBody', () => {
  it('keeps the code, status and details of an AppError', () => {
    const body = toErrorBody(new AppError('INSUFFICIENT_STOCK', 409, 'Not enough stock', { n: 2 }));

    expect(body).toEqual({
      statusCode: 409,
      code: 'INSUFFICIENT_STOCK',
      message: 'Not enough stock',
      details: { n: 2 },
    });
  });

  it('turns a Zod failure into VALIDATION_ERROR with one detail per issue', () => {
    const result = z.object({ pageSize: z.number() }).safeParse({});
    const body = toErrorBody(new ZodValidationException(result.error!));

    expect(body.statusCode).toBe(400);
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.details).toMatchObject([{ path: 'pageSize' }]);
  });

  it('maps HTTP exceptions to stable codes', () => {
    expect(toErrorBody(new NotFoundException('Cannot GET /x'))).toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Cannot GET /x',
    });
    expect(toErrorBody(new HttpException('Too many', 429)).code).toBe('TOO_MANY_REQUESTS');
    expect(toErrorBody(new HttpException('Teapot', 418)).code).toBe('BAD_REQUEST');
  });

  it('hides the message of unexpected errors', () => {
    const body = toErrorBody(new Error('password=hunter2'));

    expect(body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
    });
  });
});
