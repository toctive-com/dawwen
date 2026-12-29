// SPDX-License-Identifier: AGPL-3.0-only
import type { DeviceSession } from '@dawwen/core';
import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CurrentDevice, SessionGuard } from '../auth/session.guard.js';
import { SearchQueryDto, SearchResultDto } from './search.dto.js';
import { SearchService } from './search.service.js';

/** Keyword search (F3.5 Behavior 3, 02-architecture §4.1). Offline, the apps search their `local_search` table instead. */
@ApiTags('search')
@Controller('search')
@UseGuards(SessionGuard)
export class SearchController {
  constructor(@Inject(SearchService) private readonly service: SearchService) {}

  @Get()
  @ApiOperation({
    operationId: 'search',
    summary: 'Find items by keywords, in Arabic, English or Franco',
    description:
      'Every word is found by its folded form, its stem or its sound key (SPIKE-08), so spelling, other forms and ' +
      'Franco find the same items. First the items with all words, then those whose title has all words nearly, ' +
      'then those with any word, until `limit`. The later stages stop at a time limit: then `complete` is false. ' +
      'Deleted items are left out; nothing of another tenant is ever found.',
  })
  @ZodResponse({ status: 200, type: SearchResultDto })
  search(@CurrentDevice() session: DeviceSession, @Query() query: SearchQueryDto) {
    return this.service.search(session, query);
  }
}
