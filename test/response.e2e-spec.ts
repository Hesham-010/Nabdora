import {
  Controller,
  Delete,
  Get,
  HttpCode,
  type INestApplication,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { ListQueryDto } from '../src/database/list-query.dto.js';
import { ErrorsModule } from '../src/errors/errors.module.js';
import {
  Page,
  ResponseInterceptor,
} from '../src/response/response.interceptor.js';

@Controller()
class TestController {
  @Get('list')
  list(@Query() query: ListQueryDto) {
    return new Page([{ id: 1 }], 41, query);
  }

  @Post('item')
  item() {
    return { id: 1 };
  }

  @Get('falsy')
  falsy() {
    return false;
  }

  @Get('nothing')
  nothing() {}

  @Delete('item')
  @HttpCode(204)
  remove() {}

  @Get('file')
  file() {
    return new StreamableFile(Buffer.from('a,b'), { type: 'text/csv' });
  }
}

describe('Response shape (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [ErrorsModule],
      controllers: [TestController],
      providers: [{ provide: APP_INTERCEPTOR, useClass: ResponseInterceptor }],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(() => app.close());

  const http = () => request(app.getHttpServer());

  it('puts the result under data and keeps the HTTP status', async () => {
    const { status, body } = await http().post('/item');
    expect([status, body]).toEqual([201, { data: { id: 1 } }]);
    expect((await http().get('/falsy')).body).toEqual({ data: false });
    expect((await http().get('/nothing')).body).toEqual({ data: null });
  });

  it('puts the pagination of a list under meta', async () => {
    expect((await http().get('/list?page=3&limit=10')).body).toEqual({
      data: [{ id: 1 }],
      meta: { page: 3, limit: 10, total: 41 },
    });
    expect((await http().get('/list')).body.meta).toEqual({
      page: 1,
      limit: 20,
      total: 41,
    });
  });

  it('leaves files, empty 204 responses and errors alone', async () => {
    const file = await http().get('/file');
    expect(file.headers['content-type']).toContain('text/csv');
    expect(file.text).toBe('a,b');
    const removed = await http().delete('/item');
    expect([removed.status, removed.text]).toEqual([204, '']);
    const { status, body } = await http().get('/list?page=0');
    expect([status, body.code, 'data' in body]).toEqual([
      400,
      'VALIDATION_ERROR',
      false,
    ]);
  });
});
