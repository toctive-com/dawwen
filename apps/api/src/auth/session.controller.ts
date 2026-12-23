// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { WEB_ORIGIN } from './auth.options.js';
import {
  deliver,
  type HttpReply,
  type HttpRequest,
  REFRESH_COOKIE,
  refreshTokenOf,
  requesterOf,
  setCookie,
} from './http.js';
import type { TokenClaims } from './keys.js';
import { RefreshDto, SessionDto, WhoAmIDto } from './session.dto.js';
import { Auth, SessionGuard } from './session.guard.js';
import { REFRESH_DAYS, SessionService } from './sessions.js';

const REFRESH_SECONDS = REFRESH_DAYS * 86_400;

@ApiTags('auth')
@Controller('auth')
export class SessionController {
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(WEB_ORIGIN) private readonly webOrigin: string,
  ) {}

  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'refreshSession',
    summary: 'New tokens for a refresh token, which is used up',
    description:
      'A token used twice outside the 30-second grace ends every session of its device: 401 E_SESSION_REVOKED with wipe=false.',
  })
  @ZodResponse({ status: 200, type: SessionDto })
  async refresh(
    @Body() body: RefreshDto,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) reply: HttpReply,
  ) {
    const { token, cookie } = refreshTokenOf(request, body.refresh_token, this.webOrigin);
    const tokens = await this.sessions.refresh(token, requesterOf(request));
    return deliver(reply, tokens, cookie, REFRESH_SECONDS);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ operationId: 'logout', summary: 'End the sessions of this device' })
  async logout(
    @Body() body: RefreshDto,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) reply: HttpReply,
  ): Promise<void> {
    const { token, cookie } = refreshTokenOf(request, body.refresh_token, this.webOrigin);
    await this.sessions.logout(token, requesterOf(request));
    if (cookie) setCookie(reply, REFRESH_COOKIE, '', 0);
  }

  @Get('session')
  @UseGuards(SessionGuard)
  @ApiOperation({ operationId: 'getSession', summary: 'Who this access token belongs to' })
  @ZodResponse({ status: 200, type: WhoAmIDto })
  whoAmI(@Auth() { sub, tenant_id, device_id }: TokenClaims) {
    return { user_id: sub, tenant_id, device_id };
  }
}
