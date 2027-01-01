// SPDX-License-Identifier: AGPL-3.0-only
import { CAPABILITIES, type Capability } from '@dawwen/ai';
import type { DeviceSession } from '@dawwen/core';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CurrentDevice, SessionGuard } from '../auth/session.guard.js';
import { ApiError } from '../problem/api-error.js';
import {
  AiConfigDto,
  AiModelListDto,
  AiModelsQueryDto,
  AiSampleListDto,
  AiSamplesQueryDto,
  AiTaskConfigChangeDto,
  AiTaskConfigDto,
  AiTryRequestDto,
  AiTryResultDto,
} from './ai-config.dto.js';
import { AiConfigService } from './ai-config.service.js';
import { AiTryService } from './ai-try.service.js';

const isCapability = (value: string): value is Capability =>
  CAPABILITIES.some((capability) => capability === value);

/**
 * The AI models of the tenant (F0.9, 03-ai §1.7). Owner only; never an agent tool (03-ai §7.1 tier T4). Online only: the
 * configuration is server-side and not synced.
 */
@ApiTags('ai')
@Controller('ai')
@UseGuards(SessionGuard)
export class AiConfigController {
  constructor(
    @Inject(AiConfigService) private readonly service: AiConfigService,
    @Inject(AiTryService) private readonly trying: AiTryService,
  ) {}

  @Get('models')
  @ApiOperation({
    operationId: 'listAiModels',
    summary: 'The model catalog, filtered by capability, for the model picker',
    description:
      'Models that have ended or are missing from OpenRouter are left out. With `task`, only models the task can use, ' +
      'each with its last eval score for the task. 403 E_FORBIDDEN for a member.',
  })
  @ZodResponse({ status: 200, type: AiModelListDto })
  models(@CurrentDevice() session: DeviceSession, @Query() { task, requires }: AiModelsQueryDto) {
    const wanted = requires?.split(',') ?? [];
    if (!wanted.every(isCapability))
      throw new ApiError('E_INVALID_REQUEST', { fields: ['requires'] });
    return this.service.models(session, { task, requires: wanted });
  }

  @Get('config')
  @ApiOperation({
    operationId: 'getAiConfig',
    summary: 'Every task with its chain, the layer of each part, model problems and eval scores',
  })
  @ZodResponse({ status: 200, type: AiConfigDto })
  config(@CurrentDevice() session: DeviceSession) {
    return this.service.config(session);
  }

  @Put('config')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'putAiConfig',
    summary: "Replace the tenant's models for one task, or reset it to the default",
    description:
      'Every model must be in the catalog, not ended, and able to do the task: else 422 E_MODEL_UNAVAILABLE or ' +
      'E_MODEL_CAPABILITY with the fields. A model without an eval result for the task needs `confirm_unevaluated`: ' +
      'else 409 E_MODEL_UNEVALUATED. The change is written to the history with source `ui`.',
  })
  @ZodResponse({ status: 200, type: AiTaskConfigDto })
  change(@CurrentDevice() session: DeviceSession, @Body() change: AiTaskConfigChangeDto) {
    return this.service.change(session, change);
  }

  @Get('samples')
  @ApiOperation({
    operationId: 'listAiSamples',
    summary: 'The stored synthetic samples that "Try this model" runs a task on',
    description:
      'Made-up notes, never data of the tenant. Empty for a task that cannot be tried yet.',
  })
  @ZodResponse({ status: 200, type: AiSampleListDto })
  samples(@CurrentDevice() session: DeviceSession, @Query() { task }: AiSamplesQueryDto) {
    return this.trying.samples(session, task);
  }

  @Post('try')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'tryAiModel',
    summary:
      'Run a task on a stored sample with the current main model and with another, side by side',
    description:
      "Each run pins one model by a per-request override (`override_source='settings_try'`) and keeps the tenant's " +
      'parameters; the answers come with cost and latency, and a model that fails is a run with `error_code`. The ' +
      'model must be in the catalog and able to do the task (422 E_MODEL_UNAVAILABLE, E_MODEL_CAPABILITY); it need ' +
      "not be evaluated. 409 E_BUDGET_CAPPED once the month's AI cap is reached; 503 E_UNAVAILABLE while the " +
      'server has no AI key.',
  })
  @ZodResponse({ status: 200, type: AiTryResultDto })
  try(@CurrentDevice() session: DeviceSession, @Body() request: AiTryRequestDto) {
    return this.trying.run(session, request);
  }
}
