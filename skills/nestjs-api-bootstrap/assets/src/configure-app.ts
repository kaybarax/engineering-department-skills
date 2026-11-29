import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import helmet from 'helmet';
import { ErrorFilter } from './common/error.filter.js';
import { requestId } from './common/request-id.js';
import type { Env } from './config/env.js';

/** Shared by main.ts and the tests, so tests run the real pipeline. */
export async function configureApp(app: NestExpressApplication, env: Env): Promise<void> {
  app.use(requestId);
  app.use(helmet());
  app.useBodyParser('json', { limit: '1mb' });
  app.enableCors({ origin: env.CORS_ALLOWED_ORIGINS, credentials: true });
  app.useGlobalFilters(new ErrorFilter());
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, errorHttpStatusCode: 422 }),
  );
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready', 'metrics'] });
  app.enableShutdownHooks();
  if (env.OPENAPI_ENABLED) {
    const document = new DocumentBuilder().setTitle('API').setVersion('1').addBearerAuth().build();
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, document));
  }
  await app.init();
  // Nest answers 404 only under the global prefix; this covers every other path with the same shape.
  app.use((req: Request, res: Response) => {
    const requestId = req.header('x-request-id');
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found', requestId } });
  });
}
