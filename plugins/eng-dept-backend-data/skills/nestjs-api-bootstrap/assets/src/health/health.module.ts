import { Module } from '@nestjs/common';

import { HealthController, READINESS_CHECKS, type Check } from './health.controller.js';

@Module({
  controllers: [HealthController],
  providers: [
    // Inject clients and add one entry per required dependency, for example:
    // { provide: READINESS_CHECKS, inject: [Database], useFactory: (db: Database) => ({ db: () => db.ping() }) }
    { provide: READINESS_CHECKS, useValue: {} satisfies Record<string, Check> },
  ],
})
export class HealthModule {}
