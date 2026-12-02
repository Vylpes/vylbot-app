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
    test("EXPECT CommandBuilder to define the moderator-only /rss commands including test/disable/enable", () => {
        const rss = new Rss();
        const json = rss.CommandBuilder.toJSON();

        expect(json.name).toBe("rss");
        expect(json.description).toBe("Manage RSS feed subscriptions");
        expect(json.default_member_permissions).toBe(PermissionFlagsBits.ModerateMembers.toString());
        expect(json.dm_permission).toBe(false);

        const subcommands = (json.options ?? []).map((option: {
            type: number;
            name: string;
            description: string;
            options?: Array<{
                type: number;
                name: string;
                description: string;
                required?: boolean;
                channel_types?: number[];
            }>;
        }) => ({
            type: option.type,
            name: option.name,
            description: option.description,
            options: option.options?.map((child) => ({
                type: child.type,
                name: child.name,
                description: child.description,
                required: child.required,
                channel_types: child.channel_types,
            })) ?? [],
        }));

        expect(subcommands).toEqual([
            {
                type: 1,
                name: "add",
                description: "Subscribe a channel to an RSS feed",
                options: [
                    {
                        type: 3,
                        name: "url",
                        description: "The RSS feed URL",
                        required: true,
                        channel_types: undefined,
                    },
                    {
                        type: 7,
                        name: "channel",
                        description: "The channel to send new items to",
                        required: true,
                        channel_types: [
                            ChannelType.GuildText,
                            ChannelType.GuildAnnouncement
                        ],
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
                        required: true,
                        channel_types: undefined,
                    }
                ]
            },
            {
                type: 1,
                name: "list",
                description: "List RSS feed subscriptions for this server",
                options: [],
            },
            {
                type: 1,
                name: "test",
                description: "Manually test an RSS feed URL",
                options: [
                    {
                        type: 3,
                        name: "url",
                        description: "The RSS feed URL to test",
                        required: true,
                        channel_types: undefined,
                    }
                ]
            },
            {
                type: 1,
                name: "disable",
                description: "Disable an RSS feed subscription",
                options: [
                    {
                        type: 3,
                        name: "id",
                        description: "The feed ID to disable",
                        required: true,
                        channel_types: undefined,
                    }
                ]
            },
            {
                type: 1,
                name: "enable",
                description: "Enable an RSS feed subscription",
                options: [
                    {
                        type: 3,
                        name: "id",
                        description: "The feed ID to enable",
                        required: true,
                        channel_types: undefined,
                    }
                ]
            }
        ]);
    });
});

describe("execute", () => {
    let fetchByUrlAndChannel: jest.SpyInstance;
    let fetchByFeedId: jest.SpyInstance;
    let fetchAllByGuildId: jest.SpyInstance;
    let fetchFeed: jest.SpyInstance;
    let save: jest.SpyInstance;
    let remove: jest.SpyInstance;

    beforeEach(() => {
        fetchByUrlAndChannel = jest.spyOn(RssFeed, "FetchByUrlAndChannel").mockResolvedValue(null);
        fetchByFeedId = jest.spyOn(RssFeed, "FetchByFeedId").mockResolvedValue(null);
        fetchAllByGuildId = jest.spyOn(RssFeed, "FetchAllByGuildId").mockResolvedValue([]);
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

        describe("GIVEN the URL is longer than the maximum length", () => {
            test("EXPECT a clear length error and no fetch", async () => {
                const rss = new Rss();
                const interaction = createInteraction({ url: `https://example.com/${"a".repeat(2048)}` });

                await rss.execute(interaction);

                expect(interaction.reply).toHaveBeenCalledWith("RSS feed URLs must be 2048 characters or fewer.");
                expect(fetchFeed).not.toHaveBeenCalled();
                expect(save).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the generated feed ID is already used in the guild", () => {
            test("EXPECT a new ID to be generated until it is unique", async () => {
                fetchByFeedId
                    .mockResolvedValueOnce(new RssFeed(guildId, feedUrl, channelId))
                    .mockResolvedValueOnce(null);

                const rss = new Rss();
                const interaction = createInteraction();

                await rss.execute(interaction);

                expect(fetchByFeedId).toHaveBeenCalledTimes(2);
                expect(fetchByFeedId).toHaveBeenCalledWith(expect.any(String), guildId);

                const saved = save.mock.calls[0][1] as RssFeed;
                expect(saved.FeedId).toBe(fetchByFeedId.mock.calls[1][0]);
            });

            test("EXPECT a save error when no unique ID can be generated", async () => {
                fetchByFeedId.mockResolvedValue(new RssFeed(guildId, feedUrl, channelId));

                const rss = new Rss();
                const interaction = createInteraction();

                await rss.execute(interaction);

                expect(interaction.editReply).toHaveBeenCalledWith("Failed to save the RSS feed subscription.");
                expect(save).not.toHaveBeenCalled();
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

    describe("list", () => {
        describe("GIVEN no feeds are configured", () => {
            test("EXPECT an empty-state reply", async () => {
                fetchAllByGuildId.mockResolvedValue([]);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "list" });

                await rss.execute(interaction);

                expect(fetchAllByGuildId).toHaveBeenCalledWith(guildId);
                expect(interaction.reply).toHaveBeenCalledWith("No RSS feeds are configured for this server.");
            });
        });

        describe("GIVEN feeds exist for the guild", () => {
            test("EXPECT a paginated embed with feed id, channel, and url", async () => {
                const feedA = new RssFeed(guildId, "https://a.example/feed.xml", "channel-a");
                feedA.FeedId = "AAAAA";
                const feedB = new RssFeed(guildId, "https://b.example/feed.xml", "channel-b");
                feedB.FeedId = "BBBBB";
                fetchAllByGuildId.mockResolvedValue([ feedB, feedA ]);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "list" });

                await rss.execute(interaction);

                const payload = (interaction.reply as jest.Mock).mock.calls[0][0];
                expect(payload.embeds).toHaveLength(1);
                expect(payload.components).toHaveLength(1);
                expect(payload.embeds[0].toJSON()).toMatchObject({
                    color: EmbedColours.Ok,
                    title: "RSS Feeds",
                    description: "**AAAAA:** <#channel-a>\nhttps://a.example/feed.xml\n\n**BBBBB:** <#channel-b>\nhttps://b.example/feed.xml",
                    footer: { text: "2 feeds · Page 1 of 1" }
                });

                const row = payload.components[0].toJSON();
                expect(row.components[0].label).toBe("Previous");
                expect(row.components[0].disabled).toBe(true);
                expect(row.components[1].label).toBe("Next");
                expect(row.components[1].disabled).toBe(true);
            });
        });
    });

    describe("test", () => {
        describe("GIVEN required fields are missing", () => {
            test.each([
                [ "url", { url: null } ],
                [ "url", { url: "   " } ]
            ])("EXPECT a missing %s to be rejected", async (_field, overrides) => {
                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "test", ...overrides });

                await rss.execute(interaction);

                expect(interaction.reply).toHaveBeenCalledWith("Fields are required.");
                expect(fetchFeed).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the URL is longer than the maximum length", () => {
            test("EXPECT a clear length error and no fetch", async () => {
                const rss = new Rss();
                const interaction = createInteraction({
                    subcommand: "test",
                    url: `https://example.com/${"a".repeat(2048)}`,
                });

                await rss.execute(interaction);

                expect(interaction.reply).toHaveBeenCalledWith("RSS feed URLs must be 2048 characters or fewer.");
                expect(fetchFeed).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the feed can be fetched", () => {
            test("EXPECT a success embed with title and item count", async () => {
                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "test" });

                await rss.execute(interaction);

                expect(interaction.deferReply).toHaveBeenCalledTimes(1);
                expect(fetchFeed).toHaveBeenCalledWith(feedUrl);

                const payload = (interaction.editReply as jest.Mock).mock.calls[0][0];
                expect(payload.embeds[0].toJSON()).toEqual({
                    color: EmbedColours.Ok,
                    title: "RSS Feed Test Successful",
                    description: "Example Feed",
                    fields: [
                        { name: "URL", value: feedUrl },
                        { name: "Items", value: "2", inline: true },
                    ]
                });
            });
        });

        describe("GIVEN the feed cannot be fetched", () => {
            test("EXPECT a failure embed", async () => {
                fetchFeed.mockRejectedValue(new Error("Status code 404"));

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "test" });

                await rss.execute(interaction);

                const payload = (interaction.editReply as jest.Mock).mock.calls[0][0];
                expect(payload.embeds[0].toJSON()).toEqual({
                    color: EmbedColours.Danger,
                    title: "RSS Feed Test Failed",
                    fields: [
                        { name: "URL", value: feedUrl },
                        { name: "Error", value: "Status code 404" },
                    ]
                });
            });
        });
    });

    describe("disable", () => {
        describe("GIVEN the feed does not exist", () => {
            test("EXPECT an error reply", async () => {
                fetchByFeedId.mockResolvedValue(null);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "disable", id: " missing " });

                await rss.execute(interaction);

                expect(fetchByFeedId).toHaveBeenCalledWith("MISSING", guildId);
                expect(interaction.reply).toHaveBeenCalledWith("RSS feed not found.");
                expect(save).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the feed is already disabled", () => {
            test("EXPECT an already-disabled reply", async () => {
                const subscription = new RssFeed(guildId, feedUrl, channelId);
                subscription.FeedId = feedId;
                subscription.Disabled = true;
                fetchByFeedId.mockResolvedValue(subscription);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "disable" });

                await rss.execute(interaction);

                expect(interaction.reply).toHaveBeenCalledWith("This RSS feed is already disabled.");
                expect(save).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN a valid enabled feed", () => {
            test("EXPECT the feed to be disabled and a confirmation embed sent", async () => {
                const subscription = new RssFeed(guildId, feedUrl, channelId);
                subscription.FeedId = feedId;
                fetchByFeedId.mockResolvedValue(subscription);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "disable" });

                await rss.execute(interaction);

                expect(subscription.Disabled).toBe(true);
                expect(save).toHaveBeenCalledWith(RssFeed, subscription);

                const payload = (interaction.reply as jest.Mock).mock.calls[0][0];
                expect(payload.embeds[0].toJSON()).toEqual({
                    color: EmbedColours.Ok,
                    title: "RSS Feed Disabled",
                    fields: [
                        { name: "ID", value: `\`${feedId}\`` },
                        { name: "URL", value: feedUrl },
                        { name: "Channel", value: `<#${channelId}>` }
                    ]
                });
            });
        });
    });

    describe("enable", () => {
        describe("GIVEN the feed does not exist", () => {
            test("EXPECT an error reply", async () => {
                fetchByFeedId.mockResolvedValue(null);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "enable" });

                await rss.execute(interaction);

                expect(interaction.reply).toHaveBeenCalledWith("RSS feed not found.");
                expect(save).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN the feed is already enabled", () => {
            test("EXPECT an already-enabled reply", async () => {
                const subscription = new RssFeed(guildId, feedUrl, channelId);
                subscription.FeedId = feedId;
                fetchByFeedId.mockResolvedValue(subscription);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "enable" });

                await rss.execute(interaction);

                expect(interaction.reply).toHaveBeenCalledWith("This RSS feed is already enabled.");
                expect(save).not.toHaveBeenCalled();
            });
        });

        describe("GIVEN a valid disabled feed", () => {
            test("EXPECT the feed to be enabled, failures reset, and a confirmation embed sent", async () => {
                const subscription = new RssFeed(guildId, feedUrl, channelId);
                subscription.FeedId = feedId;
                subscription.Disabled = true;
                subscription.FailedAttempts = 4;
                fetchByFeedId.mockResolvedValue(subscription);

                const rss = new Rss();
                const interaction = createInteraction({ subcommand: "enable" });

                await rss.execute(interaction);

                expect(subscription.Disabled).toBe(false);
                expect(subscription.FailedAttempts).toBe(0);
                expect(save).toHaveBeenCalledWith(RssFeed, subscription);

                const payload = (interaction.reply as jest.Mock).mock.calls[0][0];
                expect(payload.embeds[0].toJSON()).toEqual({
                    color: EmbedColours.Ok,
                    title: "RSS Feed Enabled",
                    fields: [
                        { name: "ID", value: `\`${feedId}\`` },
                        { name: "URL", value: feedUrl },
                        { name: "Channel", value: `<#${channelId}>` }
                    ]
                });
            });
        });
    });

    describe("disable/enable validation and persistence failures", () => {
        test.each([
            [ "disable" ],
            [ "enable" ],
        ])("EXPECT /rss %s with a missing id to be rejected", async (subcommand) => {
            const rss = new Rss();
            const interaction = createInteraction({ subcommand, id: "  " });

            await rss.execute(interaction);

            expect(interaction.reply).toHaveBeenCalledWith("Fields are required.");
            expect(fetchByFeedId).not.toHaveBeenCalled();
        });

        test.each([
            [ "disable", false, "Failed to disable the RSS feed subscription." ],
            [ "enable", true, "Failed to enable the RSS feed subscription." ],
        ])("EXPECT /rss %s to report a save error", async (subcommand, disabled, message) => {
            const subscription = new RssFeed(guildId, feedUrl, channelId);
            subscription.FeedId = feedId;
            subscription.Disabled = disabled;
            fetchByFeedId.mockResolvedValue(subscription);
            save.mockRejectedValue(new Error("DB down"));

            const rss = new Rss();
            const interaction = createInteraction({ subcommand });

            await rss.execute(interaction);

            expect(interaction.reply).toHaveBeenCalledWith(message);
        });
    });

    describe("list when the repository returns null", () => {
        test("EXPECT the empty-state reply", async () => {
            fetchAllByGuildId.mockResolvedValue(null);

            const rss = new Rss();
            const interaction = createInteraction({ subcommand: "list" });

            await rss.execute(interaction);

            expect(interaction.reply).toHaveBeenCalledWith("No RSS feeds are configured for this server.");
        });
    });

    describe("test with a non-Error failure", () => {
        test("EXPECT a fallback error message in the failure embed", async () => {
            fetchFeed.mockRejectedValue("boom");
            jest.spyOn(console, "error").mockImplementation(() => undefined);

            const rss = new Rss();
            const interaction = createInteraction({ subcommand: "test" });

            await rss.execute(interaction);

            const payload = (interaction.editReply as jest.Mock).mock.calls[0][0];
            expect(payload.embeds[0].toJSON().fields).toEqual(
                expect.arrayContaining([
                    { name: "Error", value: "Failed to fetch or parse RSS feed." },
                ]),
            );
        });
    });
});
