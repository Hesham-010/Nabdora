import {
  IsIn,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import type { Lang } from '../../i18n/messages.js';
import { Trim } from '../contact.js';
import { EmailDto } from '../email.dto.js';

export class PatientSignInDto extends EmailDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;
}

export class PatientSignUpDto extends EmailDto {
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

export class PatientLanguageDto {
  @IsIn(['ar', 'en'])
  lang: Lang;
}
