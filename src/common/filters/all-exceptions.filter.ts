import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ZodValidationException } from 'nestjs-zod';
import { ZodError } from 'zod';
import { AppError } from '../errors/app-error';
import type { ErrorCode } from '../errors/error-codes';

export interface ErrorBody {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details?: unknown;
}

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 404:
      return 'NOT_FOUND';
    case 429:
      return 'TOO_MANY_REQUESTS';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST';
  }
}

function messageOf(exception: HttpException): string {
  const response = exception.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  if (Array.isArray(message)) return message.join('; ');
  return typeof message === 'string' ? message : exception.message;
}

export function toErrorBody(exception: unknown): ErrorBody {
  if (exception instanceof AppError) {
    const { statusCode, code, message, details } = exception;
    return details === undefined
      ? { statusCode, code, message }
      : { statusCode, code, message, details };
  }
  // Before HttpException: ZodValidationException extends it.
  if (exception instanceof ZodValidationException) {
    const error = exception.getZodError();
    const details =
      error instanceof ZodError
        ? error.issues.map((issue) => ({
            path: issue.path.map(String).join('.'),
            message: issue.message,
          }))
        : undefined;
    return { statusCode: 400, code: 'VALIDATION_ERROR', message: 'Validation failed', details };
  }
  if (exception instanceof HttpException) {
    const statusCode = exception.getStatus();
    return { statusCode, code: codeForStatus(statusCode), message: messageOf(exception) };
  }
  return { statusCode: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };
}

// No stack and only the first message line: Drizzle errors carry the query
// parameters on the following lines, and those can contain personal data.
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'Unknown error';
  const cause =
    error.cause instanceof Error ? ` (cause: ${error.cause.message.split('\n')[0]})` : '';
  return `${error.name}: ${error.message.split('\n')[0]}${cause}`;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const body = toErrorBody(exception);
    if (body.code === 'INTERNAL_ERROR') this.logger.error(describeError(exception));
    this.httpAdapterHost.httpAdapter.reply(
      host.switchToHttp().getResponse(),
      body,
      body.statusCode,
    );
  }
}
