import { Client, Collection } from "discord.js";
import { CoreClient } from "../../src/client/client";
import EmbedColours from "../../src/constants/EmbedColours";
import RssFeed from "../../src/database/entities/RssFeed";
import ChannelHelper from "../../src/helpers/ChannelHelper";
import RssFeedHelper from "../../src/helpers/RssFeedHelper";
import RssTimer from "../../src/timers/RssTimer";

const feedUrl = "https://example.com/feed.xml";
const channelId = "channel-id";
const feedId = "ABCDE";

function createFeed(overrides?: Partial<RssFeed>): RssFeed {
    const feed = Object.assign(new RssFeed("guild-id", feedUrl, channelId), {
        FeedId: feedId,
        LastFetchedItemGuid: "guid-old",
        ...overrides,
    });

    return feed;
}

describe("RssTimer", () => {
    let fetchAll: jest.SpyInstance;
    let fetchFeed: jest.SpyInstance;
    let getNewItems: jest.SpyInstance;
    let buildItemEmbed: jest.SpyInstance;
    let resolveSendable: jest.SpyInstance;
    let save: jest.SpyInstance;
    let consoleError: jest.SpyInstance;
    let send: jest.Mock;
    let mockClient: Client;

    beforeEach(() => {
        send = jest.fn().mockResolvedValue(undefined);

        mockClient = {
            channels: {
                cache: new Collection(),
                fetch: jest.fn(),
            },
        } as unknown as Client;

        Object.defineProperty(CoreClient, "baseClient", {
            configurable: true,
            get: () => mockClient,
        });

        fetchAll = jest.spyOn(RssFeed, "FetchAll").mockResolvedValue([ createFeed() ]);
        fetchFeed = jest.spyOn(RssFeedHelper, "FetchFeed").mockResolvedValue({
            title: "Example Feed",
            items: [],
        });
        getNewItems = jest.spyOn(RssFeedHelper, "GetNewItems").mockReturnValue([
            {
                title: "Older item",
                guid: "guid-1",
                link: "https://example.com/1",
                contentSnippet: "Body 1",
            },
            {
                title: "Newer item",
                guid: "guid-2",
                link: "https://example.com/2",
                contentSnippet: "Body 2",
            },
        ]);
        buildItemEmbed = jest.spyOn(RssFeedHelper, "BuildItemEmbed");
        resolveSendable = jest.spyOn(ChannelHelper, "ResolveSendable").mockResolvedValue({
            id: channelId,
            send,
        } as never);
        const savedGuids: Array<string | undefined> = [];
        save = jest.spyOn(RssFeed.prototype, "Save").mockImplementation(async function (this: RssFeed) {
            savedGuids.push(this.LastFetchedItemGuid);
        });
        (save as jest.Mock & { savedGuids: Array<string | undefined> }).savedGuids = savedGuids;
        consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("EXPECT all feeds to be fetched from the database", async () => {
        await RssTimer();

        expect(fetchAll).toHaveBeenCalledWith(RssFeed);
    });

    test("EXPECT each feed URL to be fetched and compared against lastFetchedItemGuid", async () => {
        await RssTimer();

        expect(fetchFeed).toHaveBeenCalledWith(feedUrl);
        expect(getNewItems).toHaveBeenCalledWith(
            expect.objectContaining({ title: "Example Feed" }),
            "guid-old",
        );
    });

    test("EXPECT new items to be posted oldest-first and lastFetchedItemGuid updated after each post", async () => {
        await RssTimer();

        expect(resolveSendable).toHaveBeenCalledWith(mockClient, channelId);
        expect(buildItemEmbed).toHaveBeenCalledTimes(2);
        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[0][0].embeds[0].data).toEqual(
            expect.objectContaining({
                title: "Older item",
                url: "https://example.com/1",
                description: "Body 1",
                color: EmbedColours.Ok,
            }),
        );
        expect(send.mock.calls[1][0].embeds[0].data).toEqual(
            expect.objectContaining({
                title: "Newer item",
                url: "https://example.com/2",
                description: "Body 2",
            }),
        );
        expect(save).toHaveBeenCalledTimes(2);
        expect((save as jest.Mock & { savedGuids: string[] }).savedGuids).toEqual([
            "guid-1",
            "guid-2",
        ]);
    });

    test("EXPECT nothing to be posted when there are no new items", async () => {
        getNewItems.mockReturnValue([]);

        await RssTimer();

        expect(send).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();
    });

    describe("GIVEN fetching the feed fails", () => {
        beforeEach(() => {
            fetchFeed.mockRejectedValue(new Error("Status code 500"));
        });

        test("EXPECT the error to be logged via console.error", async () => {
            await RssTimer();

            expect(consoleError).toHaveBeenCalledWith(
                expect.stringContaining("Status code 500"),
                expect.any(Error),
            );
        });

        test("EXPECT an error embed to be sent to the feed channel", async () => {
            await RssTimer();

            expect(send).toHaveBeenCalledTimes(1);
            expect(send.mock.calls[0][0].embeds[0].data).toEqual(
                expect.objectContaining({
                    title: "RSS Feed Error",
                    color: EmbedColours.Danger,
                }),
            );
            expect(send.mock.calls[0][0].embeds[0].data.fields).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ name: "Feed ID", value: "`ABCDE`" }),
                    expect.objectContaining({ name: "URL", value: feedUrl }),
                    expect.objectContaining({ name: "Error", value: "Status code 500" }),
                ]),
            );
        });
    });

    test("EXPECT a missing channel to be logged and skipped", async () => {
        resolveSendable.mockResolvedValue(null);

        await RssTimer();

        expect(send).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalledWith(
            expect.stringContaining("not found or not sendable"),
        );
    });
});
