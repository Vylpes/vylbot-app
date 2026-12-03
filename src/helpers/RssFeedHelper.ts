import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import dns, { LookupAddress } from "dns";
import { BlockList, isIP } from "net";
import Parser from "rss-parser";
import EmbedColours from "../constants/EmbedColours";
import RssFeedEntity from "../database/entities/RssFeed";

export type RssFeed = Parser.Output<Record<string, unknown>>;
export interface RssMediaElement {
    $?: {
        url?: string;
        medium?: string;
        type?: string;
    };
}

export type RssFeedItem = Parser.Item & {
    mediaContent?: RssMediaElement[];
    mediaThumbnail?: RssMediaElement[];
    "content:encoded"?: string;
};

const DEFAULT_FETCH_TIMEOUT_MS = 10_000;
const DEFAULT_ROTATED_LAST_GUID_CAP = 10;
export const RSS_LIST_PAGE_SIZE = 5;
export const RSS_FETCH_RETRY_COUNT = 1;
export const RSS_MAX_FAILED_ATTEMPTS = 5;
export const RSS_MAX_URL_LENGTH = 2048;

const blockedAddresses = new BlockList();

// IPv4 private, loopback, link-local, CGNAT, benchmarking, multicast and reserved ranges
blockedAddresses.addSubnet("0.0.0.0", 8, "ipv4");
blockedAddresses.addSubnet("10.0.0.0", 8, "ipv4");
blockedAddresses.addSubnet("100.64.0.0", 10, "ipv4");
blockedAddresses.addSubnet("127.0.0.0", 8, "ipv4");
blockedAddresses.addSubnet("169.254.0.0", 16, "ipv4");
blockedAddresses.addSubnet("172.16.0.0", 12, "ipv4");
blockedAddresses.addSubnet("192.0.0.0", 24, "ipv4");
blockedAddresses.addSubnet("192.168.0.0", 16, "ipv4");
blockedAddresses.addSubnet("198.18.0.0", 15, "ipv4");
blockedAddresses.addSubnet("224.0.0.0", 4, "ipv4");
blockedAddresses.addSubnet("240.0.0.0", 4, "ipv4");

// IPv6 unspecified, loopback, unique-local, link-local and multicast ranges
blockedAddresses.addAddress("::", "ipv6");
blockedAddresses.addAddress("::1", "ipv6");
blockedAddresses.addSubnet("fc00::", 7, "ipv6");
blockedAddresses.addSubnet("fe80::", 10, "ipv6");
blockedAddresses.addSubnet("ff00::", 8, "ipv6");

export default class RssFeedHelper {
    public static async FetchFeed(url: string): Promise<RssFeed> {
        if (!RssFeedHelper.IsValidUrl(url)) {
            throw new Error("Invalid RSS feed URL");
        }

        if (!RssFeedHelper.IsAllowedHost(url)) {
            throw new Error("RSS feed URL points to a private or internal address");
        }

        try {
            const parser = new Parser<Record<string, unknown>, Record<string, unknown>>({
                timeout: DEFAULT_FETCH_TIMEOUT_MS,
                customFields: {
                    item: [
                        [ "media:content", "mediaContent", { keepArray: true } ],
                        [ "media:thumbnail", "mediaThumbnail", { keepArray: true } ],
                    ],
                },
                // Every hop (including redirects) resolves through the guarded lookup,
                // so hostnames pointing at internal addresses are refused at connect time.
                requestOptions: { lookup: RssFeedHelper.PublicOnlyLookup },
            });

            // rss-parser follows redirects by calling this.parseURL, so wrapping it lets
            // us reject redirects to IP-literal internal hosts (which skip DNS lookup).
            const parseURL = parser.parseURL.bind(parser);
            parser.parseURL = ((target: string, ...rest: unknown[]) => {
                if (!RssFeedHelper.IsAllowedHost(target)) {
                    return Promise.reject(new Error("RSS feed URL points to a private or internal address"));
                }

                return (parseURL as (...args: unknown[]) => Promise<RssFeed>)(target, ...rest);
            }) as typeof parser.parseURL;

            return await parser.parseURL(url);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(`Failed to fetch or parse RSS feed: ${message}`);
        }
    }

    /**
     * Fetches a feed, retrying once on failure before giving up.
     * A "failed attempt" for monitoring should only be counted after this returns an error.
     */
    public static async FetchFeedWithRetry(
        url: string,
        retries: number = RSS_FETCH_RETRY_COUNT,
    ): Promise<RssFeed> {
        let lastError: unknown;

        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                if (attempt > 0) {
                    console.log(`RSS: retrying fetch for ${url} (attempt ${attempt + 1})`);
                }

                return await RssFeedHelper.FetchFeed(url);
            } catch (error) {
                lastError = error;
                const message = error instanceof Error ? error.message : String(error);
                console.error(`RSS: fetch failed for ${url}: ${message}`);
            }
        }

        throw lastError instanceof Error
            ? lastError
            : new Error(`Failed to fetch or parse RSS feed: ${String(lastError)}`);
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

        const imageUrl = RssFeedHelper.GetItemImageUrl(item);

        if (imageUrl) {
            embed.setImage(imageUrl);
        }

        return embed;
    }

    /**
     * Returns the first valid (http/https, <= 2048 chars) image URL for an item, checking
     * an image enclosure, then media:content, then media:thumbnail, then the first <img>
     * in the item's HTML content. Returns undefined when there is none.
     */
    public static GetItemImageUrl(item: RssFeedItem): string | undefined {
        const candidates: (string | undefined)[] = [];

        if (item.enclosure && typeof item.enclosure.type === "string"
            && item.enclosure.type.toLowerCase().startsWith("image/")) {
            candidates.push(item.enclosure.url);
        }

        for (const media of RssFeedHelper.AsArray(item.mediaContent)) {
            const attributes = media?.$;
            const medium = attributes?.medium?.toLowerCase();
            const type = attributes?.type?.toLowerCase();

            const isImage = medium
                ? medium === "image"
                : !type || type.startsWith("image/");

            if (isImage) {
                candidates.push(attributes?.url);
            }
        }

        for (const media of RssFeedHelper.AsArray(item.mediaThumbnail)) {
            candidates.push(media?.$?.url);
        }

        for (const html of [ item["content:encoded"], item.content ]) {
            if (typeof html !== "string") {
                continue;
            }

            const match = html.match(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);

            if (match) {
                // Attribute values in HTML escape "&" as "&amp;"
                candidates.push((match[1] ?? match[2] ?? match[3]).replace(/&amp;/gi, "&"));
            }
        }

        return candidates
            .map(candidate => typeof candidate === "string" ? candidate.trim() : candidate)
            .find((candidate): candidate is string => !!candidate && RssFeedHelper.IsValidUrl(candidate));
    }

    private static AsArray<T>(value: T | T[] | undefined): T[] {
        if (value === undefined || value === null) {
            return [];
        }

        return Array.isArray(value) ? value : [ value ];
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


    public static GenerateListPage(feeds: RssFeedEntity[], page: number): { embed: EmbedBuilder, row: ActionRowBuilder<ButtonBuilder> } | null {
        const sorted = [ ...feeds ].sort((a, b) => a.FeedId.localeCompare(b.FeedId));
        const totalPages = Math.ceil(sorted.length / RSS_LIST_PAGE_SIZE);

        if (sorted.length === 0 || page < 0 || page >= totalPages) {
            return null;
        }

        const pageFeeds = sorted.slice(page * RSS_LIST_PAGE_SIZE, (page + 1) * RSS_LIST_PAGE_SIZE);
        const description = pageFeeds
            .map(feed => {
                const status = feed.Disabled ? " [disabled]" : "";
                return `**${feed.FeedId}${status}:** <#${feed.ChannelId}>\n${feed.FeedUrl}`;
            })
            .join("\n\n");

        const embed = new EmbedBuilder()
            .setColor(EmbedColours.Ok)
            .setTitle("RSS Feeds")
            .setDescription(description)
            .setFooter({ text: `${sorted.length} feed${sorted.length === 1 ? "" : "s"} · Page ${page + 1} of ${totalPages}` });

        const row = new ActionRowBuilder<ButtonBuilder>()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId(`rss list ${page - 1}`)
                    .setLabel("Previous")
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(page === 0),
                new ButtonBuilder()
                    .setCustomId(`rss list ${page + 1}`)
                    .setLabel("Next")
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(page + 1 >= totalPages));

        return { embed, row };
    }

    /**
     * Identity used to track the last posted item: guid, then link, then
     * title + date as a fallback for feeds that provide neither.
     */
    public static GetItemGuid(item: RssFeedItem): string | undefined {
        if (item.guid || item.link) {
            return item.guid || item.link;
        }

        if (item.title) {
            const date = item.isoDate || item.pubDate;
            return date ? `${item.title}|${date}` : item.title;
        }

        return undefined;
    }

    /**
     * Returns false when the given IP address is private, loopback, link-local
     * or otherwise not publicly routable.
     */
    public static IsPublicAddress(address: string): boolean {
        const family = isIP(address);

        if (family === 4) {
            return !blockedAddresses.check(address, "ipv4");
        }

        if (family === 6) {
            const mapped = address.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);

            if (mapped) {
                return RssFeedHelper.IsPublicAddress(mapped[1]);
            }

            return !blockedAddresses.check(address, "ipv6");
        }

        return false;
    }

    /**
     * Rejects URLs whose host is an internal IP literal or a well-known local hostname.
     * Hostnames are otherwise checked at connection time by PublicOnlyLookup.
     */
    public static IsAllowedHost(url: string): boolean {
        let hostname: string;

        try {
            hostname = new URL(url).hostname.toLowerCase();
        } catch {
            return false;
        }

        if (hostname.startsWith("[") && hostname.endsWith("]")) {
            hostname = hostname.slice(1, -1);
        }

        if (hostname === "localhost" || hostname.endsWith(".localhost")) {
            return false;
        }

        if (isIP(hostname)) {
            return RssFeedHelper.IsPublicAddress(hostname);
        }

        return true;
    }

    /**
     * A drop-in replacement for dns.lookup that fails when a hostname resolves
     * to a private or internal address.
     */
    public static PublicOnlyLookup(
        hostname: string,
        options: dns.LookupOptions,
        callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
    ): void {
        dns.lookup(hostname, { ...options, all: true }, (err, addresses: LookupAddress[]) => {
            if (err) {
                callback(err, options.all ? [] : "");
                return;
            }

            const blocked = addresses.find(entry => !RssFeedHelper.IsPublicAddress(entry.address));

            if (blocked || addresses.length === 0) {
                const error: NodeJS.ErrnoException = new Error(
                    `RSS feed host ${hostname} resolves to a private or internal address`,
                );
                error.code = "EADDRNOTAVAIL";
                callback(error, options.all ? [] : "");
                return;
            }

            if (options.all) {
                callback(null, addresses);
            } else {
                callback(null, addresses[0].address, addresses[0].family);
            }
        });
    }

    private static IsValidUrl(url: string): boolean {
        if (!url || typeof url !== "string") {
            return false;
        }

        try {
            const parsed = new URL(url);
            return (parsed.protocol === "http:" || parsed.protocol === "https:")
                && url.length <= RSS_MAX_URL_LENGTH;
        } catch {
            return false;
        }
    }
}
