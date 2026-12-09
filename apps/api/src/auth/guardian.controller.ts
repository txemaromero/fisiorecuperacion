import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { GuardianAcceptResponse, GuardianInvitationPreview } from '@e-rehab/shared';
import type { Request, Response } from 'express';
import { StrictRateLimit } from '../common/rate-limit';
import { ReqContext, type RequestContext } from '../common/request-context';
import { AuthService } from './auth.service';
import type { AuthPrincipal } from './auth.types';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { AcceptGuardianInvitationDto } from './dto/guardian.dto';
import { GuardianService } from './guardian.service';
import { RefreshCookie } from './refresh-cookie';

@ApiTags('guardian')
@Public()
@StrictRateLimit()
@Controller('guardian/invitations')
export class GuardianController {
  constructor(
    private readonly guardian: GuardianService,
    private readonly auth: AuthService,
    private readonly cookie: RefreshCookie,
  ) {}

  @Get(':token')
  preview(@Param('token') token: string): Promise<GuardianInvitationPreview> {
    return this.guardian.preview(token);
  }

  /**
   * El tutor accepta els consentiments en nom del menor. Si l'email ja té compte, cal enviar
   * l'access token d'aquest compte; si no, `fullName` i `password` per crear-lo (i se li obre sessió).
   */
  @Post(':token/accept')
  @HttpCode(HttpStatus.OK)
  async accept(
    @Param('token') token: string,
    @Body() dto: AcceptGuardianInvitationDto,
    @CurrentUser() principal: AuthPrincipal | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqContext() ctx: RequestContext,
  ): Promise<GuardianAcceptResponse> {
    const { minorActive, newGuardian } = await this.guardian.accept(token, dto, principal, ctx);
    if (!newGuardian) return { minorActive };
    const session = this.cookie.deliver(req, res, await this.auth.startSession(newGuardian, ctx));
    return { minorActive, session };
  }
}
