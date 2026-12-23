// SPDX-License-Identifier: AGPL-3.0-only
import { Controller, Get, Header, Inject } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { TOKEN_KEYS } from './auth.options.js';
import { JwksDto } from './jwks.dto.js';
import type { TokenKeys } from './keys.js';

/** PowerSync and other verifiers read the public keys here (02-architecture §3.3, §8.4). */
@ApiTags('auth')
@Controller('.well-known/jwks.json')
export class JwksController {
  constructor(@Inject(TOKEN_KEYS) private readonly keys: TokenKeys) {}

  @Get()
  @ApiOperation({ operationId: 'getJwks', summary: 'Public keys of access and sync tokens' })
  @Header('cache-control', 'public, max-age=300')
  @ZodResponse({ status: 200, type: JwksDto })
  jwks() {
    return this.keys.jwks;
  }
}
