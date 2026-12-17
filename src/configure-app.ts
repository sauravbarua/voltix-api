import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import type { AppConfig } from './config/app.config';

export const API_PREFIX = 'api/v1';

/** The OpenAPI document of the running routes. Swagger UI and `openapi:export` serve the same one. */
export function buildOpenApiDocument(app: INestApplication) {
  const options = new DocumentBuilder().setTitle('Voltix API').setVersion('1').build();
  return cleanupOpenApiDoc(SwaggerModule.createDocument(app, options));
}

export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  // In production one reverse proxy (nginx) is in front of the API. Trusting exactly one hop makes
  // `request.ip`, which the throttler uses, the address that proxy saw, and ignores forged entries.
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: config.webOrigin, credentials: true });
  app.setGlobalPrefix(API_PREFIX);
  app.enableShutdownHooks();

  if (config.swaggerEnabled) {
    SwaggerModule.setup('api/docs', app, () => buildOpenApiDocument(app));
  }
}
