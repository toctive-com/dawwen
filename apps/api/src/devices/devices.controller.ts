// SPDX-License-Identifier: AGPL-3.0-only
import { type DeviceSession, setDeviceLocale } from '@dawwen/core';
import { type Database, runCommand } from '@dawwen/db';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CLOCK } from '../auth/auth.options.js';
import { type HttpRequest, requesterOf } from '../auth/http.js';
import type { TokenClaims } from '../auth/keys.js';
import { Auth, CurrentDevice, SessionGuard } from '../auth/session.guard.js';
import { type DeviceView, SessionService } from '../auth/sessions.js';
import { DATABASE } from '../database/database.module.js';
import { DeviceChangeDto, DeviceListDto } from './devices.dto.js';

/** Makes the ids of the history rows. */
export const NEW_ID = Symbol('NewId');

@ApiTags('devices')
@Controller('devices')
export class DevicesController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: () => Date,
    @Inject(NEW_ID) private readonly newId: () => string,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Get()
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'listDevices',
    summary: "The user's signed-in devices and capture credentials (F0.4 devices screen)",
    description: 'Most recently seen first. `is_current` marks the device that asks.',
  })
  @ZodResponse({ status: 200, type: DeviceListDto })
  async list(@Auth() claims: TokenClaims) {
    return { devices: (await this.sessions.devices(claims)).map(viewOf) };
  }

  @Delete(':id')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'revokeDevice',
    summary: 'Revoke a device: it is signed out and deletes its local data',
    description:
      'Ends its sessions, disables it and its push. Its next request answers 401 E_SESSION_REVOKED with wipe=true, and ' +
      '`/v1/sync/token` refuses it. The device that asks signs out instead: 400 E_INVALID_REQUEST with fields ["id"]. ' +
      'Not this user’s: 404 E_NOT_FOUND. A second revoke changes nothing.',
  })
  async revoke(
    @Auth() claims: TokenClaims,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: HttpRequest,
  ): Promise<void> {
    await this.sessions.revokeByOwner(claims, id, requesterOf(request));
  }

  @Patch('current')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'updateCurrentDevice',
    summary: 'Change what the server keeps about the signed-in device',
    description:
      'The language that the server uses for what it sends to this device. The app also writes `user_settings.locale`, ' +
      'which the other devices follow.',
  })
  async update(
    @CurrentDevice() { tenantId, userId, deviceId }: DeviceSession,
    @Body() { locale }: DeviceChangeDto,
  ): Promise<void> {
    await this.db.withTenant({ tenantId, userId }, (tx) =>
      runCommand(
        tx,
        setDeviceLocale,
        { device_id: deviceId, locale },
        {
          session: { tenantId, userId },
          origin: { source: 'ui', actor: { kind: 'user', user_id: userId, device_id: deviceId } },
          now: this.clock(),
          newId: this.newId,
        },
      ),
    );
  }
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

function viewOf({ last_seen_at, created_at, restricted_until, ...device }: DeviceView) {
  return {
    ...device,
    last_seen_at: iso(last_seen_at),
    created_at: created_at.toISOString(),
    restricted_until: iso(restricted_until),
  };
}
