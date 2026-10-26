import { Client, EmbedBuilder, SendableChannels } from "discord.js";
import { CoreClient } from "../client/client";
import EmbedColours from "../constants/EmbedColours";
import RssFeed from "../database/entities/RssFeed";
import AppLogger from "../helpers/AppLogger";
import RssFeedHelper, { RssFeedItem } from "../helpers/RssFeedHelper";

export default async function RssTimer() {
    const client = CoreClient.baseClient;
    const feeds = await RssFeed.FetchAll(RssFeed);

    for (const feed of feeds) {
        try {
            await processFeed(client, feed);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            AppLogger.error(
                `RSS feed ${feed.FeedId} (${feed.FeedUrl}) failed: ${message}`,
                error,
            );
            await sendFeedError(client, feed, message);
        }
    }
}

async function processFeed(client: Client, feed: RssFeed): Promise<void> {
    const parsed = await RssFeedHelper.FetchFeed(feed.FeedUrl);
    const newItems = RssFeedHelper.GetNewItems(parsed, feed.LastFetchedItemGuid);

    if (newItems.length === 0) {
        return;
    }

    const channel = await resolveSendableChannel(client, feed.ChannelId);

    if (!channel) {
        AppLogger.error(
            `RSS feed ${feed.FeedId}: channel ${feed.ChannelId} not found or not sendable`,
        );
        return;
    }

    for (const item of newItems) {
        await channel.send({ embeds: [ buildItemEmbed(parsed.title, item) ] });

        const guid = RssFeedHelper.GetItemGuid(item);

        if (guid) {
            feed.LastFetchedItemGuid = guid;
            await feed.Save(RssFeed, feed);
        }
    }
}

async function sendFeedError(client: Client, feed: RssFeed, message: string): Promise<void> {
    try {
        const channel = await resolveSendableChannel(client, feed.ChannelId);

        if (!channel) {
            return;
        }

        const embed = new EmbedBuilder()
            .setColor(EmbedColours.Danger)
            .setTitle("RSS Feed Error")
            .setDescription("Failed to fetch or process an RSS feed.")
            .addFields([
                {
                    name: "Feed ID",
                    value: `\`${feed.FeedId}\``,
                    inline: true,
                },
                {
                    name: "URL",
                    value: feed.FeedUrl,
                },
                {
                    name: "Error",
                    value: message.slice(0, 1000),
                },
            ]);

        await channel.send({ embeds: [ embed ] });
    } catch (sendError) {
        AppLogger.error(
            `RSS feed ${feed.FeedId}: failed to send error embed to channel ${feed.ChannelId}`,
            sendError,
        );
    }
}

async function resolveSendableChannel(
    client: Client,
    channelId: string,
): Promise<SendableChannels | null> {
    const cached = client.channels.cache.get(channelId);
    const channel = cached || await client.channels.fetch(channelId).catch(() => null);

    if (!channel || !channel.isSendable()) {
        return null;
    }

    return channel;
}

function buildItemEmbed(feedTitle: string | undefined, item: RssFeedItem): EmbedBuilder {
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
