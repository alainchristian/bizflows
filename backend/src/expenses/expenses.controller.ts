import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermission } from '../common/decorators/require-permission.decorator.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationContextGuard } from '../common/guards/organization-context.guard.js';
import { PermissionGuard } from '../common/guards/permission.guard.js';
import { Permission } from '../common/permissions/permission.enum.js';
import type { JwtPayload } from '../common/types/jwt-payload.type.js';
import { CreateExpenseCategoryDto } from './dto/create-expense-category.dto.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';
import { ListExpenseCategoriesQueryDto } from './dto/list-expense-categories-query.dto.js';
import { ListExpensesQueryDto } from './dto/list-expenses-query.dto.js';
import { UpdateExpenseCategoryDto } from './dto/update-expense-category.dto.js';
import { UpdateExpenseDto } from './dto/update-expense.dto.js';
import { VoidExpenseDto } from './dto/void-expense.dto.js';
import { ExpenseCategoriesService } from './expense-categories.service.js';
import { ExpensesService } from './expenses.service.js';

@Controller('expenses')
@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)
export class ExpensesController {
  constructor(
    private readonly expensesService: ExpensesService,
    private readonly categoriesService: ExpenseCategoriesService,
  ) {}

  @Get('categories')
  @RequirePermission(Permission.EXPENSES_CATEGORIES_VIEW)
  listCategories(
    @Query() query: ListExpenseCategoriesQueryDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.categoriesService.list(user.sub, query.includeArchived);
  }

  @Post('categories')
  @RequirePermission(Permission.EXPENSES_CATEGORIES_MANAGE)
  createCategory(
    @Body() dto: CreateExpenseCategoryDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.categoriesService.create(dto, user.sub);
  }

  @Patch('categories/:id')
  @RequirePermission(Permission.EXPENSES_CATEGORIES_MANAGE)
  updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExpenseCategoryDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.categoriesService.update(id, dto, user.sub);
  }

  @Get()
  @RequirePermission(Permission.EXPENSES_EXPENSES_VIEW)
  list(
    @Query() query: ListExpensesQueryDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.expensesService.list(query, user.sub);
  }

  @Get(':id')
  @RequirePermission(Permission.EXPENSES_EXPENSES_VIEW)
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.expensesService.findById(id, user.sub);
  }

  @Post()
  @RequirePermission(Permission.EXPENSES_EXPENSES_CREATE)
  create(
    @Body() dto: CreateExpenseDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.expensesService.create(dto, user.sub);
  }

  @Patch(':id')
  @RequirePermission(Permission.EXPENSES_EXPENSES_MANAGE)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExpenseDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.expensesService.update(id, dto, user.sub);
  }

  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(Permission.EXPENSES_EXPENSES_MANAGE)
  voidExpense(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidExpenseDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.expensesService.void(id, dto, user.sub);
  }
}
