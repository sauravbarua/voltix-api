import { Global, Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AppConfig } from '../config/app.config';

@Global()
@Module({
  imports: [
    DrizzleModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        drizzle,
        connection: { connectionString: config.databaseUrl, connectionTimeoutMillis: 2000 },
      }),
    }),
  ],
  exports: [DrizzleModule],
})
export class DatabaseModule {}
