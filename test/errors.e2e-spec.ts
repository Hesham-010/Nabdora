import {
  Body,
  Controller,
  Get,
  HttpStatus,
  type INestApplication,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsHexColor,
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { QueryFailedError } from 'typeorm';
import { AppException } from '../src/errors/app.exception.js';
import { ErrorsModule } from '../src/errors/errors.module.js';
import { type Lang, messages } from '../src/i18n/messages.js';
import { ReqLang, translate } from '../src/i18n/translate.js';

enum Color {
  Red = 'red',
  Blue = 'blue',
}

class ItemDto {
  @Min(5)
  price: number;
}

class BodyDto {
  @IsInt()
  age: number;

  @IsOptional()
  @IsIn(['a', 'b'])
  kind?: string;

  @IsOptional()
  @IsEnum(Color)
  color?: Color;

  @IsOptional()
  @IsHexColor()
  hex?: string;

  @IsOptional()
  @Matches(/^x/, { message: 'CONFLICT' })
  custom?: string;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  items?: ItemDto[];
}

let thrown: unknown;

@Controller()
class TestController {
  @Get('throw')
  throw() {
    throw thrown;
  }

  @Get('lang')
  lang(@ReqLang() lang: Lang) {
    return translate(lang, 'NOT_FOUND');
  }

  @Get('uuid/:id')
  uuid(@Param('id', ParseUUIDPipe) id: string) {
    return id;
  }

  @Post('body')
  body(@Body() body: BodyDto) {
    return body;
  }
}

const SECRET = '01012345678';

const queryError = (
  code: string,
  query = 'INSERT INTO "patients" VALUES ($1)',
) =>
  new QueryFailedError(
    query,
    [SECRET],
    Object.assign(new Error(`invalid input syntax: "${SECRET}"`), {
      code,
      detail: `Key (phone)=(${SECRET}) already exists.`,
      table: 'patients',
      constraint: 'patients_phone_key',
    }),
  );

describe('Errors (e2e)', () => {
  let app: INestApplication<App>;
  const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [ErrorsModule],
      controllers: [TestController],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  beforeEach(() => log.mockClear());
  afterAll(async () => {
    await app.close();
    log.mockRestore();
  });

  const http = () => request(app.getHttpServer());
  const throwing = (error: unknown) => {
    thrown = error;
    return http().get('/throw').set('x-lang', 'en');
  };

  it('has one shape in both languages, with the same code', async () => {
    for (const [lang, text] of Object.entries(messages.NOT_FOUND)) {
      const { status, body } = await http().get('/nope').set('x-lang', lang);
      expect(status).toBe(404);
      expect(body).toEqual({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: text,
        errors: [],
      });
    }
  });

  it('answers in Arabic without x-lang', async () => {
    const { body } = await http().get('/nope');
    expect(body.message).toBe(messages.NOT_FOUND.ar);
    expect((await http().get('/lang')).text).toBe(messages.NOT_FOUND.ar);
  });

  it('lists every invalid field with the values of its rule', async () => {
    const { status, body } = await http()
      .post('/body')
      .set('x-lang', 'en')
      .send({
        age: 'x',
        kind: 'c',
        color: 'green',
        hex: 'zz',
        custom: 'y',
        items: [{ price: 9 }, { price: 1 }],
        extra: 1,
      });
    expect(status).toBe(400);
    expect(body.code).toBe('VALIDATION_ERROR');
    const field = (name: string, code: string, message: string) => ({
      field: name,
      code,
      message,
    });
    expect(body.errors).toHaveLength(7);
    expect(body.errors).toEqual(
      expect.arrayContaining([
        field('age', 'isInt', messages['validation.isInt'].en),
        field('kind', 'isIn', 'The allowed values are: a, b.'),
        field('color', 'isEnum', 'The allowed values are: red, blue.'),
        field('hex', 'isHexColor', messages['validation.invalid'].en),
        field('custom', 'CONFLICT', messages.CONFLICT.en),
        field('items.1.price', 'min', 'The lowest allowed value is 5.'),
        field('extra', 'whitelistValidation', 'This field is not allowed.'),
      ]),
    );
  });

  it('limits the number of listed fields', async () => {
    const huge = Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => [`f${i}`, i]),
    );
    const { body } = await http().post('/body').send(huge);
    expect(body.errors).toHaveLength(50);
  });

  it('covers errors raised before the controller', async () => {
    const json = () => http().post('/body').type('json');
    const badJson = await json().send('{"a":');
    expect([badJson.status, badJson.body.code]).toEqual([400, 'BAD_REQUEST']);
    const large = await json().send(JSON.stringify({ a: 'x'.repeat(200_000) }));
    expect([large.status, large.body.code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    const uuid = await http().get('/uuid/1');
    expect([uuid.status, uuid.body.code]).toEqual([400, 'BAD_REQUEST']);
  });

  it('translates an AppException and hides the text of other HTTP exceptions', async () => {
    const conflict = new AppException(HttpStatus.CONFLICT, 'ALREADY_EXISTS');
    expect((await throwing(conflict)).body).toMatchObject({
      statusCode: 409,
      code: 'ALREADY_EXISTS',
      message: messages.ALREADY_EXISTS.en,
    });
    const { body } = await throwing(new NotFoundException('row 5 of patients'));
    expect(body.message).toBe(messages.NOT_FOUND.en);
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    ['23505', 409, 'ALREADY_EXISTS'],
    ['23P01', 409, 'CONFLICT'],
    ['23503', 400, 'REFERENCE_NOT_FOUND'],
    ['22P02', 400, 'INVALID_DATA'],
    ['40P01', 503, 'SERVICE_UNAVAILABLE'],
    ['42703', 500, 'INTERNAL_ERROR'],
  ])('maps database error %s to %i %s', async (code, status, expected) => {
    const { status: actual, body } = await throwing(queryError(code));
    expect([actual, body.code]).toEqual([status, expected]);
    expect(JSON.stringify(body)).not.toMatch(/patients|INSERT|010/);
    expect(log.mock.calls[0][0]).toContain('patients_phone_key');
  });

  it('never logs the values of a bad query', async () => {
    await throwing(queryError('22P02'));
    expect(log.mock.calls[0][0]).toContain('INSERT INTO "patients"');
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET);
  });

  it('says a deleted row is in use', async () => {
    const { status, body } = await throwing(
      queryError('23503', 'DELETE FROM "patients" WHERE "id" = $1'),
    );
    expect([status, body.code]).toEqual([409, 'RECORD_IN_USE']);
  });

  it('hides an unexpected error from the client and logs it', async () => {
    const { status, body } = await throwing(new Error('secret detail'));
    expect([status, body.code]).toEqual([500, 'INTERNAL_ERROR']);
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(log.mock.calls[0][0]).toMatch(
      /GET \/throw 500\nError: secret detail\n +at /,
    );

    for (const value of [null, undefined, 'text', {}]) {
      expect((await throwing(value)).body.code).toBe('INTERNAL_ERROR');
    }
  });

  it('reports an unreachable database as unavailable', async () => {
    const down = Object.assign(new Error('connect'), { code: 'ECONNREFUSED' });
    expect((await throwing(down)).status).toBe(503);
  });
});
