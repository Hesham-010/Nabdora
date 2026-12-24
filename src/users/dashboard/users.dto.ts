import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsPhoneNumber,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ToEmail, ToPhone, Trim } from '../../auth/contact.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import type { User } from '../user.entity.js';

export class UserListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  roleId?: string;

  @IsOptional()
  @IsIn(['name', '-name', 'createdAt', '-createdAt'])
  declare sort?: string;
}

export class CreateUserDto {
  /** A main clinic account sees the clinic and all its branches. */
  @IsUUID()
  clinicId: string;

  @IsUUID()
  roleId: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameAr: string;

  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn?: string;

  @ToPhone()
  @IsPhoneNumber()
  phone: string;

  @IsOptional()
  @ToEmail()
  @IsEmail()
  email?: string;
}

/** Validates a field only when it was sent. Unlike `@IsOptional()`, null is refused. */
const IfSent = () => ValidateIf((_, value: unknown) => value !== undefined);

export class UpdateUserDto {
  @IfSent()
  @IsUUID()
  clinicId?: string;

  @IfSent()
  @IsUUID()
  roleId?: string;

  @IfSent()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameAr?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn?: string | null;

  @IfSent()
  @ToPhone()
  @IsPhoneNumber()
  phone?: string;

  @IsOptional()
  @ToEmail()
  @IsEmail()
  email?: string | null;
}

export const toUserResponse = (user: User) => ({
  id: user.id,
  clinicId: user.clinicId,
  roleId: user.roleId,
  nameAr: user.nameAr,
  nameEn: user.nameEn ?? null,
  phone: user.phone,
  email: user.email ?? null,
  disabledAt: user.disabledAt ?? null,
  createdAt: user.createdAt,
});
