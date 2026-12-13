import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app.config';
import type { Database } from '../../database/database.type';
import { refreshTokens } from '../../database/schema';

/** A token presented again within this time of its rotation is a late duplicate, not a theft. */
export const ROTATION_GRACE_SECONDS = 10;

export interface IssuedRefreshToken {
  /** The opaque value for the cookie. Only its hash is stored. */
  token: string;
  userId: string;
  familyId: string;
  expiresAt: Date;
}

type Inserter = Pick<Database, 'insert'>;
type Updater = Pick<Database, 'update'>;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class RefreshTokenService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly config: AppConfig,
  ) {}

  /** A login: starts a new family of tokens. */
  issue(userId: string): Promise<IssuedRefreshToken> {
    return this.insert(this.db, userId, randomUUID());
  }

  /**
   * Swaps a token for the next one of its family. The conditional UPDATE is the guard: when
   * the same token arrives twice at once, only one caller revokes it and gets a new token.
   */
  async rotate(presented: string): Promise<IssuedRefreshToken> {
    const tokenHash = hashRefreshToken(presented);
    const next = await this.db.transaction(async (tx) => {
      const [current] = await tx
        .update(refreshTokens)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(refreshTokens.tokenHash, tokenHash),
            isNull(refreshTokens.revokedAt),
            gt(refreshTokens.expiresAt, sql`now()`),
          ),
        )
        .returning({ userId: refreshTokens.userId, familyId: refreshTokens.familyId });
      return current ? this.insert(tx, current.userId, current.familyId) : null;
    });
    if (next) return next;
    throw await this.rejection(tokenHash);
  }

  /** Logout: revokes every token of the presented token's family. An unknown token is ignored. */
  async revokeFamilyOf(presented: string): Promise<void> {
    const family = this.db
      .select({ familyId: refreshTokens.familyId })
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hashRefreshToken(presented)));
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: sql`now()` })
      .where(and(inArray(refreshTokens.familyId, family), isNull(refreshTokens.revokedAt)));
  }

  /** Password reset, or a Google account taking over an unverified one: every session ends. */
  async revokeAllOf(userId: string, executor: Updater = this.db): Promise<void> {
    await executor
      .update(refreshTokens)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  }

  private async insert(
    target: Inserter,
    userId: string,
    familyId: string,
  ): Promise<IssuedRefreshToken> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.refreshTokenTtlDays * MS_PER_DAY);
    await target
      .insert(refreshTokens)
      .values({ userId, familyId, tokenHash: hashRefreshToken(token), expiresAt });
    return { token, userId, familyId, expiresAt };
  }

  /** Why a rotation failed. Reuse of an old token revokes the whole family: it may be stolen. */
  private async rejection(tokenHash: string): Promise<AppError> {
    const [row] = await this.db
      .select({
        familyId: refreshTokens.familyId,
        revoked: sql<boolean>`${refreshTokens.revokedAt} is not null`,
        justRevoked: sql<boolean>`coalesce(${refreshTokens.revokedAt} > now() - make_interval(secs => ${ROTATION_GRACE_SECONDS}), false)`,
      })
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash));

    if (!row) return new AppError('UNAUTHORIZED', 401, 'Invalid refresh token');
    // Not revoked, yet the update did not match: it has expired.
    if (!row.revoked) return new AppError('TOKEN_EXPIRED', 401, 'Refresh token expired');
    if (row.justRevoked)
      return new AppError('TOKEN_ROTATED', 401, 'Refresh token was just rotated');

    await this.db
      .update(refreshTokens)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
    return new AppError('UNAUTHORIZED', 401, 'Refresh token reuse detected');
  }
}
