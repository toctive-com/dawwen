// SPDX-License-Identifier: AGPL-3.0-only
import type { JobQueue } from '@dawwen/db';
import {
  type DynamicModule,
  Global,
  Inject,
  Injectable,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';

/** Sends jobs inside the transaction of a command, such as `capture.process` of a typed capture (§3.5). */
export const JOBS = Symbol('Jobs');

/** A job queue that the app owns: the pg-boss of `createJobSender()`, stopped with the app. */
export type AppJobs = JobQueue & { stop: () => Promise<void> };

/** Gives every feature module the job queue of the app, and stops it with the app. */
@Global()
@Module({})
export class JobsModule {
  static forRoot(jobs: AppJobs): DynamicModule {
    return {
      module: JobsModule,
      providers: [{ provide: JOBS, useValue: jobs }, JobsLifecycle],
      exports: [JOBS],
    };
  }
}

@Injectable()
class JobsLifecycle implements OnApplicationShutdown {
  constructor(@Inject(JOBS) private readonly jobs: AppJobs) {}

  onApplicationShutdown(): Promise<void> {
    return this.jobs.stop();
  }
}
