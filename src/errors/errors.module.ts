import { HttpStatus, Module, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AppException } from './app.exception.js';
import { AllExceptionsFilter } from './exception.filter.js';
import { toFieldErrors } from './validation-errors.js';

// A body with thousands of unknown fields must not produce a huge response.
const MAX_FIELD_ERRORS = 50;

@Module({
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        // toFieldErrors reads the rules of the class from the target.
        validationError: { target: true },
        exceptionFactory: (errors) =>
          new AppException(
            HttpStatus.BAD_REQUEST,
            'VALIDATION_ERROR',
            {},
            toFieldErrors(errors).slice(0, MAX_FIELD_ERRORS),
          ),
      }),
    },
  ],
})
export class ErrorsModule {}
