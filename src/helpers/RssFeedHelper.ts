import { EmbedBuilder } from "discord.js";
import Parser from "rss-parser";
import EmbedColours from "../constants/EmbedColours";

export type RssFeed = Parser.Output<Record<string, unknown>>;
export type RssFeedItem = Parser.Item;

const DEFAULT_FETCH_TIMEOUT_MS = 10_000;
const DEFAULT_ROTATED_LAST_GUID_CAP = 10;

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

    public static BuildItemEmbed(feedTitle: string | undefined, item: RssFeedItem): EmbedBuilder {
        const embed = new EmbedBuilder()
            .setColor(EmbedColours.Ok)
            .setTitle(item.title ? item.title.slice(0, 256) : "New RSS item");

        if (feedTitle) {
            embed.setAuthor({ name: feedTitle.slice(0, 256) });
        }

        if (item.link) {
            embed.setURL(item.link);
        }

        const description = item.contentSnippet || item.content || item.summary;

        if (description) {
            embed.setDescription(String(description).slice(0, 4000));
        }

        if (item.isoDate || item.pubDate) {
            const parsedDate = item.isoDate ? new Date(item.isoDate) : new Date(item.pubDate!);

            if (!Number.isNaN(parsedDate.getTime())) {
                embed.setTimestamp(parsedDate);
            }
        }

        return embed;
    }

    /**
     * Returns items newer than lastGuid (oldest-first).
     * When lastGuid is set but missing from the feed (retention/rotation),
     * at most `rotatedLastGuidCap` newest items are returned to avoid flooding.
     * First poll (missing/empty lastGuid) still returns [].
     */
    public static GetNewItems(
        feed: RssFeed,
        lastGuid?: string | null,
        rotatedLastGuidCap: number = DEFAULT_ROTATED_LAST_GUID_CAP,
    ): RssFeedItem[] {
        if (!lastGuid) {
            return [];
        }

        const newItems: RssFeedItem[] = [];
        let foundLastGuid = false;

        for (const item of feed.items) {
            const itemGuid = RssFeedHelper.GetItemGuid(item);

            if (itemGuid === lastGuid) {
                foundLastGuid = true;
                break;
            }

            newItems.push(item);
        }

        // Feed items are typically newest-first; return oldest-first for posting order
        if (!foundLastGuid) {
            const capped = newItems.slice(0, Math.max(0, rotatedLastGuidCap));
            return capped.reverse();
        }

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
