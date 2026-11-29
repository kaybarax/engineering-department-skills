import {
  Inject, Injectable, ServiceUnavailableException, SetMetadata, UnauthorizedException, createParamDecorator,
  type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { InvalidTokenError, VerifierUnavailableError, bearerToken } from './token-verifier.js';
import type { Principal, TokenVerifier } from './token-verifier.js';

/** Injection token: bind a different TokenVerifier here to change provider or to fake it in tests. */
export const TOKEN_VERIFIER = Symbol('TOKEN_VERIFIER');
const PUBLIC = 'auth:public';

/** Opts one route or controller out; everything else needs a token. */
export const Public = () => SetMetadata(PUBLIC, true);

type WithPrincipal = Request & { principal?: Principal };

export const CurrentPrincipal = createParamDecorator((_data: unknown, context: ExecutionContext): Principal => {
  const { principal } = context.switchToHttp().getRequest<WithPrincipal>();
  if (!principal) throw new Error('CurrentPrincipal used on a public route');
  return principal;
});

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(TOKEN_VERIFIER) private readonly verifier: TokenVerifier,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest<WithPrincipal>();
    const token = bearerToken(request.header('authorization'));
    if (!token) throw new UnauthorizedException('Missing access token');
    try {
      request.principal = await this.verifier.verify(token);
      return true;
    } catch (error) {
      if (error instanceof InvalidTokenError) throw new UnauthorizedException('Invalid access token');
      if (error instanceof VerifierUnavailableError) throw new ServiceUnavailableException('Cannot verify tokens now');
      throw error;
    }
  }
}
