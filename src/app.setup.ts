import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { createValidationPipe } from './common/pipes/validation.factory';

/** Shared by main.ts and the E2E tests so both run the same wiring. */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService);

  // Without this, behind a load balancer every client has the proxy's IP (throttle keys, security_event.ip).
  app.set('trust proxy', parseTrustProxy(config.getOrThrow<string>('TRUST_PROXY')));
  app.setGlobalPrefix('api/v1');
  app.useBodyParser('json', { limit: '1mb' });
  app.use(
    helmet({
      // Swagger UI needs inline styles and data: images; scripts stay same-origin only.
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          upgradeInsecureRequests: null, // the local API is served over http
        },
      },
    }),
  );
  app.enableCors({
    origin: config
      .getOrThrow<string>('CORS_ORIGINS')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  });

  app.useGlobalPipes(createValidationPipe());
  // The exception filter is registered as APP_FILTER in AppModule (it needs SecurityEventService).

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('BoldFi Receivables API')
      .setDescription('Digital Receivables Management Module (prototype)')
      .setVersion('0.1.0')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('docs', app, document); // served at /docs (not under the api/v1 prefix)
}

function parseTrustProxy(value: string): boolean | number | string {
  if (value === 'false') return false;
  if (value === 'true') return true;
  return /^\d+$/.test(value) ? Number(value) : value;
}
