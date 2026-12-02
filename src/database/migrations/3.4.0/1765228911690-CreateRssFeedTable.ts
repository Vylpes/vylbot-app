import { MigrationInterface, QueryRunner } from "typeorm";
import MigrationHelper from "../../../helpers/MigrationHelper";

export class CreateRssFeedTable1765228911690 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        MigrationHelper.Up("1765228911690-CreateRssFeedTable", "3.4.0", [
            "01-RssFeed-Table",
            "02-RssFeed-Key"
        ], queryRunner);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        MigrationHelper.Down("1765228911690-CreateRssFeedTable", "3.4.0", [
            "01-RssFeed"
        ], queryRunner);
    }

}
