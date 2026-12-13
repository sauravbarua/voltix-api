import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MailModule } from '../../infrastructure/mail/mail.module';
import { UsersModule } from '../users/users.module';
import { CartModule } from '../cart/cart.module';
import { AccountService } from './account.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './google/google-auth.service';
import { OAuth2GoogleIdentity } from './google/google-identity.client';
import { GoogleIdentity } from './google/google-identity';
import { GoogleController } from './google/google.controller';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { RefreshTokenService } from './refresh-token.service';
import { TokenService } from './token.service';

@Module({
  // The secret and options are passed on every sign and verify call by TokenService.
  imports: [UsersModule, MailModule, CartModule, JwtModule.register({})],
  controllers: [AuthController, GoogleController],
  providers: [
    AuthService,
    AccountService,
    GoogleAuthService,
    { provide: GoogleIdentity, useClass: OAuth2GoogleIdentity },
    OtpService,
    PasswordService,
    TokenService,
    RefreshTokenService,
  ],
  exports: [TokenService],
})
export class AuthModule {}
