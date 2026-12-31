import { MigrationInterface, QueryRunner } from "typeorm";

/** Remembers who removed whom. Run BEFORE deploying the matching backend. */
export class RemovedFriends1798675300000 implements MigrationInterface {
  name = "RemovedFriends1798675300000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "removed_friends" (
        "remover_id" uuid NOT NULL,
        "removed_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        PRIMARY KEY ("remover_id", "removed_id"),
        CONSTRAINT "FK_fb616b4eb70e2ecf075eecdf1d5" FOREIGN KEY ("remover_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_ffcd7a42a7b2e0dec116abfc5f6" FOREIGN KEY ("removed_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_removed_friends_removed_id" ON "removed_friends" ("removed_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "removed_friends"`);
  }
}
