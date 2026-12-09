import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  type PipeTransform,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { ApiErrorCode, type DevicePlatform } from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiException } from '../common/api-exception';
import { PushService } from './push.service';

export class RegisterDeviceDto {
  @IsIn(['IOS', 'ANDROID', 'WEB'])
  platform: DevicePlatform;

  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  token: string;
}

/** L'id del dispositiu el genera la app (el mateix que la capçalera `X-Device-Id`). */
const deviceIdPipe: PipeTransform<string, string> = {
  transform: (value: string) => {
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(value)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: 'Identificador de dispositiu no vàlid',
        es: 'Identificador de dispositivo no válido',
        en: 'Invalid device ID',
      });
    }
    return value;
  },
};

/** Dispositius amb notificacions push (ADR-049). */
@ApiTags('push')
@ApiBearerAuth()
@Controller('me/devices')
export class DevicesController {
  constructor(private readonly push: PushService) {}

  @Put(':deviceId')
  @HttpCode(HttpStatus.NO_CONTENT)
  register(
    @Param('deviceId', deviceIdPipe) deviceId: string,
    @Body() dto: RegisterDeviceDto,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<void> {
    return this.push.register(user.id, deviceId, dto);
  }

  @Delete(':deviceId')
  @HttpCode(HttpStatus.NO_CONTENT)
  unregister(
    @Param('deviceId', deviceIdPipe) deviceId: string,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<void> {
    return this.push.unregister(user.id, deviceId);
  }
}
