import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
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
    @Optional() private readonly tenantContext?: TenantContextStore,
  ) {}

  private getRepository(manager?: EntityManager): Repository<User> {
    if (manager) {
      return manager.getRepository(User);
    }
    return this.tenantContext?.getActiveManager()?.getRepository(User) ?? this.usersRepository;
  }

  findByEmail(email: string, manager?: EntityManager): Promise<User | null> {
    return this.getRepository(manager).findOne({
      where: { email: email.trim().toLowerCase() },
    });
  }

  findById(id: string, manager?: EntityManager): Promise<User | null> {
    return this.getRepository(manager).findOne({ where: { id } });
  }

  findByIds(ids: string[], manager?: EntityManager): Promise<User[]> {
    if (ids.length === 0) {
      return Promise.resolve([]);
    }
    return this.getRepository(manager).find({ where: { id: In(ids) } });
  }

  async create(input: CreateUserInput, manager?: EntityManager): Promise<User> {
    const repo = this.getRepository(manager);
    const user = repo.create({
      ...input,
      email: input.email.trim().toLowerCase(),
    });
    return repo.save(user);
  }

  /**
   * Atomically sets a new password hash, increments token_version (invalidating
   * all earlier refresh tokens), and marks email_verified_at if not already set.
   */
  async applyPasswordReset(
    userId: string,
    passwordHash: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.getRepository(manager).query(
      `UPDATE "users"
       SET "password_hash" = $1,
           "token_version" = "token_version" + 1,
           "email_verified_at" = COALESCE("email_verified_at", now()),
           "updated_at" = now()
       WHERE "id" = $2`,
      [passwordHash, userId],
    );
  }

  async markEmailVerified(userId: string, manager?: EntityManager): Promise<void> {
    await this.getRepository(manager).query(
      `UPDATE "users"
       SET "email_verified_at" = COALESCE("email_verified_at", now()),
           "updated_at" = now()
       WHERE "id" = $1`,
      [userId],
    );
  }
}
