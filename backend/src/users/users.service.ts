import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { User } from './entities/user.entity.js';

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  fullName: string;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { email: email.trim().toLowerCase() } });
  }

  findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id } });
  }

  findByIds(ids: string[]): Promise<User[]> {
    if (ids.length === 0) {
      return Promise.resolve([]);
    }
    return this.usersRepository.find({ where: { id: In(ids) } });
  }

  async create(input: CreateUserInput): Promise<User> {
    const user = this.usersRepository.create({
      ...input,
      email: input.email.trim().toLowerCase(),
    });
    return this.usersRepository.save(user);
  }

  /**
   * Atomically sets a new password hash, increments token_version (invalidating
   * all earlier refresh tokens), and marks email_verified_at if not already set.
   */
  async applyPasswordReset(userId: string, passwordHash: string): Promise<void> {
    await this.usersRepository.query(
      `UPDATE "users"
       SET "password_hash" = $1,
           "token_version" = "token_version" + 1,
           "email_verified_at" = COALESCE("email_verified_at", now()),
           "updated_at" = now()
       WHERE "id" = $2`,
      [passwordHash, userId],
    );
  }

  async markEmailVerified(userId: string): Promise<void> {
    await this.usersRepository.query(
      `UPDATE "users"
       SET "email_verified_at" = COALESCE("email_verified_at", now()),
           "updated_at" = now()
       WHERE "id" = $1`,
      [userId],
    );
  }
}
