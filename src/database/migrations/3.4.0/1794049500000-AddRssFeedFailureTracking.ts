import { MigrationInterface, QueryRunner } from "typeorm";
import MigrationHelper from "../../../helpers/MigrationHelper";

export class AddRssFeedFailureTracking1794049500000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        MigrationHelper.Up("1794049500000-AddRssFeedFailureTracking", "3.4.0", [
            "01-RssFeed-FailureTracking"
        ], queryRunner);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        MigrationHelper.Down("1794049500000-AddRssFeedFailureTracking", "3.4.0", [
            "01-RssFeed-FailureTracking"
        ], queryRunner);
    }

}
