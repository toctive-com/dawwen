// SPDX-License-Identifier: AGPL-3.0-only
import { Controller, Post, UseGuards } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { ProblemFilter } from '../problem/problem.filter.js';
import { ClientBuildGuard } from './client-build.guard.js';

const ran = vi.fn();

@Controller('upload')
@UseGuards(new ClientBuildGuard({ ios: 40 }))
class UploadController {
  @Post()
  upload() {
    ran();
    return {};
  }
}

let app: NestFastifyApplication;
beforeAll(async () => {
  const module = await Test.createTestingModule({ controllers: [UploadController] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  app.useGlobalFilters(new ProblemFilter());
  await app.init();
});
afterAll(() => app.close());
beforeEach(() => ran.mockClear());

const upload = (build?: string) =>
  app.inject({
    method: 'POST',
    url: '/upload',
    headers: build === undefined ? {} : { 'X-Dawwen-Build': build },
  });

test.each(['ios-40', 'ios-41', 'web-0'])('%s may upload', async (build) => {
  expect((await upload(build)).statusCode).toBe(201);
  expect(ran).toHaveBeenCalledOnce();
});

test('[F0.5-AC12] an app that is too old is refused before anything runs', async () => {
  const response = await upload('ios-39');
  expect(response.statusCode).toBe(426);
  expect(response.json()).toMatchObject({ code: 'E_CLIENT_TOO_OLD' });
  expect(ran).not.toHaveBeenCalled();
});

test.each([undefined, '', 'ios', 'ios-x', 'ios--1', 'watch-50', 'ios-40, ios-41'])(
  'a request from the build %j is not valid',
  async (build) => {
    const response = await upload(build);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ fields: ['x-dawwen-build'] });
    expect(ran).not.toHaveBeenCalled();
  },
);
