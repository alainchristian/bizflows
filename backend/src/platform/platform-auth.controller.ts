import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentPlatformUser } from './decorators/current-platform-user.decorator.js';
import { PlatformLoginDto } from './dto/platform-login.dto.js';
import type { PlatformUser } from './entities/platform-user.entity.js';
import { PlatformAuthGuard } from './guards/platform-auth.guard.js';
import { PlatformAuthService } from './platform-auth.service.js';

@Controller('platform/auth')
export class PlatformAuthController {
  constructor(private readonly platformAuthService: PlatformAuthService) {}

  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ refresh: true, publicShare: true })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(@Body() dto: PlatformLoginDto, @Req() req: Request) {
    return this.platformAuthService.login(dto, req.ip ?? null);
  }

  @UseGuards(PlatformAuthGuard)
  @Get('me')
  me(@CurrentPlatformUser() user: PlatformUser) {
    return this.platformAuthService.toProfile(user);
  }
}
