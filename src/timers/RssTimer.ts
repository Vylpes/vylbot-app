import { Client, EmbedBuilder } from "discord.js";
import { CoreClient } from "../client/client";
import EmbedColours from "../constants/EmbedColours";
import RssFeed from "../database/entities/RssFeed";
import ChannelHelper from "../helpers/ChannelHelper";
import RssFeedHelper, { RssFeed as ParsedFeed, RSS_MAX_FAILED_ATTEMPTS } from "../helpers/RssFeedHelper";

let isRunning = false;

export default async function RssTimer() {
    // TimerHelper does not await onTick, so a slow run could overlap with the next
    // tick and post the same items twice. Skip the tick if a run is still in progress.
    if (isRunning) {
        console.log("RSS: previous run still in progress, skipping this tick");
        return;
    }

    isRunning = true;

    try {
        const client = CoreClient.baseClient;
        const feeds = await RssFeed.FetchAllEnabled();

        console.log(`RSS: processing ${feeds.length} enabled feed(s)`);

        for (const feed of feeds) {
            try {
                await processFeed(client, feed);
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                console.error(
                    `RSS feed ${feed.FeedId} (${feed.FeedUrl}) failed: ${message}`,
                    error,
                );
                await recordFeedFailure(client, feed, message);
            }
        }
    } catch (error) {
        console.error("RSS: timer run failed", error);
    } finally {
        isRunning = false;
    }
}

async function processFeed(client: Client, feed: RssFeed): Promise<void> {
    console.log(`RSS: fetching feed ${feed.FeedId} (${feed.FeedUrl})`);

    const parsed = await RssFeedHelper.FetchFeedWithRetry(feed.FeedUrl);

    if (!feed.LastFetchedItemGuid) {
        await baselineFeed(feed, parsed);
        return;
    }

    const newItems = RssFeedHelper.GetNewItems(parsed, feed.LastFetchedItemGuid);

    if (feed.FailedAttempts > 0) {
        feed.FailedAttempts = 0;
        await feed.Save(RssFeed, feed);
        console.log(`RSS: reset FailedAttempts for feed ${feed.FeedId}`);
    }

    if (newItems.length === 0) {
        console.log(`RSS: feed ${feed.FeedId} has no new items`);
        return;
    }

    const channel = await ChannelHelper.ResolveSendable(client, feed.ChannelId);

    if (!channel) {
        console.error(
            `RSS feed ${feed.FeedId}: channel ${feed.ChannelId} not found or not sendable`,
        );
        return;
    }

    console.log(`RSS: posting ${newItems.length} new item(s) for feed ${feed.FeedId}`);

    for (const item of newItems) {
        await channel.send({ embeds: [ RssFeedHelper.BuildItemEmbed(parsed.title, item) ] });

        const guid = RssFeedHelper.GetItemGuid(item);

        if (guid) {
            feed.LastFetchedItemGuid = guid;
            await feed.Save(RssFeed, feed);
        }
    }
}

/**
 * A feed with no tracked item (e.g. empty when subscribed) has nothing to compare
 * against. Record the newest item without posting it so later items get posted.
 */
async function baselineFeed(feed: RssFeed, parsed: ParsedFeed): Promise<void> {
    const newestGuid = parsed.items
        .map(item => RssFeedHelper.GetItemGuid(item))
        .find((guid): guid is string => !!guid);

    let changed = feed.FailedAttempts > 0;
    feed.FailedAttempts = 0;

    if (newestGuid) {
        feed.LastFetchedItemGuid = newestGuid;
        changed = true;
        console.log(`RSS: feed ${feed.FeedId} baselined at ${newestGuid}`);
    } else {
        console.log(`RSS: feed ${feed.FeedId} has no identifiable items yet`);
    }

    if (changed) {
        await feed.Save(RssFeed, feed);
    }
}

async function recordFeedFailure(client: Client, feed: RssFeed, message: string): Promise<void> {
    feed.FailedAttempts = (feed.FailedAttempts ?? 0) + 1;

    if (feed.FailedAttempts >= RSS_MAX_FAILED_ATTEMPTS) {
        feed.Disabled = true;
        console.error(
            `RSS feed ${feed.FeedId}: disabled after ${feed.FailedAttempts} consecutive failures`,
        );
    } else {
        console.error(
            `RSS feed ${feed.FeedId}: FailedAttempts now ${feed.FailedAttempts}/${RSS_MAX_FAILED_ATTEMPTS}`,
        );
    }

    try {
        await feed.Save(RssFeed, feed);
    } catch (saveError) {
        console.error(`RSS feed ${feed.FeedId}: failed to persist failure state`, saveError);
    }

    await sendFeedError(client, feed, message);
}

async function sendFeedError(client: Client, feed: RssFeed, message: string): Promise<void> {
    try {
        const channel = await ChannelHelper.ResolveSendable(client, feed.ChannelId);

        if (!channel) {
            return;
        }

        const fields = [
            {
                name: "Feed ID",
                value: `\`${feed.FeedId}\``,
                inline: true,
            },
            {
                name: "Failed Attempts",
                value: `${feed.FailedAttempts}/${RSS_MAX_FAILED_ATTEMPTS}`,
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
        ];

        if (feed.Disabled) {
            fields.push({
                name: "Status",
                value: "Feed has been automatically disabled after consecutive failures. Use `/rss enable` to re-enable.",
            });
        }

        const embed = new EmbedBuilder()
            .setColor(EmbedColours.Danger)
            .setTitle("RSS Feed Error")
            .setDescription("Failed to fetch or process an RSS feed.")
            .addFields(fields);

        await channel.send({ embeds: [ embed ] });
    } catch (sendError) {
        console.error(
            `RSS feed ${feed.FeedId}: failed to send error embed to channel ${feed.ChannelId}`,
            sendError,
        );
    }
}
