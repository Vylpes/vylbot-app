import { Client, Collection, Guild } from "discord.js";
import ChannelHelper from "../../src/helpers/ChannelHelper";

describe("ChannelHelper.ResolveSendable", () => {
    test("EXPECT cached sendable channel to be returned without fetch", async () => {
        const channel = {
            id: "channel-id",
            isSendable: () => true,
        };
        const fetch = jest.fn();
        const client = {
            channels: {
                cache: new Collection([[ "channel-id", channel ]]),
                fetch,
            },
        } as unknown as Client;

        const result = await ChannelHelper.ResolveSendable(client, "channel-id");

        expect(result).toBe(channel);
        expect(fetch).not.toHaveBeenCalled();
    });

    test("EXPECT fetch to be used when channel is not cached", async () => {
        const channel = {
            id: "channel-id",
            isSendable: () => true,
        };
        const fetch = jest.fn().mockResolvedValue(channel);
        const client = {
            channels: {
                cache: new Collection(),
                fetch,
            },
        } as unknown as Client;

        const result = await ChannelHelper.ResolveSendable(client, "channel-id");

        expect(fetch).toHaveBeenCalledWith("channel-id");
        expect(result).toBe(channel);
    });

    test("EXPECT null when channel is missing or not sendable", async () => {
        const fetch = jest.fn().mockResolvedValue({
            id: "channel-id",
            isSendable: () => false,
        });
        const guild = {
            channels: {
                cache: new Collection(),
                fetch,
            },
        } as unknown as Guild;

        const result = await ChannelHelper.ResolveSendable(guild, "channel-id");

        expect(result).toBeNull();
    });
});
