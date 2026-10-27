import { Client, Guild, SendableChannels } from "discord.js";

export default class ChannelHelper {
    /**
     * Resolve a channel by id from a client or guild cache/API and ensure it is sendable.
     */
    public static async ResolveSendable(
        source: Client | Guild,
        channelId: string,
    ): Promise<SendableChannels | null> {
        const cached = source.channels.cache.get(channelId);
        const channel = cached || await source.channels.fetch(channelId).catch(() => null);

        if (!channel || !channel.isSendable()) {
            return null;
        }

        return channel;
    }
}
