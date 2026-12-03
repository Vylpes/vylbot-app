import dns from "dns";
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

        test("EXPECT parser to be created with a 10 second timeout, media fields and guarded lookup", () => {
            expect(MockParser).toHaveBeenCalledWith({
                timeout: 10_000,
                customFields: {
                    item: [
                        [ "media:content", "mediaContent", { keepArray: true } ],
                        [ "media:thumbnail", "mediaThumbnail", { keepArray: true } ],
                    ],
                },
                requestOptions: { lookup: RssFeedHelper.PublicOnlyLookup },
            });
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
            expect(MockParser).toHaveBeenCalledWith(expect.objectContaining({ timeout: 10_000 }));
        });
    });

    describe("GIVEN a URL pointing at an internal address", () => {
        test.each([
            ["http://localhost/feed.xml"],
            ["http://127.0.0.1/feed.xml"],
            ["http://10.0.0.5/feed.xml"],
            ["http://172.16.1.1/feed.xml"],
            ["http://192.168.1.4:222/feed.xml"],
            ["http://169.254.169.254/latest/meta-data"],
            ["http://[::1]/feed.xml"],
            ["http://[fe80::1]/feed.xml"],
            ["http://[::ffff:127.0.0.1]/feed.xml"],
        ])("EXPECT FetchFeed('%s') to be rejected without fetching", async (url) => {
            await expect(RssFeedHelper.FetchFeed(url)).rejects.toThrow("private or internal address");
            expect(parseURLMock).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN the feed redirects to an internal address", () => {
        test("EXPECT the redirect to be rejected", async () => {
            // Simulate rss-parser following a redirect by calling this.parseURL again
            let instance: { parseURL: (url: string) => Promise<RssFeed> };
            const originalParseURL = jest.fn(() => instance.parseURL("http://127.0.0.1/admin"));
            MockParser.mockImplementation(() => {
                instance = { parseURL: originalParseURL };
                return instance as unknown as Parser;
            });

            await expect(RssFeedHelper.FetchFeed("https://example.com/feed.xml"))
                .rejects.toThrow("private or internal address");
        });
    });

    describe("GIVEN a URL longer than the maximum length", () => {
        test("EXPECT the URL to be rejected as invalid", async () => {
            const url = `https://example.com/${"a".repeat(2048)}`;

            await expect(RssFeedHelper.FetchFeed(url)).rejects.toThrow("Invalid RSS feed URL");
            expect(parseURLMock).not.toHaveBeenCalled();
        });
    });
});

describe("IsPublicAddress", () => {
    test.each([
        ["8.8.8.8", true],
        ["93.184.216.34", true],
        ["2606:4700::1111", true],
        ["127.0.0.1", false],
        ["10.1.2.3", false],
        ["100.64.0.1", false],
        ["172.31.255.255", false],
        ["192.168.0.1", false],
        ["169.254.169.254", false],
        ["0.0.0.0", false],
        ["224.0.0.1", false],
        ["::", false],
        ["::1", false],
        ["fd00::1", false],
        ["fe80::1", false],
        ["::ffff:10.0.0.1", false],
        ["::ffff:8.8.8.8", true],
        ["not-an-ip", false],
    ])("EXPECT IsPublicAddress('%s') to be %s", (address, expected) => {
        expect(RssFeedHelper.IsPublicAddress(address)).toBe(expected);
    });
});

describe("PublicOnlyLookup", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    function mockLookup(addresses: Array<{ address: string, family: number }>) {
        jest.spyOn(dns, "lookup").mockImplementation(((_host: string, _opts: unknown, cb: (err: null, a: unknown) => void) => {
            cb(null, addresses);
        }) as unknown as typeof dns.lookup);
    }

    test("EXPECT a public address to be passed through", (done) => {
        mockLookup([ { address: "93.184.216.34", family: 4 } ]);

        RssFeedHelper.PublicOnlyLookup("example.com", {}, (err, address, family) => {
            expect(err).toBeNull();
            expect(address).toBe("93.184.216.34");
            expect(family).toBe(4);
            done();
        });
    });

    test("EXPECT all addresses to be returned when requested", (done) => {
        const addresses = [ { address: "93.184.216.34", family: 4 } ];
        mockLookup(addresses);

        RssFeedHelper.PublicOnlyLookup("example.com", { all: true }, (err, address) => {
            expect(err).toBeNull();
            expect(address).toEqual(addresses);
            done();
        });
    });

    test("EXPECT a hostname resolving to a private address to be refused", (done) => {
        mockLookup([ { address: "93.184.216.34", family: 4 }, { address: "10.0.0.1", family: 4 } ]);

        RssFeedHelper.PublicOnlyLookup("internal.example.com", {}, (err) => {
            expect(err?.message).toContain("private or internal address");
            done();
        });
    });

    test("EXPECT DNS errors to be passed through", (done) => {
        const error = new Error("ENOTFOUND");
        jest.spyOn(dns, "lookup").mockImplementation(((_host: string, _opts: unknown, cb: (err: Error) => void) => {
            cb(error);
        }) as unknown as typeof dns.lookup);

        RssFeedHelper.PublicOnlyLookup("missing.example.com", {}, (err) => {
            expect(err).toBe(error);
            done();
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

    test("EXPECT title and date to be used when guid and link are missing", () => {
        const item: RssFeedItem = { title: "Post", isoDate: "2026-01-01T00:00:00.000Z" };

        expect(RssFeedHelper.GetItemGuid(item)).toBe("Post|2026-01-01T00:00:00.000Z");
    });

    test("EXPECT title alone to be used when there is no date", () => {
        expect(RssFeedHelper.GetItemGuid({ title: "Post" })).toBe("Post");
    });

    test("EXPECT undefined when the item has no identifying fields", () => {
        expect(RssFeedHelper.GetItemGuid({ contentSnippet: "Body" })).toBeUndefined();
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

describe("BuildItemEmbed edge cases", () => {
    test("EXPECT content to be used when contentSnippet is missing", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, { content: "<p>Content</p>" });

        expect(embed.data.description).toBe("<p>Content</p>");
    });

    test("EXPECT summary to be used when contentSnippet and content are missing", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, { summary: "Summary" } as RssFeedItem);

        expect(embed.data.description).toBe("Summary");
    });

    test("EXPECT no description when the item has no body", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, { title: "Title only" });

        expect(embed.data.description).toBeUndefined();
    });

    test("EXPECT no author or url when feed title and link are missing", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, { title: "Title" });

        expect(embed.data.author).toBeUndefined();
        expect(embed.data.url).toBeUndefined();
    });

    test("EXPECT title and author to be truncated to 256 characters", () => {
        const embed = RssFeedHelper.BuildItemEmbed("F".repeat(300), { title: "T".repeat(300) });

        expect(embed.data.title).toHaveLength(256);
        expect(embed.data.author!.name).toHaveLength(256);
    });

    test("EXPECT description to be truncated to 4000 characters", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, { contentSnippet: "D".repeat(5000) });

        expect(embed.data.description).toHaveLength(4000);
    });

    test("EXPECT isoDate to be used as the timestamp", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, {
            isoDate: "2026-01-02T03:04:05.000Z",
            pubDate: "Mon, 01 Jan 2024 00:00:00 GMT",
        });

        expect(embed.data.timestamp).toBe("2026-01-02T03:04:05.000Z");
    });

    test("EXPECT pubDate to be used when isoDate is missing", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, { pubDate: "Mon, 01 Jan 2024 00:00:00 GMT" });

        expect(embed.data.timestamp).toBe("2024-01-01T00:00:00.000Z");
    });

    test("EXPECT no timestamp when the date cannot be parsed", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, { pubDate: "not a date" });

        expect(embed.data.timestamp).toBeUndefined();
    });
});

describe("FetchFeed non-Error failures", () => {
    afterEach(() => {
        jest.clearAllMocks();
    });

    test("EXPECT a non-Error rejection to be stringified into the error message", async () => {
        MockParser.mockImplementation(() => ({
            parseURL: jest.fn().mockRejectedValue("socket hang up"),
        } as unknown as Parser));

        await expect(RssFeedHelper.FetchFeed("https://example.com/feed.xml"))
            .rejects.toThrow("Failed to fetch or parse RSS feed: socket hang up");
    });
});

describe("FetchFeedWithRetry with retries disabled", () => {
    beforeEach(() => {
        jest.spyOn(console, "error").mockImplementation(() => undefined);
        jest.spyOn(console, "log").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("EXPECT a single attempt when retries is 0", async () => {
        const fetchFeed = jest.spyOn(RssFeedHelper, "FetchFeed").mockRejectedValue(new Error("Status code 500"));

        await expect(RssFeedHelper.FetchFeedWithRetry("https://example.com/feed.xml", 0))
            .rejects.toThrow("Status code 500");
        expect(fetchFeed).toHaveBeenCalledTimes(1);
    });

    test("EXPECT a non-Error failure to be wrapped in an Error", async () => {
        jest.spyOn(RssFeedHelper, "FetchFeed").mockRejectedValue("boom");

        await expect(RssFeedHelper.FetchFeedWithRetry("https://example.com/feed.xml", 0))
            .rejects.toThrow("Failed to fetch or parse RSS feed: boom");
    });
});

describe("GetItemImageUrl", () => {
    const enclosureImage = { url: "https://example.com/enclosure.jpg", type: "image/jpeg" };
    const mediaContent = [ { $: { url: "https://example.com/content.jpg", medium: "image" } } ];
    const mediaThumbnail = [ { $: { url: "https://example.com/thumb.jpg" } } ];
    const htmlImage = "<p>Hello</p><img alt=\"x\" src=\"https://example.com/html.jpg\"><img src=\"https://example.com/second.jpg\">";

    test("EXPECT the enclosure URL when the enclosure is an image", () => {
        expect(RssFeedHelper.GetItemImageUrl({ enclosure: enclosureImage })).toBe("https://example.com/enclosure.jpg");
    });

    test("EXPECT undefined when the only enclosure is not an image", () => {
        expect(RssFeedHelper.GetItemImageUrl({
            enclosure: { url: "https://example.com/ep1.mp3", type: "audio/mpeg" },
        })).toBeUndefined();
    });

    test("EXPECT undefined when the enclosure has no type", () => {
        expect(RssFeedHelper.GetItemImageUrl({
            enclosure: { url: "https://example.com/file" },
        })).toBeUndefined();
    });

    test("EXPECT the media:content URL when there is no image enclosure", () => {
        expect(RssFeedHelper.GetItemImageUrl({
            enclosure: { url: "https://example.com/ep1.mp3", type: "audio/mpeg" },
            mediaContent,
            mediaThumbnail,
        })).toBe("https://example.com/content.jpg");
    });

    test.each([
        [ { url: "https://example.com/a.jpg", type: "image/png" }, "https://example.com/a.jpg" ],
        [ { url: "https://example.com/a.jpg" }, "https://example.com/a.jpg" ],
        [ { url: "https://example.com/a.mp4", medium: "video" }, undefined ],
        [ { url: "https://example.com/a.mp4", type: "video/mp4" }, undefined ],
    ])("EXPECT media:content %o to give %s", (attributes, expected) => {
        expect(RssFeedHelper.GetItemImageUrl({ mediaContent: [ { $: attributes } ] })).toBe(expected);
    });

    test("EXPECT the first image media:content to be used when there are several", () => {
        expect(RssFeedHelper.GetItemImageUrl({
            mediaContent: [
                { $: { url: "https://example.com/video.mp4", medium: "video" } },
                { $: { url: "https://example.com/first.jpg", medium: "image" } },
                { $: { url: "https://example.com/second.jpg", medium: "image" } },
            ],
        })).toBe("https://example.com/first.jpg");
    });

    test("EXPECT the media:thumbnail URL when there is no media:content", () => {
        expect(RssFeedHelper.GetItemImageUrl({ mediaThumbnail, content: htmlImage }))
            .toBe("https://example.com/thumb.jpg");
    });

    test("EXPECT the src of the first <img> when it is the only image", () => {
        expect(RssFeedHelper.GetItemImageUrl({ content: htmlImage })).toBe("https://example.com/html.jpg");
    });

    test("EXPECT content:encoded to be searched for an <img>", () => {
        expect(RssFeedHelper.GetItemImageUrl({
            "content:encoded": "<img src='https://example.com/encoded.jpg?a=1&amp;b=2' />",
        })).toBe("https://example.com/encoded.jpg?a=1&b=2");
    });

    test("EXPECT the highest priority source to be used when several are present", () => {
        expect(RssFeedHelper.GetItemImageUrl({
            enclosure: enclosureImage,
            mediaContent,
            mediaThumbnail,
            content: htmlImage,
        })).toBe("https://example.com/enclosure.jpg");
    });

    test("EXPECT undefined when the item has no image", () => {
        expect(RssFeedHelper.GetItemImageUrl({ title: "No image", content: "<p>Text</p>" })).toBeUndefined();
    });

    test.each([
        [ "relative", "/images/e.jpg" ],
        [ "protocol-relative", "//example.com/e.jpg" ],
        [ "ftp", "ftp://example.com/e.jpg" ],
        [ "javascript", "javascript:alert(1)" ],
        [ "data", "data:image/png;base64,AAAA" ],
        [ "too long", `https://example.com/${"a".repeat(2048)}.jpg` ],
    ])("EXPECT a %s <img> URL to be skipped", (_, url) => {
        expect(RssFeedHelper.GetItemImageUrl({ content: `<img src="${url}">` })).toBeUndefined();
    });

    test("EXPECT an invalid source to be skipped and the next source used", () => {
        expect(RssFeedHelper.GetItemImageUrl({
            enclosure: { url: "ftp://example.com/a.jpg", type: "image/jpeg" },
            mediaContent: [ { $: { url: "/relative.jpg", medium: "image" } } ],
            mediaThumbnail,
        })).toBe("https://example.com/thumb.jpg");
    });

    test("EXPECT a URL longer than 2048 characters to be skipped", () => {
        expect(RssFeedHelper.GetItemImageUrl({
            mediaThumbnail: [ { $: { url: `https://example.com/${"a".repeat(2048)}.jpg` } } ],
        })).toBeUndefined();
    });

    test("EXPECT media elements without attributes to be ignored", () => {
        expect(RssFeedHelper.GetItemImageUrl({ mediaContent: [ {} ], mediaThumbnail: [ {} ] })).toBeUndefined();
    });
});

describe("BuildItemEmbed images", () => {
    test("EXPECT the embed image to be set when the item has an image", () => {
        const embed = RssFeedHelper.BuildItemEmbed("Feed", {
            title: "Title",
            enclosure: { url: "https://example.com/a.jpg", type: "image/jpeg" },
        });

        expect(embed.data.image).toEqual({ url: "https://example.com/a.jpg" });
    });

    test("EXPECT no embed image and unchanged fields when the item has no image", () => {
        const embed = RssFeedHelper.BuildItemEmbed("Example Feed", {
            title: "Item title",
            link: "https://example.com/1",
            contentSnippet: "Body",
            isoDate: "2026-01-02T03:04:05.000Z",
        });

        expect(embed.data.image).toBeUndefined();
        expect(embed.data).toEqual(expect.objectContaining({
            title: "Item title",
            url: "https://example.com/1",
            description: "Body",
            author: expect.objectContaining({ name: "Example Feed" }),
            timestamp: "2026-01-02T03:04:05.000Z",
        }));
    });

    test("EXPECT the item to still be built when the only image URL is invalid", () => {
        const embed = RssFeedHelper.BuildItemEmbed(undefined, {
            title: "Title",
            content: "<img src=\"/images/e.jpg\">",
        });

        expect(embed.data.title).toBe("Title");
        expect(embed.data.image).toBeUndefined();
    });
});
