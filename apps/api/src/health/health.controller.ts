// SPDX-License-Identifier: AGPL-3.0-only
import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AllowProbe } from '../auth/probe.guard.js';
import { HealthDto } from './health.dto.js';

@ApiTags('health')
@Controller('healthz')
export class HealthController {
  @Get()
  @AllowProbe()
  @ApiOperation({ operationId: 'getHealth', summary: 'Liveness probe' })
  @ZodResponse({ status: 200, type: HealthDto })
  check() {
    return { status: 'ok' as const };
  }
}
