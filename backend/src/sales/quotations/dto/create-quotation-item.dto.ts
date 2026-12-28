import { IsInt, IsOptional, IsString, IsUUID, Min, MinLength } from 'class-validator';

export class CreateQuotationItemDto {
  @IsUUID()
  catalogItemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  /** Overrides the catalog item's own name on this line, if given -- the price/tax are always the catalog item's, never overridable here. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;
}
