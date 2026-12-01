import AppDataSource from "../../../src/database/dataSources/appDataSource";
import RssFeed from "../../../src/database/entities/RssFeed";

describe("constructor", () => {
    test("EXPECT feed subscription fields to be set", () => {
        const feed = new RssFeed("guild-id", "https://example.com/feed.xml", "channel-id");

        expect(feed.GuildId).toBe("guild-id");
        expect(feed.FeedUrl).toBe("https://example.com/feed.xml");
        expect(feed.ChannelId).toBe("channel-id");
        expect(feed.FeedId).toHaveLength(5);
        expect(feed.Id).toEqual(expect.any(String));
        expect(feed.FailedAttempts).toBe(0);
        expect(feed.Disabled).toBe(false);
    });
});

describe("FetchByUrlAndChannel", () => {
    const guildId = "guild-id";
    const feedUrl = "https://example.com/feed.xml";
    const channelId = "channel-id";

    let findOneMock: jest.Mock;

    beforeEach(() => {
        findOneMock = jest.fn();

        AppDataSource.getRepository = jest.fn().mockReturnValue({
            findOne: findOneMock
        });
    });

    describe("GIVEN a matching subscription", () => {
        test("EXPECT that subscription to be returned", async () => {
            const feed = new RssFeed(guildId, feedUrl, channelId);
            findOneMock.mockResolvedValue(feed);

            const result = await RssFeed.FetchByUrlAndChannel(guildId, feedUrl, channelId);

            expect(AppDataSource.getRepository).toHaveBeenCalledWith(RssFeed);
            expect(findOneMock).toHaveBeenCalledWith({
                where: {
                    GuildId: guildId,
                    FeedUrl: feedUrl,
                    ChannelId: channelId
                }
            });
            expect(result).toBe(feed);
        });
    });

    describe("GIVEN no matching subscription", () => {
        test("EXPECT null", async () => {
            findOneMock.mockResolvedValue(null);

            const result = await RssFeed.FetchByUrlAndChannel(guildId, feedUrl, channelId);

            expect(result).toBeNull();
        });
    });
});

describe("FetchAllEnabled", () => {
    let findMock: jest.Mock;

    beforeEach(() => {
        findMock = jest.fn();

        AppDataSource.getRepository = jest.fn().mockReturnValue({
            find: findMock
        });
    });

    test("EXPECT only non-disabled feeds to be queried", async () => {
        const feeds = [ new RssFeed("g", "https://example.com/feed.xml", "c") ];
        findMock.mockResolvedValue(feeds);

        const result = await RssFeed.FetchAllEnabled();

        expect(AppDataSource.getRepository).toHaveBeenCalledWith(RssFeed);
        expect(findMock).toHaveBeenCalledWith({ where: { Disabled: false } });
        expect(result).toBe(feeds);
    });
});

describe("FetchAllByGuildId", () => {
    let findMock: jest.Mock;

    beforeEach(() => {
        findMock = jest.fn();

        AppDataSource.getRepository = jest.fn().mockReturnValue({
            find: findMock
        });
    });

    test("EXPECT all feeds for the guild to be returned", async () => {
        const feeds = [ new RssFeed("guild-id", "https://example.com/feed.xml", "c") ];
        findMock.mockResolvedValue(feeds);

        const result = await RssFeed.FetchAllByGuildId("guild-id");

        expect(AppDataSource.getRepository).toHaveBeenCalledWith(RssFeed);
        expect(findMock).toHaveBeenCalledWith({ where: { GuildId: "guild-id" } });
        expect(result).toBe(feeds);
    });
});

describe("FetchByFeedId", () => {
    let findOneMock: jest.Mock;

    beforeEach(() => {
        findOneMock = jest.fn();

        AppDataSource.getRepository = jest.fn().mockReturnValue({
            findOne: findOneMock
        });
    });

    test("EXPECT the feed to be looked up by feed id scoped to the guild", async () => {
        const feed = new RssFeed("guild-id", "https://example.com/feed.xml", "c");
        findOneMock.mockResolvedValue(feed);

        const result = await RssFeed.FetchByFeedId("ABCDE", "guild-id");

        expect(findOneMock).toHaveBeenCalledWith({ where: { FeedId: "ABCDE", GuildId: "guild-id" } });
        expect(result).toBe(feed);
    });

    test("EXPECT null when the feed belongs to another guild or does not exist", async () => {
        findOneMock.mockResolvedValue(null);

        const result = await RssFeed.FetchByFeedId("ABCDE", "other-guild");

        expect(result).toBeNull();
    });
});
