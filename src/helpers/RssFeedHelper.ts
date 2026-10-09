import Parser from "rss-parser";

export type RssFeed = Parser.Output<Record<string, unknown>>;
export type RssFeedItem = Parser.Item;

const DEFAULT_FETCH_TIMEOUT_MS = 10_000;

export default class RssFeedHelper {
    public static async FetchFeed(url: string): Promise<RssFeed> {
        if (!RssFeedHelper.IsValidUrl(url)) {
            throw new Error("Invalid RSS feed URL");
        }

        try {
            const parser = new Parser({ timeout: DEFAULT_FETCH_TIMEOUT_MS });
            return await parser.parseURL(url);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(`Failed to fetch or parse RSS feed: ${message}`);
        }
    }

    public static GetNewItems(feed: RssFeed, lastGuid?: string | null): RssFeedItem[] {
        if (!lastGuid) {
            return [];
        }

        const newItems: RssFeedItem[] = [];

        for (const item of feed.items) {
            const itemGuid = RssFeedHelper.GetItemGuid(item);

            if (itemGuid === lastGuid) {
                break;
            }

            newItems.push(item);
        }

        // Feed items are typically newest-first; return oldest-first for posting order
        return newItems.reverse();
    }

    public static GetItemGuid(item: RssFeedItem): string | undefined {
        return item.guid || item.link;
    }

    private static IsValidUrl(url: string): boolean {
        if (!url || typeof url !== "string") {
            return false;
        }

        try {
            const parsed = new URL(url);
            return parsed.protocol === "http:" || parsed.protocol === "https:";
        } catch {
            return false;
        }
    }
}
