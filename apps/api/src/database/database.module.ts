// SPDX-License-Identifier: AGPL-3.0-only
import type { Database } from '@dawwen/db';
import {
  type DynamicModule,
  Global,
  Inject,
  Injectable,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';

/** The pool of `dawwen_app` (02-architecture §9.2). Sign-in has its own, `AUTH_DATABASE`. */
export const DATABASE = Symbol('Database');

/** Gives every feature module the database of the app, and closes its pool with the app. */
@Global()
@Module({})
export class DatabaseModule {
  static forRoot(database: Database): DynamicModule {
    return {
      module: DatabaseModule,
      providers: [{ provide: DATABASE, useValue: database }, DatabaseLifecycle],
      exports: [DATABASE],
    };
  }
}

@Injectable()
class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  onApplicationShutdown(): Promise<void> {
    return this.db.close();
  }
}
