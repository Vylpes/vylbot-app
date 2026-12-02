import EmbedColours from "../../src/constants/EmbedColours";
import RssFeed from "../../src/database/entities/RssFeed";
import RssFeedHelper, { RSS_LIST_PAGE_SIZE } from "../../src/helpers/RssFeedHelper";

describe("GenerateListPage", () => {
    test("EXPECT page size to be 5", () => {
        expect(RSS_LIST_PAGE_SIZE).toBe(5);
    });

    test("EXPECT null when there are no feeds", () => {
        expect(RssFeedHelper.GenerateListPage([], 0)).toBeNull();
    });

    test("EXPECT feeds to be sorted by id and formatted with channel + url", () => {
        const feedB = new RssFeed("g", "https://b.example/feed.xml", "chan-b");
        feedB.FeedId = "BBBBB";
        const feedA = new RssFeed("g", "https://a.example/feed.xml", "chan-a");
        feedA.FeedId = "AAAAA";
        feedA.Disabled = true;

        const page = RssFeedHelper.GenerateListPage([ feedB, feedA ], 0);

        expect(page).not.toBeNull();
        expect(page!.embed.toJSON()).toEqual({
            color: EmbedColours.Ok,
            title: "RSS Feeds",
            description: "**AAAAA [disabled]:** <#chan-a>\nhttps://a.example/feed.xml\n\n**BBBBB:** <#chan-b>\nhttps://b.example/feed.xml",
            footer: { text: "2 feeds · Page 1 of 1" },
        });
    });

    test("EXPECT only five feeds per page", () => {
        const feeds = Array.from({ length: 6 }, (_, index) => {
            const id = String(index + 1).padStart(5, "0");
            const feed = new RssFeed("g", `https://example.com/${id}`, `c-${id}`);
            feed.FeedId = id;
            return feed;
        });

        const page0 = RssFeedHelper.GenerateListPage(feeds, 0)!;
        const page1 = RssFeedHelper.GenerateListPage(feeds, 1)!;

        expect(page0.embed.toJSON().description!.split("\n\n")).toHaveLength(5);
        expect(page0.embed.toJSON().footer).toEqual({ text: "6 feeds · Page 1 of 2" });
        expect(page1.embed.toJSON().description!.split("\n\n")).toHaveLength(1);
        expect(page1.embed.toJSON().footer).toEqual({ text: "6 feeds · Page 2 of 2" });
        expect(RssFeedHelper.GenerateListPage(feeds, 2)).toBeNull();
    });
});
