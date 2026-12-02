import { MigrationInterface, QueryRunner } from "typeorm";
import MigrationHelper from "../../../helpers/MigrationHelper";

export class WidenRssFeedUrl1795000000000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        MigrationHelper.Up("1795000000000-WidenRssFeedUrl", "3.4.0", [
            "01-RssFeed-WidenColumns"
        ], queryRunner);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        MigrationHelper.Down("1795000000000-WidenRssFeedUrl", "3.4.0", [
            "01-RssFeed-WidenColumns"
        ], queryRunner);
    }

}
