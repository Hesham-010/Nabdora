import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ToEmail } from './contact.js';

export class EmailDto {
  @ToEmail()
  @IsEmail()
  email: string;
}

/** The token in a link that was sent by email. */
export class LinkTokenDto {
  @IsString()
  @IsNotEmpty()
  token: string;
}

export class ResetPasswordDto extends LinkTokenDto {
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password: string;
}
