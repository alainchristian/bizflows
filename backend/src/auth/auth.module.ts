import { Module } from '@nestjs/common';
import { EmailModule } from '../common/email/email.module.js';
import { CommonGuardsModule } from '../common/guards/common-guards.module.js';
import { JwtConfigModule } from '../common/jwt-config.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthActionTokensService } from './auth-action-tokens.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

@Module({
  imports: [UsersModule, JwtConfigModule, CommonGuardsModule, EmailModule],
  controllers: [AuthController],
  providers: [AuthService, AuthActionTokensService],
  exports: [AuthActionTokensService],
})
export class AuthModule {}
