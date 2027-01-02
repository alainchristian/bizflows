import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateExpensesAndCategories1788600000020 implements MigrationInterface {
  name = 'CreateExpensesAndCategories1788600000020';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE "public"."expenses_status_enum" AS ENUM('recorded', 'void')
    `);

    await queryRunner.query(`
      CREATE TYPE "public"."expenses_payment_method_enum" AS ENUM(
        'bank_transfer', 'cash', 'card', 'check', 'online', 'other'
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "expense_categories" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organization_id" uuid NOT NULL,
        "name" character varying(100) NOT NULL,
        "is_archived" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_expense_categories" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_expense_categories_org_id" UNIQUE ("organization_id", "id"),
        CONSTRAINT "CHK_expense_categories_name_nonempty" CHECK (length(trim("name")) > 0),
        CONSTRAINT "FK_expense_categories_organization"
          FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
          ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    // Seed the 9 default categories for every existing organization before adding secondary indexes.
    await queryRunner.query(`
      INSERT INTO "expense_categories" ("organization_id", "name")
      SELECT o."id", c."name"
      FROM "organizations" o
      CROSS JOIN (
        VALUES
          ('Rent'),
          ('Salaries'),
          ('Utilities'),
          ('Transport'),
          ('Supplies'),
          ('Marketing'),
          ('Software'),
          ('Taxes and fees'),
          ('Other')
      ) AS c("name")
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_expense_categories_org_lower_name"
      ON "expense_categories" ("organization_id", lower(trim("name")))
    `);

    await queryRunner.query(`
      CREATE TABLE "expenses" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "organization_id" uuid NOT NULL,
        "category_id" uuid NOT NULL,
        "created_by_user_id" uuid NOT NULL,
        "expense_date" date NOT NULL,
        "description" character varying(500) NOT NULL,
        "amount" bigint NOT NULL,
        "currency_code" character(3) NOT NULL,
        "supplier_name" character varying(200),
        "payment_method" "public"."expenses_payment_method_enum",
        "reference" character varying(120),
        "status" "public"."expenses_status_enum" NOT NULL DEFAULT 'recorded',
        "voided_at" TIMESTAMP WITH TIME ZONE,
        "voided_by_user_id" uuid,
        "void_reason" character varying(500),
        "version" integer NOT NULL DEFAULT 1,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_expenses" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_expenses_description_nonempty" CHECK (length(trim("description")) > 0),
        CONSTRAINT "CHK_expenses_amount_positive" CHECK ("amount" > 0 AND "amount" <= 9000000000000000),
        CONSTRAINT "CHK_expenses_void_consistency" CHECK (
          ("status" = 'recorded' AND "voided_at" IS NULL AND "voided_by_user_id" IS NULL AND "void_reason" IS NULL)
          OR
          ("status" = 'void' AND "voided_at" IS NOT NULL AND "voided_by_user_id" IS NOT NULL AND length(trim("void_reason")) > 0)
        ),
        CONSTRAINT "FK_expenses_organization"
          FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
          ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_expenses_org_category"
          FOREIGN KEY ("organization_id", "category_id")
          REFERENCES "expense_categories"("organization_id", "id")
          ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_expenses_created_by_user"
          FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id")
          ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_expenses_voided_by_user"
          FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id")
          ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_expenses_org_date"
      ON "expenses" ("organization_id", "expense_date" DESC, "created_at" DESC, "id" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_expenses_org_creator"
      ON "expenses" ("organization_id", "created_by_user_id")
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_expenses_org_category"
      ON "expenses" ("organization_id", "category_id")
    `);

    // Forced Row-Level Security on both tables.
    await queryRunner.query(`ALTER TABLE "expense_categories" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "expense_categories" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "expense_categories_tenant_isolation" ON "expense_categories"
      FOR ALL TO bizflow_app
      USING ("organization_id"::text = current_setting('app.current_org_id', true))
      WITH CHECK ("organization_id"::text = current_setting('app.current_org_id', true))
    `);

    await queryRunner.query(`ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "expenses" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "expenses_tenant_isolation" ON "expenses"
      FOR ALL TO bizflow_app
      USING ("organization_id"::text = current_setting('app.current_org_id', true))
      WITH CHECK ("organization_id"::text = current_setting('app.current_org_id', true))
    `);

    // No hard delete: revoke DELETE on both tables from the application role.
    await queryRunner.query(`REVOKE DELETE ON TABLE "expense_categories" FROM bizflow_app`);
    await queryRunner.query(`REVOKE DELETE ON TABLE "expenses" FROM bizflow_app`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP POLICY IF EXISTS "expenses_tenant_isolation" ON "expenses"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "expenses"`);
    await queryRunner.query(
      `DROP POLICY IF EXISTS "expense_categories_tenant_isolation" ON "expense_categories"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "expense_categories"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."expenses_payment_method_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."expenses_status_enum"`);
  }
}
