ALTER TABLE rss_feed
    ADD COLUMN FailedAttempts int NOT NULL DEFAULT 0,
    ADD COLUMN Disabled tinyint(1) NOT NULL DEFAULT 0;
