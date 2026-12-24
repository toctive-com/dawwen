// SPDX-License-Identifier: AGPL-3.0-only
import type {
  AuthenticationResponseJSON,
  AuthenticatorTransport,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { z } from 'zod';
import { deliver, type HttpReply, type HttpRequest, isWebClient, requesterOf } from './http.js';
import type { TokenClaims } from './keys.js';
import {
  type authenticationResponseSchema,
  PasskeyAssertionDto,
  PasskeyCreationOptionsDto,
  PasskeyDto,
  PasskeyListDto,
  PasskeyRegisterDto,
  PasskeyRequestOptionsDto,
  PasskeySignInDto,
  type registrationResponseSchema,
} from './passkeys.dto.js';
import { PasskeyService, type PasskeyView } from './passkeys.js';
import { SessionDto } from './session.dto.js';
import { Auth, SessionGuard } from './session.guard.js';
import { REFRESH_DAYS } from './sessions.js';
import { StepUpProofDto } from './step-up.dto.js';
import { StepUp } from './step-up.guard.js';

/** The schema has checked the shape; the transports are the library's names for the same values. */
const registration = (credential: z.infer<typeof registrationResponseSchema>) =>
  ({
    ...credential,
    response: {
      ...credential.response,
      transports: credential.response.transports as AuthenticatorTransport[] | undefined,
    },
  }) as RegistrationResponseJSON;
const assertion = (credential: z.infer<typeof authenticationResponseSchema>) =>
  credential as AuthenticationResponseJSON;

const viewOf = ({ id, name, created_at, last_used_at }: PasskeyView) => ({
  id,
  name,
  created_at: created_at.toISOString(),
  last_used_at: last_used_at?.toISOString() ?? null,
});

/** Passkeys (02-architecture §4.1 `/v1/auth/passkey/{register,authenticate}/{options,verify}`, T0.4-05). */
@ApiTags('auth')
@Controller('auth')
export class PasskeyController {
  constructor(@Inject(PasskeyService) private readonly passkeys: PasskeyService) {}

  @Post('passkey/register/options')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'passkeyRegisterOptions',
    summary: 'Start adding a passkey to this account',
    description:
      'Needs the step-up of "adding a passkey" (403 E_STEP_UP_REQUIRED): Level 1 for the first passkey, Level 2 once the account has one. The challenge works once, for 5 minutes, on this device.',
  })
  @ZodResponse({ status: 200, type: PasskeyCreationOptionsDto })
  registerOptions(@Auth() claims: TokenClaims) {
    return this.passkeys.registrationOptions(claims);
  }

  @Post('passkey/register/verify')
  @HttpCode(200)
  @StepUp('until_passkey', 'auth.addPasskey')
  @ApiOperation({
    operationId: 'passkeyRegisterVerify',
    summary: 'Keep the passkey the browser made',
    description:
      'Writes auth.passkey_registered and sends the out-of-band notice of a covered change. A credential that does not answer its challenge: 400 E_INVALID_REQUEST with fields ["credential"].',
  })
  @ZodResponse({ status: 200, type: PasskeyDto })
  async register(
    @Auth() claims: TokenClaims,
    @Body() { credential, name }: PasskeyRegisterDto,
    @Req() request: HttpRequest,
  ) {
    return viewOf(
      await this.passkeys.register(claims, registration(credential), name, requesterOf(request)),
    );
  }

  @Post('passkey/authenticate/options')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'passkeySignInOptions',
    summary: 'A challenge for signing in with a passkey',
    description: 'No email needed: the passkey names its account. 20 a minute per address.',
  })
  @ZodResponse({ status: 200, type: PasskeyRequestOptionsDto })
  signInOptions(@Req() request: HttpRequest) {
    return this.passkeys.signInOptions(requesterOf(request));
  }

  @Post('passkey/authenticate/verify')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'passkeySignIn',
    summary: 'Sign in with a passkey',
    description:
      'Creates a session like the magic link (auth.sign_in with method passkey). Every refusal is 401 E_UNAUTHENTICATED. The web app (X-Dawwen-Client: web) gets the refresh token as the cookie.',
  })
  @ZodResponse({ status: 200, type: SessionDto })
  async signIn(
    @Body() { credential, device }: PasskeySignInDto,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) reply: HttpReply,
  ) {
    const tokens = await this.passkeys.signIn(assertion(credential), device, requesterOf(request));
    return deliver(reply, tokens, isWebClient(request), REFRESH_DAYS * 86_400);
  }

  @Post('step-up/passkey/options')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'passkeyStepUpOptions',
    summary: "A challenge for proving presence with one of the user's passkeys",
    description: '403 E_FORBIDDEN when the account has no passkey.',
  })
  @ZodResponse({ status: 200, type: PasskeyRequestOptionsDto })
  stepUpOptions(@Auth() claims: TokenClaims) {
    return this.passkeys.stepUpOptions(claims);
  }

  @Post('step-up/passkey/verify')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'passkeyStepUp',
    summary: 'Prove Level 2 with a passkey',
    description:
      'Right: this device may make Level 1 and Level 2 changes for 5 minutes. Wrong: 400 E_INVALID_REQUEST with fields ["credential"].',
  })
  @ZodResponse({ status: 200, type: StepUpProofDto })
  async stepUp(
    @Auth() claims: TokenClaims,
    @Body() { credential }: PasskeyAssertionDto,
    @Req() request: HttpRequest,
  ) {
    const { level, expires_at } = await this.passkeys.proveStepUp(
      claims,
      assertion(credential),
      requesterOf(request),
    );
    return { level, expires_at: expires_at.toISOString() };
  }

  @Get('passkeys')
  @UseGuards(SessionGuard)
  @ApiOperation({ operationId: 'listPasskeys', summary: "The user's passkeys" })
  @ZodResponse({ status: 200, type: PasskeyListDto })
  async list(@Auth() claims: TokenClaims) {
    return { passkeys: (await this.passkeys.list(claims)).map(viewOf) };
  }

  @Delete('passkeys/:id')
  @HttpCode(204)
  @StepUp(2, 'auth.removePasskey')
  @ApiOperation({
    operationId: 'removePasskey',
    summary: 'Remove a passkey',
    description:
      'Level 2: otherwise a mailbox takeover could remove the passkeys and then pass every adaptive step-up with an email code. Not this user’s: 404 E_NOT_FOUND.',
  })
  async remove(
    @Auth() claims: TokenClaims,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: HttpRequest,
  ): Promise<void> {
    await this.passkeys.remove(claims, id, requesterOf(request));
  }
}
