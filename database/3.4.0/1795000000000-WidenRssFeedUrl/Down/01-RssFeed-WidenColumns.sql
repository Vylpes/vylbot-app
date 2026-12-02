ALTER TABLE rss_feed
    MODIFY COLUMN FeedUrl varchar(255) NOT NULL,
    MODIFY COLUMN LastFetchedItemGuid varchar(255) NULL;
