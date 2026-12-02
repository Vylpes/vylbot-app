ALTER TABLE rss_feed
    MODIFY COLUMN FeedUrl varchar(2048) NOT NULL,
    MODIFY COLUMN LastFetchedItemGuid varchar(2048) NULL;
