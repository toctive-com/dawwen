// SPDX-License-Identifier: AGPL-3.0-only
import type { DeviceSession } from '@dawwen/core';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CurrentDevice, SessionGuard } from '../auth/session.guard.js';
import {
  SpeechKeyDto,
  SpeechProviderChangeDto,
  SpeechProviderDto,
  SpeechProviderListDto,
  SpeechProviderParamsDto,
  SpeechTestDto,
} from './speech.dto.js';
import { SpeechService } from './speech.service.js';

/**
 * The direct speech providers of the tenant (F0.9 "Speech providers", 03-ai §1.7). Owner only (403 E_FORBIDDEN for a
 * member); never an agent tool (03-ai §7.1 tier T4). Online only. Keys are write-only: no route returns one.
 */
@ApiTags('ai')
@Controller('ai/speech-providers')
@UseGuards(SessionGuard)
export class SpeechController {
  constructor(@Inject(SpeechService) private readonly service: SpeechService) {}

  @Get()
  @ApiOperation({
    operationId: 'listSpeechProviders',
    summary: 'Every direct speech provider: on or off, its region, and whether a key is stored',
  })
  @ZodResponse({ status: 200, type: SpeechProviderListDto })
  list(@CurrentDevice() session: DeviceSession) {
    return this.service.list(session);
  }

  @Put(':provider')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'putSpeechProvider',
    summary: 'Turn a provider on or off, and set the region of Azure',
    description:
      'A region for another provider is 422 E_INVALID_REQUEST. Written to the history and the security trail.',
  })
  @ZodResponse({ status: 200, type: SpeechProviderDto })
  change(
    @CurrentDevice() session: DeviceSession,
    @Param() { provider }: SpeechProviderParamsDto,
    @Body() change: SpeechProviderChangeDto,
  ) {
    return this.service.change(session, provider, change);
  }

  @Put(':provider/key')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'putSpeechProviderKey',
    summary: 'Store or replace the key of a provider (write-only)',
    description:
      'Stored encrypted in `tenant_secrets` and never returned: the answer says only that a key is set, and when. ' +
      '503 E_UNAVAILABLE while the server has no master key.',
  })
  @ZodResponse({ status: 200, type: SpeechProviderDto })
  setKey(
    @CurrentDevice() session: DeviceSession,
    @Param() { provider }: SpeechProviderParamsDto,
    @Body() { key }: SpeechKeyDto,
  ) {
    return this.service.setKey(session, provider, key);
  }

  @Delete(':provider/key')
  @ApiOperation({ operationId: 'deleteSpeechProviderKey', summary: 'Delete the key of a provider' })
  @ZodResponse({ status: 200, type: SpeechProviderDto })
  removeKey(
    @CurrentDevice() session: DeviceSession,
    @Param() { provider }: SpeechProviderParamsDto,
  ) {
    return this.service.removeKey(session, provider);
  }

  @Post(':provider/test')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'testSpeechProvider',
    summary:
      'Test the connection: the provider reads a 3-second Arabic sentence aloud and transcribes it back',
    description:
      'A refusal of the provider is an answer with `ok: false` and a reason, not an error. Without a key (or the ' +
      'region of Azure): 422 E_INVALID_REQUEST. 503 E_UNAVAILABLE while the server has no master key.',
  })
  @ZodResponse({ status: 200, type: SpeechTestDto })
  test(@CurrentDevice() session: DeviceSession, @Param() { provider }: SpeechProviderParamsDto) {
    return this.service.test(session, provider);
  }
}
