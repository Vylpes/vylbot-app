CREATE TABLE rss_feed (
    Id varchar(255) NOT NULL,
    WhenCreated datetime NOT NULL,
    WhenUpdated datetime NOT NULL,
    GuildId varchar(255) NOT NULL,
    FeedId varchar(255) NOT NULL,
    FeedUrl varchar(255) NOT NULL,
    ChannelId varchar(255) NOT NULL,
    LastFetchedItemGuid varchar(255) NULL
);
