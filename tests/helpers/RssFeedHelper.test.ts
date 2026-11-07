import Parser from "rss-parser";
import RssFeedHelper, { RssFeed, RssFeedItem } from "../../src/helpers/RssFeedHelper";

jest.mock("rss-parser");

const MockParser = Parser as jest.MockedClass<typeof Parser>;

describe("FetchFeed", () => {
    let parseURLMock: jest.Mock;

    beforeEach(() => {
        parseURLMock = jest.fn();
        MockParser.mockImplementation(() => ({
            parseURL: parseURLMock,
        } as unknown as Parser));
    });

    afterEach(() => {
        jest.clearAllMocks();
    });

    describe("GIVEN a valid feed URL", () => {
        const feedUrl = "https://example.com/feed.xml";
        const mockFeed: RssFeed = {
            title: "Example Feed",
            items: [
                { title: "Item 1", guid: "guid-1", link: "https://example.com/1" },
            ],
        };

        let result: RssFeed;

        beforeEach(async () => {
            parseURLMock.mockResolvedValue(mockFeed);
            result = await RssFeedHelper.FetchFeed(feedUrl);
        });

        test("EXPECT parser to be created with a 10 second timeout", () => {
            expect(MockParser).toHaveBeenCalledWith({ timeout: 10_000 });
        });

        test("EXPECT parseURL to be called with the URL", () => {
            expect(parseURLMock).toHaveBeenCalledTimes(1);
            expect(parseURLMock).toHaveBeenCalledWith(feedUrl);
        });

        test("EXPECT the parsed feed to be returned", () => {
            expect(result).toEqual(mockFeed);
        });
    });

    describe("GIVEN an invalid URL", () => {
        test.each([
            [""],
            ["not-a-url"],
            ["ftp://example.com/feed.xml"],
            ["javascript:alert(1)"],
        ])("EXPECT FetchFeed('%s') to throw", async (url) => {
            await expect(RssFeedHelper.FetchFeed(url)).rejects.toThrow("Invalid RSS feed URL");
            expect(parseURLMock).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN the feed cannot be fetched or parsed", () => {
        test("EXPECT a descriptive error to be thrown", async () => {
            parseURLMock.mockRejectedValue(new Error("Status code 404"));

            await expect(RssFeedHelper.FetchFeed("https://example.com/missing.xml"))
                .rejects.toThrow("Failed to fetch or parse RSS feed: Status code 404");
        });
    });

    describe("GIVEN the remote does not respond within the timeout", () => {
        test("EXPECT a descriptive timeout error to be thrown", async () => {
            parseURLMock.mockRejectedValue(new Error("Request timed out after 10000ms"));

            await expect(RssFeedHelper.FetchFeed("https://example.com/slow.xml"))
                .rejects.toThrow("Failed to fetch or parse RSS feed: Request timed out after 10000ms");
            expect(MockParser).toHaveBeenCalledWith({ timeout: 10_000 });
        });
    });
});

describe("FetchFeedWithRetry", () => {
    let parseURLMock: jest.Mock;
    let consoleError: jest.SpyInstance;
    let consoleLog: jest.SpyInstance;

    beforeEach(() => {
        parseURLMock = jest.fn();
        MockParser.mockImplementation(() => ({
            parseURL: parseURLMock,
        } as unknown as Parser));
        consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
        consoleLog = jest.spyOn(console, "log").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("EXPECT success on the first attempt without retrying", async () => {
        const mockFeed: RssFeed = { title: "Example Feed", items: [] };
        parseURLMock.mockResolvedValue(mockFeed);

        const result = await RssFeedHelper.FetchFeedWithRetry("https://example.com/feed.xml");

        expect(result).toEqual(mockFeed);
        expect(parseURLMock).toHaveBeenCalledTimes(1);
        expect(consoleLog).not.toHaveBeenCalled();
    });

    test("EXPECT a single retry after the first failure", async () => {
        const mockFeed: RssFeed = { title: "Example Feed", items: [] };
        parseURLMock
            .mockRejectedValueOnce(new Error("Status code 500"))
            .mockResolvedValueOnce(mockFeed);

        const result = await RssFeedHelper.FetchFeedWithRetry("https://example.com/feed.xml");

        expect(result).toEqual(mockFeed);
        expect(parseURLMock).toHaveBeenCalledTimes(2);
        expect(consoleError).toHaveBeenCalledWith(
            expect.stringContaining("Status code 500"),
        );
        expect(consoleLog).toHaveBeenCalledWith(
            expect.stringContaining("retrying fetch"),
        );
    });

    test("EXPECT the error to be thrown after the initial attempt and one retry both fail", async () => {
        parseURLMock.mockRejectedValue(new Error("Status code 500"));

        await expect(RssFeedHelper.FetchFeedWithRetry("https://example.com/feed.xml"))
            .rejects.toThrow("Failed to fetch or parse RSS feed: Status code 500");
        expect(parseURLMock).toHaveBeenCalledTimes(2);
    });
});

describe("GetNewItems", () => {
    const feed: RssFeed = {
        title: "Example Feed",
        items: [
            { title: "Newest", guid: "guid-3", link: "https://example.com/3" },
            { title: "Middle", guid: "guid-2", link: "https://example.com/2" },
            { title: "Oldest", guid: "guid-1", link: "https://example.com/1" },
        ],
    };

    describe("GIVEN a lastGuid matching an item in the feed", () => {
        test("EXPECT only newer items to be returned oldest-first", () => {
            const result = RssFeedHelper.GetNewItems(feed, "guid-1");

            expect(result.map(item => item.guid)).toEqual([ "guid-2", "guid-3" ]);
        });

        test("EXPECT an empty array when lastGuid is the newest item", () => {
            const result = RssFeedHelper.GetNewItems(feed, "guid-3");

            expect(result).toEqual([]);
        });
    });

    describe("GIVEN no lastGuid", () => {
        test.each([
            [ undefined ],
            [ null ],
            [ "" ],
        ])("EXPECT GetNewItems with lastGuid %p to return an empty array", (lastGuid) => {
            const result = RssFeedHelper.GetNewItems(feed, lastGuid);

            expect(result).toEqual([]);
        });
    });

    describe("GIVEN a lastGuid that is not in the feed", () => {
        test("EXPECT newest items up to the default cap of 10, oldest-first", () => {
            const largeFeed: RssFeed = {
                title: "Large Feed",
                items: Array.from({ length: 15 }, (_, index) => {
                    const n = 15 - index;
                    return {
                        title: `Item ${n}`,
                        guid: `guid-${n}`,
                        link: `https://example.com/${n}`,
                    };
                }),
            };

            const result = RssFeedHelper.GetNewItems(largeFeed, "unknown-guid");

            expect(result).toHaveLength(10);
            expect(result.map(item => item.guid)).toEqual([
                "guid-6",
                "guid-7",
                "guid-8",
                "guid-9",
                "guid-10",
                "guid-11",
                "guid-12",
                "guid-13",
                "guid-14",
                "guid-15",
            ]);
        });

        test("EXPECT all items when the feed is smaller than the cap", () => {
            const result = RssFeedHelper.GetNewItems(feed, "unknown-guid");

            expect(result.map(item => item.guid)).toEqual([ "guid-1", "guid-2", "guid-3" ]);
        });

        test("EXPECT a custom rotatedLastGuidCap to be honoured", () => {
            const result = RssFeedHelper.GetNewItems(feed, "unknown-guid", 2);

            expect(result.map(item => item.guid)).toEqual([ "guid-2", "guid-3" ]);
        });
    });

    describe("GIVEN items without guid that use link as identity", () => {
        test("EXPECT link to be used when matching lastGuid", () => {
            const feedWithLinks: RssFeed = {
                title: "Link Feed",
                items: [
                    { title: "New", link: "https://example.com/new" },
                    { title: "Old", link: "https://example.com/old" },
                ],
            };

            const result = RssFeedHelper.GetNewItems(feedWithLinks, "https://example.com/old");

            expect(result).toHaveLength(1);
            expect(result[0].link).toBe("https://example.com/new");
        });
    });
});

describe("GetItemGuid", () => {
    test("EXPECT guid to be preferred over link", () => {
        const item: RssFeedItem = { guid: "guid-1", link: "https://example.com/1" };

        expect(RssFeedHelper.GetItemGuid(item)).toBe("guid-1");
    });

    test("EXPECT link to be used when guid is missing", () => {
        const item: RssFeedItem = { link: "https://example.com/1" };

        expect(RssFeedHelper.GetItemGuid(item)).toBe("https://example.com/1");
    });
});

describe("BuildItemEmbed", () => {
    test("EXPECT title, author, url and description to be set from the feed item", () => {
        const embed = RssFeedHelper.BuildItemEmbed("Example Feed", {
            title: "Item title",
            link: "https://example.com/1",
            contentSnippet: "Body",
            isoDate: "2026-01-02T03:04:05.000Z",
        });

        expect(embed.data).toEqual(
            expect.objectContaining({
                title: "Item title",
                url: "https://example.com/1",
                description: "Body",
                author: expect.objectContaining({ name: "Example Feed" }),
            }),
        );
    });

    test("EXPECT a fallback title when the item has no title", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, {});

        expect(embed.data.title).toBe("New RSS item");
    });
});
