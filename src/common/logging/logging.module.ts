import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AppConfig } from '../../config/app.config';
import { buildLoggerOptions } from './logger-options';

@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({ pinoHttp: buildLoggerOptions(config.nodeEnv) }),
    }),
  ],
})
export class LoggingModule {}
