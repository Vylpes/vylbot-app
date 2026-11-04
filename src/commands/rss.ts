import { ChannelType, ChatInputCommandInteraction, EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import EmbedColours from "../constants/EmbedColours";
import RssFeed from "../database/entities/RssFeed";
import RssFeedHelper, { RssFeed as ParsedFeed } from "../helpers/RssFeedHelper";
import { Command } from "../type/command";

export default class Rss extends Command {
    constructor() {
        super();

        this.CommandBuilder = new SlashCommandBuilder()
            .setName("rss")
            .setDescription("Manage RSS feed subscriptions")
            .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
            .setDMPermission(false)
            .addSubcommand(subcommand =>
                subcommand
                    .setName("add")
                    .setDescription("Subscribe a channel to an RSS feed")
                    .addStringOption(option =>
                        option
                            .setName("url")
                            .setDescription("The RSS feed URL")
                            .setRequired(true))
                    .addChannelOption(option =>
                        option
                            .setName("channel")
                            .setDescription("The channel to send new items to")
                            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                            .setRequired(true)))
            .addSubcommand(subcommand =>
                subcommand
                    .setName("remove")
                    .setDescription("Unsubscribe from an RSS feed")
                    .addStringOption(option =>
                        option
                            .setName("id")
                            .setDescription("The feed ID to remove")
                            .setRequired(true)))
            .addSubcommand(subcommand =>
                subcommand
                    .setName("list")
                    .setDescription("List RSS feed subscriptions for this server"));
    }

    public override async execute(interaction: ChatInputCommandInteraction) {
        if (!interaction.isChatInputCommand()) return;
        if (!interaction.guildId) return;

        switch (interaction.options.getSubcommand()) {
            case "add":
                await this.AddFeed(interaction);
                break;
            case "remove":
                await this.RemoveFeed(interaction);
                break;
            case "list":
                await this.ListFeeds(interaction);
                break;
            default:
                await interaction.reply("Subcommand not found.");
        }
    }

    private async AddFeed(interaction: ChatInputCommandInteraction) {
        if (!interaction.guildId) return;

        const url = interaction.options.getString("url")?.trim();
        const channel = interaction.options.getChannel("channel");

        if (!url || !channel) {
            await interaction.reply("Fields are required.");
            return;
        }

        if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
            await interaction.reply("Please choose a text or announcement channel.");
            return;
        }

        const existing = await RssFeed.FetchByUrlAndChannel(interaction.guildId, url, channel.id);

        if (existing) {
            await interaction.reply("This feed is already added to that channel.");
            return;
        }

        await interaction.deferReply();

        let feed: ParsedFeed;

        try {
            feed = await RssFeedHelper.FetchFeed(url);
        } catch (error) {
            const message = error instanceof Error ? error.message : "Failed to fetch or parse RSS feed.";
            await interaction.editReply(message);
            return;
        }

        const subscription = new RssFeed(interaction.guildId, url, channel.id);
        const latestItem = feed.items[0];

        if (latestItem) {
            subscription.LastFetchedItemGuid = RssFeedHelper.GetItemGuid(latestItem);
        }

        try {
            await subscription.Save(RssFeed, subscription);
        } catch {
            await interaction.editReply("Failed to save the RSS feed subscription.");
            return;
        }

        const embed = new EmbedBuilder()
            .setColor(EmbedColours.Ok)
            .setTitle("RSS Feed Added")
            .setDescription(feed.title ? feed.title : "Subscribed to the feed.")
            .addFields([
                {
                    name: "ID",
                    value: `\`${subscription.FeedId}\``
                },
                {
                    name: "URL",
                    value: url
                },
                {
                    name: "Channel",
                    value: `<#${channel.id}>`
                }
            ]);

        await interaction.editReply({ embeds: [ embed ] });
    }

    private async RemoveFeed(interaction: ChatInputCommandInteraction) {
        if (!interaction.guildId) return;

        const feedId = interaction.options.getString("id")?.trim();

        if (!feedId) {
            await interaction.reply("Fields are required.");
            return;
        }

        const subscription = await RssFeed.FetchByFeedId(feedId.toUpperCase(), interaction.guildId);

        if (!subscription) {
            await interaction.reply("RSS feed not found.");
            return;
        }

        try {
            await RssFeed.Remove(RssFeed, subscription);
        } catch {
            await interaction.reply("Failed to remove the RSS feed subscription.");
            return;
        }

        const embed = new EmbedBuilder()
            .setColor(EmbedColours.Ok)
            .setTitle("RSS Feed Removed")
            .addFields([
                {
                    name: "ID",
                    value: `\`${subscription.FeedId}\``
                },
                {
                    name: "URL",
                    value: subscription.FeedUrl
                },
                {
                    name: "Channel",
                    value: `<#${subscription.ChannelId}>`
                }
            ]);

        await interaction.reply({ embeds: [ embed ] });
    }

    private async ListFeeds(interaction: ChatInputCommandInteraction) {
        if (!interaction.guildId) return;

        const feeds = await RssFeed.FetchAllByGuildId(interaction.guildId) ?? [];

        if (feeds.length === 0) {
            await interaction.reply("No RSS feeds are configured for this server.");
            return;
        }

        const page = RssFeedHelper.GenerateListPage(feeds, 0);

        if (!page) {
            await interaction.reply("No RSS feeds are configured for this server.");
            return;
        }

        await interaction.reply({
            embeds: [ page.embed ],
            components: [ page.row ],
        });
    }
}
