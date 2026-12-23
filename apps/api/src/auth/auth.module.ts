// SPDX-License-Identifier: AGPL-3.0-only
import type { AuthDatabase } from '@dawwen/db';
import {
  type DynamicModule,
  Inject,
  Injectable,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { OwnerAlerts } from './alerts.js';
import {
  AUTH_DATABASE,
  type AuthOptions,
  CLOCK,
  MAILER,
  TOKEN_KEYS,
  WEB_ORIGIN,
} from './auth.options.js';
import { JwksController } from './jwks.controller.js';
import { MagicLinkController } from './magic-link.controller.js';
import { MagicLinkService } from './magic-link.js';
import { ProbeCredentials } from './probe.js';
import { ProbeGate } from './probe.guard.js';
import { createHasher } from './secrets.js';
import { SessionController } from './session.controller.js';
import { SessionGuard } from './session.guard.js';
import { SessionService } from './sessions.js';

/** Sign-in, sessions and tokens (02-architecture §4.2). Our own module: SPIKE-03 rejected Better Auth. */
@Module({})
export class AuthModule {
  static forRoot({
    keys,
    mailer,
    clock,
    db,
    webOrigin,
    hashKey,
    signupMode,
    log,
  }: AuthOptions): DynamicModule {
    const hasher = createHasher(hashKey);
    const alerts = new OwnerAlerts(mailer, log);
    const sessions = new SessionService(db, keys, clock, hasher, alerts);
    const links = new MagicLinkService(db, sessions, alerts, hasher, clock, webOrigin, signupMode);
    return {
      module: AuthModule,
      controllers: [JwksController, SessionController, MagicLinkController],
      providers: [
        { provide: TOKEN_KEYS, useValue: keys },
        { provide: MAILER, useValue: mailer },
        { provide: CLOCK, useValue: clock },
        { provide: WEB_ORIGIN, useValue: webOrigin },
        { provide: AUTH_DATABASE, useValue: db },
        AuthDatabaseLifecycle,
        { provide: SessionService, useValue: sessions },
        { provide: MagicLinkService, useValue: links },
        { provide: ProbeCredentials, useValue: new ProbeCredentials(db, clock) },
        // Every route, so that a probe credential is refused wherever it is not allowed.
        { provide: APP_GUARD, useClass: ProbeGate },
        SessionGuard,
      ],
      exports: [TOKEN_KEYS, MAILER, CLOCK, AUTH_DATABASE, SessionService, SessionGuard],
    };
  }
}

/** Closes the pool of `dawwen_auth` with the app. */
@Injectable()
class AuthDatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(AUTH_DATABASE) private readonly db: AuthDatabase) {}

  onApplicationShutdown(): Promise<void> {
    return this.db.close();
  }
}
