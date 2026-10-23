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
