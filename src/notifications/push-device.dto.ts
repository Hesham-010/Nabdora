import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class PushDeviceDto {
  /** From the Firebase SDK in the app or the browser. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  token: string;
}
