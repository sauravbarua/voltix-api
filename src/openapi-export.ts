import 'reflect-metadata';
import { writeFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { API_PREFIX, buildOpenApiDocument } from './configure-app';

const OUTPUT = 'openapi.json';

/**
 * Writes the OpenAPI document of the API for the web client. Preview mode builds the route graph
 * without creating the providers, so no database, Redis or mail server is needed.
 */
async function exportOpenApi(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    preview: true,
    abortOnError: false,
    logger: false,
  });
  app.setGlobalPrefix(API_PREFIX);
  const document = buildOpenApiDocument(app);
  await writeFile(OUTPUT, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${OUTPUT} (${Object.keys(document.paths).length} paths)`);
  await app.close();
}

exportOpenApi().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
