// SPDX-License-Identifier: AGPL-3.0-only
import { type DeviceSession, setDeviceLocale } from '@dawwen/core';
import { type Database, runCommand } from '@dawwen/db';
import { Body, Controller, HttpCode, Inject, Patch, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CLOCK } from '../auth/auth.options.js';
import { CurrentDevice, SessionGuard } from '../auth/session.guard.js';
import { DATABASE } from '../database/database.module.js';
import { DeviceChangeDto } from './devices.dto.js';

/** Makes the ids of the history rows. */
export const NEW_ID = Symbol('NewId');

@ApiTags('devices')
@Controller('devices')
export class DevicesController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: () => Date,
    @Inject(NEW_ID) private readonly newId: () => string,
  ) {}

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
