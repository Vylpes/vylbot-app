import { ChannelType, ChatInputCommandInteraction, PermissionFlagsBits } from "discord.js";
import Rss from "../../src/commands/rss";
import EmbedColours from "../../src/constants/EmbedColours";
import RssFeed from "../../src/database/entities/RssFeed";
import RssFeedHelper from "../../src/helpers/RssFeedHelper";

const feedUrl = "https://example.com/feed.xml";
const guildId = "guild-id";
const channelId = "channel-id";
const feedId = "ABC12";

function createInteraction(options?: {
    isChatInputCommand?: boolean;
    guildId?: string | null;
    subcommand?: string;
    url?: string | null;
    id?: string | null;
    channel?: { id: string; type: ChannelType } | null;
}): ChatInputCommandInteraction {
    const isChatInputCommand = options?.isChatInputCommand ?? true;
    const resolvedGuildId = options && "guildId" in options ? options.guildId : guildId;
    const subcommand = options?.subcommand ?? "add";
    const url = options && "url" in options ? options.url : feedUrl;
    const id = options && "id" in options ? options.id : feedId;
    const channel = options && "channel" in options
        ? options.channel
        : { id: channelId, type: ChannelType.GuildText };

    return {
        isChatInputCommand: jest.fn().mockReturnValue(isChatInputCommand),
        guildId: resolvedGuildId,
        options: {
            getSubcommand: jest.fn().mockReturnValue(subcommand),
            getString: jest.fn().mockImplementation((name: string) => {
                if (name === "url") return url;
                if (name === "id") return id;
                return null;
            }),
            getChannel: jest.fn().mockImplementation((name: string) => name === "channel" ? channel : null)
        },
        reply: jest.fn().mockResolvedValue(undefined),
        deferReply: jest.fn().mockResolvedValue(undefined),
        editReply: jest.fn().mockResolvedValue(undefined)
    } as unknown as ChatInputCommandInteraction;
}

describe("constructor", () => {
    test("EXPECT CommandBuilder to define the moderator-only /rss add and remove commands", () => {
        const rss = new Rss();
        const json = rss.CommandBuilder.toJSON();

        expect(json.name).toBe("rss");
        expect(json.description).toBe("Manage RSS feed subscriptions");
        expect(json.default_member_permissions).toBe(PermissionFlagsBits.ModerateMembers.toString());
        expect(json.dm_permission).toBe(false);
        expect(json.options).toEqual([
            {
                type: 1,
                name: "add",
                description: "Subscribe a channel to an RSS feed",
                options: [
                    {
                        type: 3,
                        name: "url",
                        description: "The RSS feed URL",
                        required: true
                    },
                    {
                        channel_types: [
                            ChannelType.GuildText,
                            ChannelType.GuildAnnouncement
                        ],
                        name: "channel",
                        description: "The channel to send new items to",
                        required: true,
                        type: 7
                    }
                ]
            },
            {
                type: 1,
                name: "remove",
                description: "Unsubscribe from an RSS feed",
                options: [
                    {
                        type: 3,
                        name: "id",
                        description: "The feed ID to remove",
                        required: true
                    }
                ]
            }
        ]);
    });
});

describe("execute", () => {
    let fetchByUrlAndChannel: jest.SpyInstance;
    let fetchByFeedId: jest.SpyInstance;
    let fetchFeed: jest.SpyInstance;
    let save: jest.SpyInstance;
    let remove: jest.SpyInstance;

    beforeEach(() => {
        fetchByUrlAndChannel = jest.spyOn(RssFeed, "FetchByUrlAndChannel").mockResolvedValue(null);
        fetchByFeedId = jest.spyOn(RssFeed, "FetchByFeedId").mockResolvedValue(null);
        fetchFeed = jest.spyOn(RssFeedHelper, "FetchFeed").mockResolvedValue({
            title: "Example Feed",
            items: [
                { title: "Newest", guid: "guid-new", link: "https://example.com/new" },
                { title: "Older", guid: "guid-old", link: "https://example.com/old" }
            ]
        });
        save = jest.spyOn(RssFeed.prototype, "Save").mockResolvedValue(undefined);
        remove = jest.spyOn(RssFeed, "Remove").mockResolvedValue(undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe("GIVEN interaction is not a chat input command", () => {
        test("EXPECT nothing to happen", async () => {
            const rss = new Rss();
            const interaction = createInteraction({ isChatInputCommand: false });

            await rss.execute(interaction);

            expect(interaction.isChatInputCommand).toHaveBeenCalledTimes(1);
            expect(interaction.options.getSubcommand).not.toHaveBeenCalled();
            expect(interaction.reply).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN interaction has no guild", () => {
        test("EXPECT nothing to happen", async () => {
            const rss = new Rss();
            const interaction = createInteraction({ guildId: null });

            await rss.execute(interaction);

            expect(interaction.reply).not.toHaveBeenCalled();
            expect(interaction.options.getSubcommand).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN an unknown subcommand", () => {
        test("EXPECT an error reply", async () => {
            const rss = new Rss();
            const interaction = createInteraction({ subcommand: "unknown" });

            await rss.execute(interaction);

            expect(interaction.reply).toHaveBeenCalledWith("Subcommand not found.");
            expect(fetchFeed).not.toHaveBeenCalled();
        });
    });

    describe("add", () => {
        describe("GIVEN required fields are missing", () => {
            test.each([
                [ "url", { url: null } ],
                [ "url", { url: "   " } ],
                [ "channel", { channel: null } ]
            ])("EXPECT a missing %s to be rejected", async (_field, overrides) => {
                const rss = new Rss();
                const interaction = createInteraction(overrides);

                await rss.execute(interaction);

                expect(interaction.reply).toHaveBeenCalledWith("Fields are required.");
                expect(fetchByUrlAndChannel).not.toHaveBeenCalled();
                expect(fetchFeed).not.toHaveBeenCalled();
                expect(save).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the channel cannot receive feed posts", () => {
            test("EXPECT a channel type error", async () => {
                const rss = new Rss();
                const interaction = createInteraction({
                    channel: { id: channelId, type: ChannelType.GuildVoice }
                });

                await rss.execute(interaction);

                expect(interaction.reply).toHaveBeenCalledWith("Please choose a text or announcement channel.");
                expect(fetchByUrlAndChannel).not.toHaveBeenCalled();
                expect(fetchFeed).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the feed is already added to the channel", () => {
            test("EXPECT an error and no new subscription", async () => {
                fetchByUrlAndChannel.mockResolvedValue(new RssFeed(guildId, feedUrl, channelId));

                const rss = new Rss();
                const interaction = createInteraction({ url: `  ${feedUrl}  ` });

                await rss.execute(interaction);

                expect(fetchByUrlAndChannel).toHaveBeenCalledWith(guildId, feedUrl, channelId);
                expect(interaction.reply).toHaveBeenCalledWith("This feed is already added to that channel.");
                expect(interaction.deferReply).not.toHaveBeenCalled();
                expect(fetchFeed).not.toHaveBeenCalled();
                expect(save).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the feed cannot be fetched", () => {
            test("EXPECT the fetch error to be reported", async () => {
                fetchFeed.mockRejectedValue(new Error("Invalid RSS feed URL"));

                const rss = new Rss();
                const interaction = createInteraction();

                await rss.execute(interaction);

                expect(interaction.deferReply).toHaveBeenCalledTimes(1);
                expect(fetchFeed).toHaveBeenCalledWith(feedUrl);
                expect(interaction.editReply).toHaveBeenCalledWith("Invalid RSS feed URL");
                expect(save).not.toHaveBeenCalled();
            });

            test("EXPECT a fallback message when the failure is not an Error", async () => {
                fetchFeed.mockRejectedValue("nope");

                const rss = new Rss();
                const interaction = createInteraction();

                await rss.execute(interaction);

                expect(interaction.editReply).toHaveBeenCalledWith("Failed to fetch or parse RSS feed.");
                expect(save).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the subscription cannot be saved", () => {
            test("EXPECT a save error", async () => {
                save.mockRejectedValue(new Error("db down"));

                const rss = new Rss();
                const interaction = createInteraction();

                await rss.execute(interaction);

                expect(interaction.editReply).toHaveBeenCalledWith("Failed to save the RSS feed subscription.");
            });
        });

        describe("GIVEN a valid new feed", () => {
            test("EXPECT the subscription to be saved and a confirmation embed sent", async () => {
                const rss = new Rss();
                const interaction = createInteraction({
                    channel: { id: channelId, type: ChannelType.GuildAnnouncement }
                });

                await rss.execute(interaction);

                expect(fetchByUrlAndChannel).toHaveBeenCalledWith(guildId, feedUrl, channelId);
                expect(interaction.deferReply).toHaveBeenCalledTimes(1);
                expect(fetchFeed).toHaveBeenCalledWith(feedUrl);
                expect(save).toHaveBeenCalledTimes(1);

                const saved = save.mock.calls[0][1] as RssFeed;
                expect(save).toHaveBeenCalledWith(RssFeed, saved);
                expect(saved.GuildId).toBe(guildId);
                expect(saved.FeedUrl).toBe(feedUrl);
                expect(saved.ChannelId).toBe(channelId);
                expect(saved.FeedId).toHaveLength(5);
                expect(saved.LastFetchedItemGuid).toBe("guid-new");

                const payload = (interaction.editReply as jest.Mock).mock.calls[0][0];
                expect(payload.embeds).toHaveLength(1);
                expect(payload.embeds[0].toJSON()).toEqual({
                    color: EmbedColours.Ok,
                    title: "RSS Feed Added",
                    description: "Example Feed",
                    fields: [
                        { name: "ID", value: `\`${saved.FeedId}\`` },
                        { name: "URL", value: feedUrl },
                        { name: "Channel", value: `<#${channelId}>` }
                    ]
                });
            });

            test("EXPECT a fallback description when the feed has no title", async () => {
                fetchFeed.mockResolvedValue({ items: [] });

                const rss = new Rss();
                const interaction = createInteraction();

                await rss.execute(interaction);

                const payload = (interaction.editReply as jest.Mock).mock.calls[0][0];
                expect(payload.embeds[0].toJSON().description).toBe("Subscribed to the feed.");

                const saved = save.mock.calls[0][1] as RssFeed;
                expect(saved.LastFetchedItemGuid).toBeUndefined();
            });

            test("EXPECT the latest item link to be stored when it has no guid", async () => {
                fetchFeed.mockResolvedValue({
                    title: "Example Feed",
                    items: [
                        { title: "Newest", link: "https://example.com/new" }
                    ]
                });

                const rss = new Rss();
                const interaction = createInteraction();

                await rss.execute(interaction);

                const saved = save.mock.calls[0][1] as RssFeed;
                expect(saved.LastFetchedItemGuid).toBe("https://example.com/new");
            });
        });
    });

    describe("remove", () => {
        describe("GIVEN required fields are missing", () => {
            test.each([
                [ "id", { id: null } ],
                [ "id", { id: "   " } ]
            ])("EXPECT a missing %s to be rejected", async (_field, overrides) => {
                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "remove", ...overrides });

                await rss.execute(interaction);

                expect(interaction.reply).toHaveBeenCalledWith("Fields are required.");
                expect(fetchByFeedId).not.toHaveBeenCalled();
                expect(remove).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the feed does not exist", () => {
            test("EXPECT an error reply", async () => {
                fetchByFeedId.mockResolvedValue(null);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "remove", id: " missing " });

                await rss.execute(interaction);

                expect(fetchByFeedId).toHaveBeenCalledWith("MISSING", guildId);
                expect(interaction.reply).toHaveBeenCalledWith("RSS feed not found.");
                expect(remove).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the subscription cannot be removed", () => {
            test("EXPECT a remove error", async () => {
                const subscription = new RssFeed(guildId, feedUrl, channelId);
                subscription.FeedId = feedId;
                fetchByFeedId.mockResolvedValue(subscription);
                remove.mockRejectedValue(new Error("db down"));

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "remove" });

                await rss.execute(interaction);

                expect(remove).toHaveBeenCalledWith(RssFeed, subscription);
                expect(interaction.reply).toHaveBeenCalledWith("Failed to remove the RSS feed subscription.");
            });
        });

        describe("GIVEN a valid feed id", () => {
            test("EXPECT the subscription to be removed and a confirmation embed sent", async () => {
                const subscription = new RssFeed(guildId, feedUrl, channelId);
                subscription.FeedId = feedId;
                fetchByFeedId.mockResolvedValue(subscription);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "remove", id: `  ${feedId.toLowerCase()}  ` });

                await rss.execute(interaction);

                expect(fetchByFeedId).toHaveBeenCalledWith(feedId, guildId);
                expect(remove).toHaveBeenCalledWith(RssFeed, subscription);

                const payload = (interaction.reply as jest.Mock).mock.calls[0][0];
                expect(payload.embeds).toHaveLength(1);
                expect(payload.embeds[0].toJSON()).toEqual({
                    color: EmbedColours.Ok,
                    title: "RSS Feed Removed",
                    fields: [
                        { name: "ID", value: `\`${feedId}\`` },
                        { name: "URL", value: feedUrl },
                        { name: "Channel", value: `<#${channelId}>` }
                    ]
                });
            });
        });
    });
});
