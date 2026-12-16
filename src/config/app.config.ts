import type { Env } from './env.schema';

export class AppConfig {
  readonly nodeEnv: Env['NODE_ENV'];
  readonly port: number;
  readonly webOrigin: string;
  readonly swaggerEnabled: boolean;
  readonly databaseUrl: string;
  readonly redisUrl: string;
  readonly smtpHost: string;
  readonly smtpPort: number;
  readonly smtpSecure: boolean;
  readonly smtpUser: string | undefined;
  readonly smtpPass: string | undefined;
  readonly mailFrom: string;
  readonly jwtAccessSecret: string;
  readonly otpHmacSecret: string;
  readonly googleClientId: string;
  readonly googleClientSecret: string;
  readonly googleRedirectUri: string;
  readonly accessTokenTtlMinutes: number;
  readonly refreshTokenTtlDays: number;
  readonly bcryptCost: number;
  readonly cartTtlDays: number;
  readonly shippingFeeCents: number;
  readonly freeShippingThresholdCents: number;
  readonly stripeSecretKey: string;
  readonly stripeWebhookSecret: string;
  readonly checkoutReservationMinutes: number;
  readonly cloudinaryCloudName: string;
  readonly cloudinaryApiKey: string;
  readonly cloudinaryApiSecret: string;

  constructor(env: Env) {
    this.nodeEnv = env.NODE_ENV;
    this.port = env.PORT;
    this.webOrigin = env.WEB_ORIGIN;
    this.swaggerEnabled = env.SWAGGER_ENABLED;
    this.databaseUrl = env.DATABASE_URL;
    this.redisUrl = env.REDIS_URL;
    this.smtpHost = env.SMTP_HOST;
    this.smtpPort = env.SMTP_PORT;
    this.smtpSecure = env.SMTP_SECURE;
    this.smtpUser = env.SMTP_USER;
    this.smtpPass = env.SMTP_PASS;
    this.mailFrom = env.MAIL_FROM;
    this.jwtAccessSecret = env.JWT_ACCESS_SECRET;
    this.otpHmacSecret = env.OTP_HMAC_SECRET;
    this.googleClientId = env.GOOGLE_CLIENT_ID;
    this.googleClientSecret = env.GOOGLE_CLIENT_SECRET;
    this.googleRedirectUri = env.GOOGLE_REDIRECT_URI;
    this.accessTokenTtlMinutes = env.ACCESS_TOKEN_TTL_MINUTES;
    this.refreshTokenTtlDays = env.REFRESH_TOKEN_TTL_DAYS;
    this.bcryptCost = env.BCRYPT_COST;
    this.cartTtlDays = env.CART_TTL_DAYS;
    this.shippingFeeCents = env.SHIPPING_FEE_CENTS;
    this.freeShippingThresholdCents = env.FREE_SHIPPING_THRESHOLD_CENTS;
    this.stripeSecretKey = env.STRIPE_SECRET_KEY;
    this.stripeWebhookSecret = env.STRIPE_WEBHOOK_SECRET;
    this.checkoutReservationMinutes = env.CHECKOUT_RESERVATION_MINUTES;
    this.cloudinaryCloudName = env.CLOUDINARY_CLOUD_NAME;
    this.cloudinaryApiKey = env.CLOUDINARY_API_KEY;
    this.cloudinaryApiSecret = env.CLOUDINARY_API_SECRET;
  }
}
