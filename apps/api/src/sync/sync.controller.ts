// SPDX-License-Identifier: AGPL-3.0-only
import type { DeviceSession, UploadResponse } from '@dawwen/core';
import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CurrentDevice, SessionGuard } from '../auth/session.guard.js';
import { ClientBuildGuard } from '../client-build/client-build.guard.js';
import { UploadRequestDto, UploadResponseDto } from './sync.dto.js';
import { UPLOADER, type Uploader } from './uploader.js';

@ApiTags('sync')
@Controller('sync')
export class SyncController {
  constructor(@Inject(UPLOADER) private readonly uploader: Uploader) {}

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
