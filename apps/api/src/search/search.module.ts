// SPDX-License-Identifier: AGPL-3.0-only
import type { Database } from '@dawwen/db';
import { type DynamicModule, Module } from '@nestjs/common';
import { DATABASE } from '../database/database.module.js';
import { SearchController } from './search.controller.js';
import { type SearchOptions, SearchService } from './search.service.js';

/** `GET /v1/search` (02-architecture §4.1, T3.5-01). */
@Module({})
export class SearchModule {
  static forRoot(options: SearchOptions = {}): DynamicModule {
    return {
      module: SearchModule,
      controllers: [SearchController],
      providers: [
        {
          provide: SearchService,
          inject: [DATABASE],
          useFactory: (db: Database) => new SearchService(db, options),
        },
      ],
    };
  }
}
