import { Body, Controller, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import {
  type AcceptedResponse,
  ApiErrorCode,
  type GoogleCompleteResponse,
  type GoogleLoginResponse,
  type LoginResponse,
  type SessionResponse,
  type TotpEnableResponse,
  type TotpSetupResponse,
} from '@e-rehab/shared';
import type { Request, Response } from 'express';
import { ApiException } from '../common/api-exception';
import { StrictRateLimit } from '../common/rate-limit';
import { ReqContext, type RequestContext } from '../common/request-context';
import { AuthService } from './auth.service';
import { Public } from './decorators/public.decorator';
import {
  EmailDto,
  GoogleCompleteDto,
  GoogleDto,
  LoginDto,
  MfaTokenDto,
  RefreshDto,
  RegisterDto,
  ResetPasswordDto,
  TokenDto,
  TotpEnableDto,
  TotpVerifyDto,
} from './dto/auth.dto';
import { MfaService } from './mfa.service';
import { RefreshCookie } from './refresh-cookie';

const ACCEPTED: AcceptedResponse = { accepted: true };

@ApiTags('auth')
@Public()
@StrictRateLimit()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly mfa: MfaService,
    private readonly cookie: RefreshCookie,
  ) {}

  /** Registre manual (RF-02). Sempre respon 202: no revela si l'email ja té compte. */
  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  async register(
    @Body() dto: RegisterDto,
    @ReqContext() ctx: RequestContext,
  ): Promise<AcceptedResponse> {
    await this.auth.register(dto, ctx);
    return ACCEPTED;
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(
    @Body() dto: TokenDto,
    @ReqContext() ctx: RequestContext,
  ): Promise<AcceptedResponse> {
    await this.auth.verifyEmail(dto.token, ctx);
    return ACCEPTED;
  }

  @Post('verify-email/resend')
  @HttpCode(HttpStatus.ACCEPTED)
  async resendVerification(@Body() dto: EmailDto): Promise<AcceptedResponse> {
    await this.auth.resendVerification(dto.email);
    return ACCEPTED;
  }

  /** Pacients i tutors reben la sessió; els professionals, un repte de segon factor (ADR-018). */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqContext() ctx: RequestContext,
  ): Promise<LoginResponse> {
    const result = await this.auth.login(dto.email, dto.password, ctx);
    return 'kind' in result ? result : this.cookie.deliver(req, res, result);
  }

  /**
   * Sense límit per IP: exigeix un token aleatori de 256 bits (no es pot endevinar) i cada càrrega de
   * l'app en fa un; amb el límit, diverses pestanyes o una IP compartida (NAT) es quedarien sense sessió.
   */
  @Post('refresh')
  @SkipThrottle({ auth: true })
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() dto: RefreshDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqContext() ctx: RequestContext,
  ): Promise<SessionResponse> {
    const token = this.cookie.read(req, dto.refreshToken);
    if (!token) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ApiErrorCode.SESSION_EXPIRED, {
        ca: 'No hi ha sessió',
        es: 'No hay sesión',
        en: 'There is no session',
      });
    }
    try {
      return this.cookie.deliver(req, res, await this.auth.refresh(token, ctx));
    } catch (error) {
      this.cookie.clear(res);
      throw error;
    }
  }

  @Post('logout')
  @SkipThrottle({ auth: true })
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Body() dto: RefreshDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    const token = this.cookie.read(req, dto.refreshToken);
    if (token) await this.auth.logout(token, ctx);
    this.cookie.clear(res);
  }

  /** Sempre respon 202: no revela si l'email ja té compte. */
  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  async forgotPassword(@Body() dto: EmailDto): Promise<AcceptedResponse> {
    await this.auth.forgotPassword(dto.email);
    return ACCEPTED;
  }

  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @ReqContext() ctx: RequestContext,
  ): Promise<AcceptedResponse> {
    await this.auth.resetPassword(dto.token, dto.password, ctx);
    return ACCEPTED;
  }

  // ---------------------------------------------------------------------------
  // Google Sign-In (ADR-022)
  // ---------------------------------------------------------------------------

  /** Amb compte: sessió (o repte TOTP si és professional). Sense compte: token per completar el registre. */
  @Post('google')
  @HttpCode(HttpStatus.OK)
  async google(
    @Body() dto: GoogleDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqContext() ctx: RequestContext,
  ): Promise<GoogleLoginResponse> {
    const result = await this.auth.googleSignIn(dto.idToken, ctx);
    return 'kind' in result ? result : this.cookie.deliver(req, res, result);
  }

  @Post('google/complete')
  @HttpCode(HttpStatus.OK)
  async googleComplete(
    @Body() dto: GoogleCompleteDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqContext() ctx: RequestContext,
  ): Promise<GoogleCompleteResponse> {
    const result = await this.auth.googleComplete(dto, ctx);
    return 'guardianPending' in result
      ? { kind: 'guardian_pending' }
      : this.cookie.deliver(req, res, result);
  }

  // ---------------------------------------------------------------------------
  // Segon factor dels professionals (ADR-018)
  // ---------------------------------------------------------------------------

  @Post('totp/setup')
  @HttpCode(HttpStatus.OK)
  totpSetup(@Body() dto: MfaTokenDto): Promise<TotpSetupResponse> {
    return this.mfa.setup(dto.mfaToken);
  }

  /** Activa el TOTP, obre la sessió i retorna els codis de recuperació (només aquesta vegada). */
  @Post('totp/enable')
  @HttpCode(HttpStatus.OK)
  async totpEnable(
    @Body() dto: TotpEnableDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqContext() ctx: RequestContext,
  ): Promise<TotpEnableResponse> {
    const { user, recoveryCodes } = await this.mfa.enable(dto.mfaToken, dto.code, ctx);
    const session = this.cookie.deliver(req, res, await this.auth.startSession(user, ctx));
    return { ...session, recoveryCodes };
  }

  @Post('totp/verify')
  @HttpCode(HttpStatus.OK)
  async totpVerify(
    @Body() dto: TotpVerifyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqContext() ctx: RequestContext,
  ): Promise<SessionResponse> {
    if (!dto.code && !dto.recoveryCode) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: 'Cal el codi o un codi de recuperació',
        es: 'Hace falta el código o un código de recuperación',
        en: 'Enter the code or a recovery code',
      });
    }
    const user = await this.mfa.verify(dto.mfaToken, dto, ctx);
    return this.cookie.deliver(req, res, await this.auth.startSession(user, ctx));
  }
}
