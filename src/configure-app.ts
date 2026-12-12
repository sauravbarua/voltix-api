import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import type { AppConfig } from './config/app.config';

export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: config.webOrigin, credentials: true });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();

  if (config.swaggerEnabled) {
    const options = new DocumentBuilder().setTitle('Voltix API').setVersion('1').build();
    SwaggerModule.setup('api/docs', app, () =>
      cleanupOpenApiDoc(SwaggerModule.createDocument(app, options)),
    );
  }
}
