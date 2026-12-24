// SPDX-License-Identifier: AGPL-3.0-only
import type { DeviceSession, UploadResponse } from '@dawwen/core';
import { Body, Controller, Get, Header, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CLOCK, TOKEN_KEYS } from '../auth/auth.options.js';
import { TOKEN_SECONDS, type TokenClaims, type TokenKeys } from '../auth/keys.js';
import { AllowProbe } from '../auth/probe.guard.js';
import { Auth, CurrentDevice, SessionGuard } from '../auth/session.guard.js';
import { ClientBuildGuard } from '../client-build/client-build.guard.js';
import { SyncTokenDto, UploadRequestDto, UploadResponseDto } from './sync.dto.js';
import { UPLOADER, type Uploader } from './uploader.js';

@ApiTags('sync')
@Controller('sync')
export class SyncController {
  constructor(
    @Inject(UPLOADER) private readonly uploader: Uploader,
    @Inject(TOKEN_KEYS) private readonly keys: TokenKeys,
    @Inject(CLOCK) private readonly clock: () => Date,
  ) {}

  @Get('token')
  // The CI smoke test and the rollback drill fetch it with the probe credential (06-quality §2.7.1).
  @AllowProbe()
  // Like the upload: a device whose session ended, or an app that is too old, gets no stream.
  @UseGuards(SessionGuard, ClientBuildGuard)
  @Header('cache-control', 'no-store')
  @ApiHeader({
    name: 'X-Dawwen-Build',
    required: true,
    description: 'The build that asks, such as `ios-42`',
  })
  @ApiOperation({
    operationId: 'getSyncToken',
    summary: 'A token for the PowerSync stream (02-architecture §3.3, §4.2)',
    description:
      'Valid 10 minutes, only for PowerSync (`aud=powersync`): every API route refuses it. Ask again before it expires.',
  })
  @ZodResponse({ status: 200, type: SyncTokenDto })
  async token(@Auth() { sub, tenant_id, device_id }: TokenClaims): Promise<SyncTokenDto> {
    const now = this.clock();
    // Only the three claims: a probe's `scope` or anything else of the session never reaches PowerSync.
    const token = await this.keys.sign('powersync', { sub, tenant_id, device_id }, now);
    const expires = Math.floor(now.getTime() / 1000) + TOKEN_SECONDS;
    return { token, expires_at: new Date(expires * 1000).toISOString() };
  }

  @Post('upload')
  @HttpCode(200)
  // The session first: who is not signed in learns nothing about builds.
  @UseGuards(SessionGuard, ClientBuildGuard)
  @ApiHeader({
    name: 'X-Dawwen-Build',
    required: true,
    description: 'The build that sends, such as `ios-42`',
  })
  @ApiOperation({
    operationId: 'uploadCommands',
    summary: 'Run the commands that a device made offline (02-architecture §3.4)',
    description:
      'One outcome per command, in order. A refused command is an outcome, not an error. Sending the same batch again is safe.',
  })
  @ZodResponse({ status: 200, type: UploadResponseDto })
  async upload(
    @CurrentDevice() session: DeviceSession,
    @Body() body: UploadRequestDto,
  ): Promise<UploadResponse> {
    return { outcomes: await this.uploader.upload(session, body) };
  }
}
