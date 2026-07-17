import {
  IsArray,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class SaveDocumentBody {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  baseVersion!: number;

  @IsObject()
  payload!: Record<string, unknown>;

  @IsString()
  @Length(8, 128)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  deviceId!: string;

  @IsOptional()
  @IsString()
  @Length(1, 128)
  checksum?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  changedFields?: string[];
}

export class DeleteDocumentBody {
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  baseVersion!: number;

  @IsString()
  @Length(8, 128)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  deviceId!: string;
}

export class DeviceHeartbeatBody {
  @IsString()
  @Length(8, 128)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  deviceId!: string;

  @IsString()
  @Length(1, 160)
  deviceName!: string;

  @IsString()
  @Length(1, 32)
  platform!: string;

  @IsOptional()
  @IsString()
  @Length(1, 32)
  appVersion?: string;

  @IsOptional()
  @IsObject()
  capabilities?: Record<string, unknown>;
}
