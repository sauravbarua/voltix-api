import type { Env } from './env.schema';

export class AppConfig {
  readonly nodeEnv: Env['NODE_ENV'];
  readonly port: number;
  readonly webOrigin: string;
  readonly swaggerEnabled: boolean;
  readonly databaseUrl: string;

  constructor(env: Env) {
    this.nodeEnv = env.NODE_ENV;
    this.port = env.PORT;
    this.webOrigin = env.WEB_ORIGIN;
    this.swaggerEnabled = env.SWAGGER_ENABLED;
    this.databaseUrl = env.DATABASE_URL;
  }
}
