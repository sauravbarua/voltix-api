import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '../../common/auth/auth-user';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app.config';

export const JWT_ISSUER = 'voltix-api';
export const JWT_AUDIENCE = 'voltix-web';
const JWT_ALGORITHM = 'HS256';

export interface AccessClaims {
  sub: string;
  role: Role;
}

function isAccessClaims(value: object): value is AccessClaims {
  const { sub, role } = value as Partial<Record<keyof AccessClaims, unknown>>;
  return typeof sub === 'string' && (role === 'CUSTOMER' || role === 'ADMIN');
}

/** Signs and checks the short-lived access JWT. The algorithm is pinned on both sides. */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  signAccess(user: { id: string; role: Role }): Promise<string> {
    return this.jwt.signAsync(
      { role: user.role },
      {
        secret: this.config.jwtAccessSecret,
        algorithm: JWT_ALGORITHM,
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        subject: user.id,
        expiresIn: this.config.accessTokenTtlMinutes * 60,
      },
    );
  }

  async verifyAccess(token: string): Promise<AccessClaims> {
    let payload: object;
    try {
      payload = await this.jwt.verifyAsync<object>(token, {
        secret: this.config.jwtAccessSecret,
        algorithms: [JWT_ALGORITHM],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw new AppError('TOKEN_EXPIRED', 401, 'Access token expired');
      }
      throw new AppError('UNAUTHORIZED', 401, 'Invalid access token');
    }
    if (!isAccessClaims(payload)) throw new AppError('UNAUTHORIZED', 401, 'Invalid access token');
    return { sub: payload.sub, role: payload.role };
  }
}
