import { Client, Collection } from "discord.js";
import { CoreClient } from "../../src/client/client";
import EmbedColours from "../../src/constants/EmbedColours";
import RssFeed from "../../src/database/entities/RssFeed";
import ChannelHelper from "../../src/helpers/ChannelHelper";
import RssFeedHelper, { RSS_MAX_FAILED_ATTEMPTS } from "../../src/helpers/RssFeedHelper";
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
    let fetchAllEnabled: jest.SpyInstance;
    let fetchFeedWithRetry: jest.SpyInstance;
    let getNewItems: jest.SpyInstance;
    let buildItemEmbed: jest.SpyInstance;
    let resolveSendable: jest.SpyInstance;
    let save: jest.SpyInstance;
    let consoleError: jest.SpyInstance;
    let consoleLog: jest.SpyInstance;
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

        fetchAllEnabled = jest.spyOn(RssFeed, "FetchAllEnabled").mockResolvedValue([ createFeed() ]);
        fetchFeedWithRetry = jest.spyOn(RssFeedHelper, "FetchFeedWithRetry").mockResolvedValue({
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
        consoleLog = jest.spyOn(console, "log").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("EXPECT only enabled feeds to be fetched from the database", async () => {
        await RssTimer();

        expect(fetchAllEnabled).toHaveBeenCalledTimes(1);
        expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining("processing 1 enabled feed"));
    });

    test("EXPECT each feed URL to be fetched with retry and compared against lastFetchedItemGuid", async () => {
        await RssTimer();

        expect(fetchFeedWithRetry).toHaveBeenCalledWith(feedUrl);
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

    test("EXPECT FailedAttempts to be reset after a successful fetch", async () => {
        const feed = createFeed({ FailedAttempts: 3 });
        fetchAllEnabled.mockResolvedValue([ feed ]);
        getNewItems.mockReturnValue([]);

        await RssTimer();

        expect(feed.FailedAttempts).toBe(0);
        expect(save).toHaveBeenCalledTimes(1);
    });

    describe("GIVEN fetching the feed fails after retry", () => {
        beforeEach(() => {
            fetchFeedWithRetry.mockRejectedValue(new Error("Status code 500"));
        });

        test("EXPECT the error to be logged via console.error", async () => {
            await RssTimer();

            expect(consoleError).toHaveBeenCalledWith(
                expect.stringContaining("Status code 500"),
                expect.any(Error),
            );
        });

        test("EXPECT FailedAttempts to increment and an error embed to be sent", async () => {
            const feed = createFeed({ FailedAttempts: 1 });
            fetchAllEnabled.mockResolvedValue([ feed ]);

            await RssTimer();

            expect(feed.FailedAttempts).toBe(2);
            expect(feed.Disabled).toBe(false);
            expect(save).toHaveBeenCalled();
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
                    expect.objectContaining({
                        name: "Failed Attempts",
                        value: `2/${RSS_MAX_FAILED_ATTEMPTS}`,
                    }),
                ]),
            );
        });

        test("EXPECT the feed to be disabled after 5 consecutive failures", async () => {
            const feed = createFeed({ FailedAttempts: RSS_MAX_FAILED_ATTEMPTS - 1 });
            fetchAllEnabled.mockResolvedValue([ feed ]);

            await RssTimer();

            expect(feed.FailedAttempts).toBe(RSS_MAX_FAILED_ATTEMPTS);
            expect(feed.Disabled).toBe(true);
            expect(send.mock.calls[0][0].embeds[0].data.fields).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        name: "Status",
                        value: expect.stringContaining("automatically disabled"),
                    }),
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

    test("EXPECT no feeds to be fetched when none are enabled", async () => {
        fetchAllEnabled.mockResolvedValue([]);

        await RssTimer();

        expect(fetchFeedWithRetry).not.toHaveBeenCalled();
        expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining("processing 0 enabled feed"));
    });

    test("EXPECT a failing feed not to stop other feeds from being processed", async () => {
        const failing = createFeed({ FeedId: "FAIL1", FeedUrl: "https://bad.example/feed.xml" });
        const healthy = createFeed({ FeedId: "OKAY1" });
        fetchAllEnabled.mockResolvedValue([ failing, healthy ]);
        fetchFeedWithRetry.mockImplementation(async (url: string) => {
            if (url === "https://bad.example/feed.xml") {
                throw new Error("Status code 500");
            }

            return { title: "Example Feed", items: [] };
        });

        await RssTimer();

        expect(fetchFeedWithRetry).toHaveBeenCalledTimes(2);
        expect(failing.FailedAttempts).toBe(1);
        expect(healthy.FailedAttempts).toBe(0);
        // 1 error embed for the failing feed + 2 items for the healthy feed
        expect(send).toHaveBeenCalledTimes(3);
        expect(send.mock.calls[0][0].embeds[0].data.title).toBe("RSS Feed Error");
    });

    test("EXPECT items without a guid or link to be posted without updating lastFetchedItemGuid", async () => {
        const feed = createFeed();
        fetchAllEnabled.mockResolvedValue([ feed ]);
        getNewItems.mockReturnValue([ { contentSnippet: "No identity" } ]);

        await RssTimer();

        expect(send).toHaveBeenCalledTimes(1);
        expect(save).not.toHaveBeenCalled();
        expect(feed.LastFetchedItemGuid).toBe("guid-old");
    });

    describe("GIVEN a feed with no LastFetchedItemGuid (e.g. empty when subscribed)", () => {
        test("EXPECT the newest item to be recorded as the baseline without posting", async () => {
            const feed = createFeed({ LastFetchedItemGuid: undefined });
            fetchAllEnabled.mockResolvedValue([ feed ]);
            fetchFeedWithRetry.mockResolvedValue({
                title: "Example Feed",
                items: [
                    { title: "Newest", guid: "guid-new" },
                    { title: "Older", guid: "guid-older" },
                ],
            });

            await RssTimer();

            expect(getNewItems).not.toHaveBeenCalled();
            expect(send).not.toHaveBeenCalled();
            expect(feed.LastFetchedItemGuid).toBe("guid-new");
            expect(save).toHaveBeenCalledTimes(1);
        });

        test("EXPECT later items to be posted once the feed has been baselined", async () => {
            const feed = createFeed({ LastFetchedItemGuid: undefined });
            fetchAllEnabled.mockResolvedValue([ feed ]);
            getNewItems.mockRestore();
            fetchFeedWithRetry.mockResolvedValueOnce({ title: "Example Feed", items: [] });

            await RssTimer();

            expect(send).not.toHaveBeenCalled();
            expect(feed.LastFetchedItemGuid).toBeUndefined();

            fetchFeedWithRetry.mockResolvedValueOnce({
                title: "Example Feed",
                items: [ { title: "First post", guid: "guid-first" } ],
            });

            await RssTimer();

            expect(send).not.toHaveBeenCalled();
            expect(feed.LastFetchedItemGuid).toBe("guid-first");

            fetchFeedWithRetry.mockResolvedValueOnce({
                title: "Example Feed",
                items: [
                    { title: "Second post", guid: "guid-second" },
                    { title: "First post", guid: "guid-first" },
                ],
            });

            await RssTimer();

            expect(send).toHaveBeenCalledTimes(1);
            expect(send.mock.calls[0][0].embeds[0].data.title).toBe("Second post");
            expect(feed.LastFetchedItemGuid).toBe("guid-second");
        });

        test("EXPECT the failure counter to be reset when baselining a previously failing feed", async () => {
            const feed = createFeed({ LastFetchedItemGuid: undefined, FailedAttempts: 2 });
            fetchAllEnabled.mockResolvedValue([ feed ]);

            await RssTimer();

            expect(feed.FailedAttempts).toBe(0);
            expect(save).toHaveBeenCalledTimes(1);
        });
    });

    describe("GIVEN the previous run is still in progress", () => {
        test("EXPECT the overlapping tick to be skipped", async () => {
            let release: (value: RssFeed[]) => void = () => undefined;
            fetchAllEnabled.mockReturnValueOnce(new Promise<RssFeed[]>(resolve => { release = resolve; }));

            const first = RssTimer();
            await RssTimer();

            expect(fetchAllEnabled).toHaveBeenCalledTimes(1);
            expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining("still in progress"));

            release([]);
            await first;

            await RssTimer();
            expect(fetchAllEnabled).toHaveBeenCalledTimes(2);
        });
    });

    describe("GIVEN fetching enabled feeds from the database fails", () => {
        test("EXPECT the error to be logged rather than thrown", async () => {
            const error = new Error("DB down");
            fetchAllEnabled.mockRejectedValue(error);

            await expect(RssTimer()).resolves.toBeUndefined();
            expect(consoleError).toHaveBeenCalledWith("RSS: timer run failed", error);

            fetchAllEnabled.mockResolvedValue([]);
            await RssTimer();
            expect(fetchAllEnabled).toHaveBeenCalledTimes(2);
        });
    });

    test("EXPECT a send failure mid-batch to keep lastFetchedItemGuid at the last posted item", async () => {
        const feed = createFeed();
        fetchAllEnabled.mockResolvedValue([ feed ]);
        send
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error("Missing Permissions"))
            .mockResolvedValue(undefined);

        await RssTimer();

        expect(feed.LastFetchedItemGuid).toBe("guid-1");
        expect(feed.FailedAttempts).toBe(1);
        expect(consoleError).toHaveBeenCalledWith(
            expect.stringContaining("Missing Permissions"),
            expect.any(Error),
        );
    });

    describe("GIVEN a failure cannot be reported", () => {
        beforeEach(() => {
            fetchFeedWithRetry.mockRejectedValue(new Error("Status code 500"));
        });

        test("EXPECT a failure to persist failure state to be logged and the error embed still sent", async () => {
            save.mockRejectedValue(new Error("DB down"));

            await RssTimer();

            expect(consoleError).toHaveBeenCalledWith(
                expect.stringContaining("failed to persist failure state"),
                expect.any(Error),
            );
            expect(send).toHaveBeenCalledTimes(1);
        });

        test("EXPECT no error embed when the channel cannot be resolved", async () => {
            resolveSendable.mockResolvedValue(null);

            await RssTimer();

            expect(send).not.toHaveBeenCalled();
            expect(save).toHaveBeenCalled();
        });

        test("EXPECT a failure to send the error embed to be logged and swallowed", async () => {
            send.mockRejectedValue(new Error("Missing Access"));

            await expect(RssTimer()).resolves.toBeUndefined();

            expect(consoleError).toHaveBeenCalledWith(
                expect.stringContaining("failed to send error embed"),
                expect.any(Error),
            );
        });

        test("EXPECT a non-Error failure to be reported as a string", async () => {
            fetchFeedWithRetry.mockRejectedValue("boom");

            await RssTimer();

            expect(send.mock.calls[0][0].embeds[0].data.fields).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ name: "Error", value: "boom" }),
                ]),
            );
        });
    });
});
