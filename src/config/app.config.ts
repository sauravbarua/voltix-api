import type { Env } from './env.schema';

export class AppConfig {
  readonly nodeEnv: Env['NODE_ENV'];
  readonly port: number;
  readonly webOrigin: string;
  readonly swaggerEnabled: boolean;
  readonly databaseUrl: string;
  readonly jwtAccessSecret: string;
  readonly accessTokenTtlMinutes: number;
  readonly refreshTokenTtlDays: number;
  readonly bcryptCost: number;

  constructor(env: Env) {
    this.nodeEnv = env.NODE_ENV;
    this.port = env.PORT;
    this.webOrigin = env.WEB_ORIGIN;
    this.swaggerEnabled = env.SWAGGER_ENABLED;
    this.databaseUrl = env.DATABASE_URL;
    this.jwtAccessSecret = env.JWT_ACCESS_SECRET;
    this.accessTokenTtlMinutes = env.ACCESS_TOKEN_TTL_MINUTES;
    this.refreshTokenTtlDays = env.REFRESH_TOKEN_TTL_DAYS;
    this.bcryptCost = env.BCRYPT_COST;
  }
}
