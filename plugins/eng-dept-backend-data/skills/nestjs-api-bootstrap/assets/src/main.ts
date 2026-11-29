import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module.js';
import { ENV, type Env } from './config/env.js';
import { configureApp } from './configure-app.js';

// bodyParser is off here because configureApp installs it with a size limit.
const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
const env = app.get<Env>(ENV);
await configureApp(app, env);
await app.listen(env.PORT, env.HOST);
