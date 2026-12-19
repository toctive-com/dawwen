// SPDX-License-Identifier: AGPL-3.0-only
// nestjs-zod does not declare Nest 12 support yet. This pins the behaviour the API relies on.
import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { createZodDto, ZodResponse, ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { z } from 'zod';

class NoteDto extends createZodDto(z.object({ title: z.string().trim().min(1) })) {}

@Controller('notes')
class NotesController {
  @Post()
  @ZodResponse({ status: 201, type: NoteDto })
  create(@Body() note: NoteDto) {
    return { ...note, secret: 'must not leave the server' };
  }

  @Get()
  @ZodResponse({ status: 200, type: NoteDto })
  broken() {
    return { title: '' };
  }
}

@Module({
  controllers: [NotesController],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
  ],
})
class NotesModule {}

let app: NestFastifyApplication;

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [NotesModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await app.init();
});

afterAll(() => app.close());

test('bodies are parsed by the schema and responses drop unknown fields', async () => {
  const payload = { title: '  اجتماع المورد  ' };
  const response = await app.inject({ method: 'POST', url: '/notes', payload });
  expect(response.statusCode).toBe(201);
  expect(response.json()).toEqual({ title: 'اجتماع المورد' });
});

test('an invalid body is rejected with the failing path', async () => {
  const response = await app.inject({ method: 'POST', url: '/notes', payload: { title: ' ' } });
  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({ errors: [{ path: ['title'] }] });
});

test('a response that breaks its own schema is a server error', async () => {
  expect((await app.inject({ method: 'GET', url: '/notes' })).statusCode).toBe(500);
});
