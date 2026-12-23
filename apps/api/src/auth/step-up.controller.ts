// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { type HttpRequest, requesterOf } from './http.js';
import type { TokenClaims } from './keys.js';
import { Auth, SessionGuard } from './session.guard.js';
import { SessionService } from './sessions.js';
import { NewDeviceRevokeDto, StepUpCodeDto, StepUpProofDto } from './step-up.dto.js';
import { StepUpService } from './step-up.js';

@ApiTags('auth')
@Controller('auth')
export class StepUpController {
  constructor(
    @Inject(StepUpService) private readonly stepUp: StepUpService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Post('step-up/email')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'requestStepUpCode',
    summary: 'Email a code that proves Level 1 on this web or desktop device',
    description:
      'Refused (403 E_FORBIDDEN) on iOS and Android, whose proof is the device-bound biometric. A new request ends the previous code.',
  })
  async requestCode(@Auth() claims: TokenClaims): Promise<void> {
    await this.stepUp.requestEmailCode(claims);
  }

  @Post('step-up/email/verify')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'verifyStepUpCode',
    summary: 'Prove Level 1 with the emailed code',
    description:
      'Right: this device may make Level 1 changes for 5 minutes. Wrong: 400 E_INVALID_REQUEST with fields ["code"]; 5 wrong codes use it up. Never enough for Level 2.',
  })
  @ZodResponse({ status: 200, type: StepUpProofDto })
  async verifyCode(
    @Auth() claims: TokenClaims,
    @Body() { code }: StepUpCodeDto,
    @Req() request: HttpRequest,
  ) {
    const { level, expires_at } = await this.stepUp.verifyEmailCode(
      claims,
      code,
      requesterOf(request),
    );
    return { level, expires_at: expires_at.toISOString() };
  }

  @Post('new-device/revoke')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'revokeNewDevice',
    summary: 'The one tap of a new-device alert: sign that device out and disable it',
    description:
      'Needs no session and no step-up: the signed token of the alert is the permission. Invalid or expired: 401 E_UNAUTHENTICATED.',
  })
  async revokeNewDevice(@Body() { token }: NewDeviceRevokeDto, @Req() request: HttpRequest) {
    await this.sessions.revokeByAlert(token, requesterOf(request));
  }
}
