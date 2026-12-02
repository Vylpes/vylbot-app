/**
 * Integration tests for the RSS feature.
 *
 * These exercise the real /rss command, RssFeedHelper (with the real rss-parser
 * parsing XML fixtures), the RssFeed entity and the RssTimer together. Only the
 * edges are faked: the network (parseURL serves fixture XML), the database
 * (an in-memory repository) and Discord (interaction/channel stubs).
 */
import { ChannelType, ChatInputCommandInteraction, Client, Collection } from "discord.js";
import Parser from "rss-parser";
import { CoreClient } from "../../src/client/client";
import Rss from "../../src/commands/rss";
import AppDataSource from "../../src/database/dataSources/appDataSource";
import RssFeed from "../../src/database/entities/RssFeed";
import ChannelHelper from "../../src/helpers/ChannelHelper";
import { RSS_MAX_FAILED_ATTEMPTS } from "../../src/helpers/RssFeedHelper";
import RssTimer from "../../src/timers/RssTimer";

const guildId = "guild-id";
const channelId = "channel-id";
const feedUrl = "https://example.com/feed.xml";

function rssXml(items: Array<{ guid: string; title: string }>): string {
    const itemXml = items.map(item => `
        <item>
            <title>${item.title}</title>
            <link>https://example.com/${item.guid}</link>
            <guid>${item.guid}</guid>
            <description>Body of ${item.title}</description>
            <pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate>
        </item>`).join("");

    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
    <channel>
        <title>Example Feed</title>
        <link>https://example.com</link>
        <description>An example feed</description>${itemXml}
    </channel>
</rss>`;
}

/** Minimal in-memory stand-in for a TypeORM repository. */
function createInMemoryRepository(store: RssFeed[]) {
    const matches = (entity: RssFeed, where: Record<string, unknown>) =>
        Object.entries(where).every(([ key, value ]) => (entity as unknown as Record<string, unknown>)[key] === value);

    return {
        find: jest.fn(async (options?: { where?: Record<string, unknown> }) =>
            store.filter(entity => matches(entity, options?.where ?? {}))),
        findOne: jest.fn(async (options: { where: Record<string, unknown> }) =>
            store.find(entity => matches(entity, options.where)) ?? null),
        save: jest.fn(async (entity: RssFeed) => {
            if (!store.includes(entity)) {
                store.push(entity);
            }

            return entity;
        }),
        remove: jest.fn(async (entity: RssFeed) => {
            store.splice(store.indexOf(entity), 1);

            return entity;
        }),
    };
}

function createInteraction(subcommand: string, options: { url?: string; id?: string } = {}): ChatInputCommandInteraction {
    return {
        isChatInputCommand: () => true,
        guildId,
        options: {
            getSubcommand: () => subcommand,
            getString: (name: string) => (name === "url" ? options.url : name === "id" ? options.id : null) ?? null,
            getChannel: () => ({ id: channelId, type: ChannelType.GuildText }),
        },
        reply: jest.fn().mockResolvedValue(undefined),
        deferReply: jest.fn().mockResolvedValue(undefined),
        editReply: jest.fn().mockResolvedValue(undefined),
    } as unknown as ChatInputCommandInteraction;
}

function sentTitles(send: jest.Mock): string[] {
    return send.mock.calls.map(call => call[0].embeds[0].data.title);
}

describe("RSS integration", () => {
    let store: RssFeed[];
    let responses: Record<string, string | Error>;
    let send: jest.Mock;

    beforeEach(() => {
        store = [];
        responses = {};
        send = jest.fn().mockResolvedValue(undefined);

        const repository = createInMemoryRepository(store);
        jest.spyOn(AppDataSource, "getRepository").mockReturnValue(repository as never);

        // Serve fixture XML through the real rss-parser instead of hitting the network.
        jest.spyOn(Parser.prototype, "parseURL").mockImplementation(async function (this: Parser, url: string) {
            const response = responses[url];

            if (response instanceof Error) {
                throw response;
            }

            if (response === undefined) {
                throw new Error("Status code 404");
            }

            return this.parseString(response);
        });

        const client = { channels: { cache: new Collection(), fetch: jest.fn() } } as unknown as Client;
        Object.defineProperty(CoreClient, "baseClient", { configurable: true, get: () => client });
        jest.spyOn(ChannelHelper, "ResolveSendable").mockResolvedValue({ id: channelId, send } as never);

        jest.spyOn(console, "log").mockImplementation(() => undefined);
        jest.spyOn(console, "error").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    async function addFeed(): Promise<RssFeed> {
        const interaction = createInteraction("add", { url: feedUrl });
        await new Rss().execute(interaction);

        expect(store).toHaveLength(1);
        return store[0];
    }

    test("EXPECT /rss add to subscribe at the latest item so existing items are not re-posted", async () => {
        responses[feedUrl] = rssXml([
            { guid: "item-2", title: "Item 2" },
            { guid: "item-1", title: "Item 1" },
        ]);

        const feed = await addFeed();

        expect(feed.GuildId).toBe(guildId);
        expect(feed.ChannelId).toBe(channelId);
        expect(feed.LastFetchedItemGuid).toBe("item-2");

        await RssTimer();

        expect(send).not.toHaveBeenCalled();
    });

    test("EXPECT the timer to post only new items, oldest-first, and remember the newest", async () => {
        responses[feedUrl] = rssXml([ { guid: "item-1", title: "Item 1" } ]);
        const feed = await addFeed();

        responses[feedUrl] = rssXml([
            { guid: "item-3", title: "Item 3" },
            { guid: "item-2", title: "Item 2" },
            { guid: "item-1", title: "Item 1" },
        ]);

        await RssTimer();

        expect(sentTitles(send)).toEqual([ "Item 2", "Item 3" ]);
        expect(send.mock.calls[0][0].embeds[0].data).toEqual(expect.objectContaining({
            url: "https://example.com/item-2",
            description: "Body of Item 2",
            author: expect.objectContaining({ name: "Example Feed" }),
            timestamp: "2024-01-01T00:00:00.000Z",
        }));
        expect(feed.LastFetchedItemGuid).toBe("item-3");

        send.mockClear();
        await RssTimer();

        expect(send).not.toHaveBeenCalled();
    });

    test("EXPECT /rss test to report the parsed title and item count without saving anything", async () => {
        responses[feedUrl] = rssXml([
            { guid: "item-2", title: "Item 2" },
            { guid: "item-1", title: "Item 1" },
        ]);

        const interaction = createInteraction("test", { url: feedUrl });
        await new Rss().execute(interaction);

        const embed = (interaction.editReply as jest.Mock).mock.calls[0][0].embeds[0].toJSON();
        expect(embed.title).toBe("RSS Feed Test Successful");
        expect(embed.description).toBe("Example Feed");
        expect(embed.fields).toEqual(expect.arrayContaining([ expect.objectContaining({ name: "Items", value: "2" }) ]));
        expect(store).toHaveLength(0);
    });

    test("EXPECT /rss add to reject a response that is not a valid feed", async () => {
        responses[feedUrl] = "<html><body>Not a feed</body></html>";

        const interaction = createInteraction("add", { url: feedUrl });
        await new Rss().execute(interaction);

        expect(interaction.editReply).toHaveBeenCalledWith(expect.stringContaining("Failed to fetch or parse RSS feed"));
        expect(store).toHaveLength(0);
    });

    test("EXPECT a disabled feed to be skipped by the timer until it is re-enabled", async () => {
        responses[feedUrl] = rssXml([ { guid: "item-1", title: "Item 1" } ]);
        const feed = await addFeed();

        await new Rss().execute(createInteraction("disable", { id: feed.FeedId.toLowerCase() }));
        expect(feed.Disabled).toBe(true);

        responses[feedUrl] = rssXml([
            { guid: "item-2", title: "Item 2" },
            { guid: "item-1", title: "Item 1" },
        ]);

        await RssTimer();
        expect(send).not.toHaveBeenCalled();

        await new Rss().execute(createInteraction("enable", { id: feed.FeedId }));
        expect(feed.Disabled).toBe(false);

        await RssTimer();
        expect(sentTitles(send)).toEqual([ "Item 2" ]);
    });

    test("EXPECT a feed to be auto-disabled after repeated failures and recover once re-enabled", async () => {
        responses[feedUrl] = rssXml([ { guid: "item-1", title: "Item 1" } ]);
        const feed = await addFeed();

        responses[feedUrl] = new Error("Status code 500");

        for (let i = 0; i < RSS_MAX_FAILED_ATTEMPTS; i++) {
            await RssTimer();
        }

        expect(feed.FailedAttempts).toBe(RSS_MAX_FAILED_ATTEMPTS);
        expect(feed.Disabled).toBe(true);
        expect(sentTitles(send)).toEqual(Array(RSS_MAX_FAILED_ATTEMPTS).fill("RSS Feed Error"));

        // Further runs skip the disabled feed entirely.
        send.mockClear();
        await RssTimer();
        expect(send).not.toHaveBeenCalled();

        responses[feedUrl] = rssXml([
            { guid: "item-2", title: "Item 2" },
            { guid: "item-1", title: "Item 1" },
        ]);
        await new Rss().execute(createInteraction("enable", { id: feed.FeedId }));
        expect(feed.FailedAttempts).toBe(0);

        await RssTimer();
        expect(sentTitles(send)).toEqual([ "Item 2" ]);
    });

    test("EXPECT /rss list and /rss remove to operate on the stored subscription", async () => {
        responses[feedUrl] = rssXml([ { guid: "item-1", title: "Item 1" } ]);
        const feed = await addFeed();

        const list = createInteraction("list");
        await new Rss().execute(list);

        const listEmbed = (list.reply as jest.Mock).mock.calls[0][0].embeds[0].toJSON();
        expect(listEmbed.description).toBe(`**${feed.FeedId}:** <#${channelId}>\n${feedUrl}`);

        const duplicate = createInteraction("add", { url: feedUrl });
        await new Rss().execute(duplicate);
        expect(duplicate.reply).toHaveBeenCalledWith("This feed is already added to that channel.");
        expect(store).toHaveLength(1);

        await new Rss().execute(createInteraction("remove", { id: feed.FeedId }));
        expect(store).toHaveLength(0);

        await RssTimer();
        expect(send).not.toHaveBeenCalled();
    });
});
