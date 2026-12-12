import type { ExecutionContext } from '@nestjs/common';

type Handler = (...args: never[]) => unknown;

/** Just enough of an ExecutionContext for a guard: the request, plus a method of the controller class. */
export function httpContext<T extends object>(
  request: object,
  controller: new () => T,
  method: keyof T & string,
): ExecutionContext {
  const handler = (controller.prototype as Record<string, Handler>)[method];
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
    getClass: () => controller,
  } as unknown as ExecutionContext;
}
