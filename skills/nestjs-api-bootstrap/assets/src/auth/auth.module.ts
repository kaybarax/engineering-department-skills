import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { ENV, type Env } from '../config/env.js';
import { AuthGuard, TOKEN_VERIFIER } from './auth.guard.js';
import { MeController } from './me.controller.js';
import { createTokenVerifier } from './token-verifier.js';

@Module({
  controllers: [MeController],
  providers: [
    {
      provide: TOKEN_VERIFIER,
      inject: [ENV],
      useFactory: (env: Env) => createTokenVerifier({ issuer: env.AUTH_ISSUER, audience: env.AUTH_AUDIENCE, jwksUrl: env.AUTH_JWKS_URL }),
    },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AuthModule {}
