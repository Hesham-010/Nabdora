import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ToEmail, Trim } from '../contact.js';

export class PatientEmailDto {
  @ToEmail()
  @IsEmail()
  email: string;
}

export class PatientSignInDto extends PatientEmailDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;
}

export class PatientSignUpDto extends PatientEmailDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password: string;
}

export class LinkTokenDto {
  @IsString()
  @IsNotEmpty()
  token: string;
}

export class PatientResetPasswordDto extends LinkTokenDto {
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password: string;
}
