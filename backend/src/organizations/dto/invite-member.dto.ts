import { Transform } from 'class-transformer';
import { IsEmail, IsEnum } from 'class-validator';
import { MembershipRole } from '../../common/memberships/membership-role.enum.js';

export class InviteMemberDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;

  @IsEnum(MembershipRole)
  role!: MembershipRole;
}
