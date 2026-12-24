// SPDX-License-Identifier: AGPL-3.0-only
import { getRandomValues } from 'node:crypto';
import { createIdGenerator } from '@dawwen/core';
import { Module } from '@nestjs/common';
import { DevicesController, NEW_ID } from './devices.controller.js';

/** What the server keeps about a signed-in device. The session and the database come from global modules. */
@Module({
  controllers: [DevicesController],
  providers: [
    {
      provide: NEW_ID,
      useFactory: () =>
        createIdGenerator({
          now: Date.now,
          randomBytes: (length) => getRandomValues(new Uint8Array(length)),
        }),
    },
  ],
})
export class DevicesModule {}
