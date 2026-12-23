// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import {
  deliver,
  type HttpReply,
  type HttpRequest,
  isWebClient,
  readCookie,
  requesterOf,
  setCookie,
} from './http.js';
import { LINK_MINUTES, MagicLinkService, type VerifyInput } from './magic-link.js';
import { MagicLinkRequestDto, MagicLinkSentDto, MagicLinkVerifyDto } from './magic-link.dto.js';
import { SessionDto } from './session.dto.js';
import { REFRESH_DAYS } from './sessions.js';

export const NONCE_COOKIE = '__Host-dawwen_nonce';

@ApiTags('auth')
@Controller('auth/magic-link')
export class MagicLinkController {
  constructor(@Inject(MagicLinkService) private readonly links: MagicLinkService) {}

  @Post()
  @HttpCode(202)
  @ApiOperation({
    operationId: 'requestMagicLink',
    summary: 'Email a sign-in link and code',
    description:
      'The answer is the same whether or not the email has an account; an unknown one gets no mail unless the sign-up mode lets it in. Limits: 5 an hour per email, 20 an hour per address.',
  })
  @ZodResponse({ status: 202, type: MagicLinkSentDto })
  async request(
    @Body() { email, invite, locale }: MagicLinkRequestDto,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) reply: HttpReply,
  ) {
    const { nonce } = await this.links.request(email, requesterOf(request), { invite, locale });
    if (!isWebClient(request)) return { nonce };
    setCookie(reply, NONCE_COOKIE, nonce, LINK_MINUTES * 60);
    return {};
  }

  @Post('verify')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'verifyMagicLink',
    summary: 'Sign in with the link (after a tap) or with the code',
    description:
      'Nothing happens on GET: only this POST uses up the link, so a mail scanner cannot. A code needs the nonce of its request; 5 wrong codes use up the row, and 20 failures in 24 hours lock code entry for 24 hours. Every refusal is 401 E_UNAUTHENTICATED.',
  })
  @ZodResponse({ status: 200, type: SessionDto })
  async verify(
    @Body() body: MagicLinkVerifyDto,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) reply: HttpReply,
  ) {
    const web = isWebClient(request);
    const nonce = body.nonce ?? (web ? readCookie(request, NONCE_COOKIE) : undefined);
    const { token, email, code, tenant_id: tenantId, device } = body;
    const common = { nonce, tenantId, device };
    // The schema ensures either the token or both email and code.
    const input: VerifyInput = token
      ? { ...common, token }
      : { ...common, email: email ?? '', code: code ?? '' };
    const tokens = await this.links.verify(input, requesterOf(request));
    return deliver(reply, tokens, web, REFRESH_DAYS * 86_400);
  }
}
