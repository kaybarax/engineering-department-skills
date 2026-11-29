import { Controller, Get } from '@nestjs/common';

import { toMe, type Me } from './auth-contract.js';
import { CurrentPrincipal } from './auth.guard.js';
import type { Principal } from './token-verifier.js';

@Controller('me')
export class MeController {
  @Get()
  me(@CurrentPrincipal() principal: Principal): Me {
    return toMe(principal);
  }
}
