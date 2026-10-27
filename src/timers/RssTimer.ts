import { Client, EmbedBuilder } from "discord.js";
import { CoreClient } from "../client/client";
import EmbedColours from "../constants/EmbedColours";
import RssFeed from "../database/entities/RssFeed";
import ChannelHelper from "../helpers/ChannelHelper";
import RssFeedHelper from "../helpers/RssFeedHelper";

export default async function RssTimer() {
    const client = CoreClient.baseClient;
    const feeds = await RssFeed.FetchAll(RssFeed);

    for (const feed of feeds) {
        try {
            await processFeed(client, feed);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(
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

    const channel = await ChannelHelper.ResolveSendable(client, feed.ChannelId);

    if (!channel) {
        console.error(
            `RSS feed ${feed.FeedId}: channel ${feed.ChannelId} not found or not sendable`,
        );
        return;
    }

    for (const item of newItems) {
        await channel.send({ embeds: [ RssFeedHelper.BuildItemEmbed(parsed.title, item) ] });

        const guid = RssFeedHelper.GetItemGuid(item);

        if (guid) {
            feed.LastFetchedItemGuid = guid;
            await feed.Save(RssFeed, feed);
        }
    }
}

async function sendFeedError(client: Client, feed: RssFeed, message: string): Promise<void> {
    try {
        const channel = await ChannelHelper.ResolveSendable(client, feed.ChannelId);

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
        console.error(
            `RSS feed ${feed.FeedId}: failed to send error embed to channel ${feed.ChannelId}`,
            sendError,
        );
    }
}
