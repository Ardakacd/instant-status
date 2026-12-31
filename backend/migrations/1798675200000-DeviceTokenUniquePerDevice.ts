import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * device_tokens: from one row per (user_id, platform) to one row per token.
 * - A user can have several devices on the same platform.
 * - A device belongs to one account at a time.
 *
 * Run this BEFORE deploying the matching backend: its upsert needs the unique index on token.
 */
export class DeviceTokenUniquePerDevice1798675200000
  implements MigrationInterface
{
  name = "DeviceTokenUniquePerDevice1798675200000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Block registrations while duplicates are removed and the index is built.
    await queryRunner.query(
      `LOCK TABLE "device_tokens" IN ACCESS EXCLUSIVE MODE`,
    );

    // Same device under several accounts: keep the most recent registration.
    await queryRunner.query(`
      DELETE FROM "device_tokens" d
      USING "device_tokens" newer
      WHERE d."token" = newer."token"
        AND (newer."updated_at", newer."id") > (d."updated_at", d."id")
    `);

    // The old index name was auto-generated (and may be a constraint), so find it by columns.
    await this.dropUniqueOn(queryRunner, ["platform", "user_id"]);

    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_device_tokens_token" ON "device_tokens" ("token")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_device_tokens_user_id" ON "device_tokens" ("user_id")`,
    );
  }

  /** Lossy: keeps only each user's most recent device per platform. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `LOCK TABLE "device_tokens" IN ACCESS EXCLUSIVE MODE`,
    );
    await queryRunner.query(`DROP INDEX "IDX_device_tokens_user_id"`);
    await queryRunner.query(`DROP INDEX "UQ_device_tokens_token"`);
    await queryRunner.query(`
      DELETE FROM "device_tokens" d
      USING "device_tokens" newer
      WHERE d."user_id" = newer."user_id"
        AND d."platform" = newer."platform"
        AND (newer."updated_at", newer."id") > (d."updated_at", d."id")
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_device_tokens_user_platform" ON "device_tokens" ("user_id", "platform")`,
    );
  }

  /** @param columns column names in alphabetical order */
  private async dropUniqueOn(
    queryRunner: QueryRunner,
    columns: string[],
  ): Promise<void> {
    const rows: { index_name: string; constraint_name: string | null }[] =
      await queryRunner.query(
        `
        SELECT i.indexrelid::regclass::text AS index_name,
               quote_ident(c.conname) AS constraint_name
        FROM pg_index i
        LEFT JOIN pg_constraint c
          ON c.conindid = i.indexrelid AND c.contype = 'u'
        WHERE i.indrelid = '"device_tokens"'::regclass
          AND i.indisunique
          AND NOT i.indisprimary
          AND (
            SELECT array_agg(a.attname::text ORDER BY a.attname::text)
            FROM pg_attribute a
            WHERE a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
          ) = $1::text[]
        `,
        [columns],
      );

    // Both names come back already quoted where needed.
    for (const { index_name, constraint_name } of rows) {
      await queryRunner.query(
        constraint_name
          ? `ALTER TABLE "device_tokens" DROP CONSTRAINT ${constraint_name}`
          : `DROP INDEX ${index_name}`,
      );
    }
  }
}
