import { ButtonInteraction, PermissionFlagsBits } from "discord.js";
import Rss from "../../src/buttonEvents/rss";
import EmbedColours from "../../src/constants/EmbedColours";
import RssFeed from "../../src/database/entities/RssFeed";

const guildId = "guild-id";

function createFeeds(count: number): RssFeed[] {
    return Array.from({ length: count }, (_, index) => {
        const id = String.fromCharCode(65 + index).repeat(5);
        const feed = new RssFeed(guildId, `https://example.com/${id}.xml`, `channel-${id}`);
        feed.FeedId = id;
        return feed;
    });
}

function createInteraction(options?: {
    customId?: string;
    guildId?: string | null;
    hasModerateMembers?: boolean;
}): ButtonInteraction {
    const hasModerateMembers = options?.hasModerateMembers ?? true;
    const resolvedGuildId = options && "guildId" in options ? options.guildId : guildId;

    return {
        customId: options?.customId ?? "rss list 0",
        guildId: resolvedGuildId,
        memberPermissions: {
            has: jest.fn().mockImplementation((flag: bigint) =>
                flag === PermissionFlagsBits.ModerateMembers ? hasModerateMembers : false),
        },
        reply: jest.fn().mockResolvedValue(undefined),
        update: jest.fn().mockResolvedValue(undefined),
    } as unknown as ButtonInteraction;
}

describe("rss list button", () => {
    let fetchAllByGuildId: jest.SpyInstance;

    beforeEach(() => {
        fetchAllByGuildId = jest.spyOn(RssFeed, "FetchAllByGuildId").mockResolvedValue(createFeeds(6));
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe("GIVEN an unknown subaction", () => {
        test("EXPECT an ephemeral error", async () => {
            const interaction = createInteraction({ customId: "rss unknown 0" });
            await new Rss().execute(interaction);

            expect(interaction.reply).toHaveBeenCalledWith({
                content: "Subaction doesn't exist.",
                ephemeral: true,
            });
            expect(interaction.update).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN the interaction has no guild", () => {
        test("EXPECT an ephemeral server-only error", async () => {
            const interaction = createInteraction({ guildId: null });
            await new Rss().execute(interaction);

            expect(interaction.reply).toHaveBeenCalledWith({
                content: "This command can only be used in a server.",
                ephemeral: true,
            });
            expect(fetchAllByGuildId).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN the member is not a moderator", () => {
        test("EXPECT an ephemeral permission error", async () => {
            const interaction = createInteraction({ hasModerateMembers: false });
            await new Rss().execute(interaction);

            expect(interaction.reply).toHaveBeenCalledWith({
                content: "You do not have permission to manage RSS feeds.",
                ephemeral: true,
            });
            expect(fetchAllByGuildId).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN Next is clicked on page 0", () => {
        test("EXPECT page 2 of 2 to be shown", async () => {
            const interaction = createInteraction({ customId: "rss list 1" });
            await new Rss().execute(interaction);

            expect(fetchAllByGuildId).toHaveBeenCalledWith(guildId);

            const payload = (interaction.update as jest.Mock).mock.calls[0][0];
            expect(payload.embeds[0].toJSON()).toMatchObject({
                color: EmbedColours.Ok,
                title: "RSS Feeds",
                description: "**FFFFF:** <#channel-FFFFF>\nhttps://example.com/FFFFF.xml",
                footer: { text: "6 feeds · Page 2 of 2" },
            });

            const row = payload.components[0].toJSON();
            expect(row.components[0].custom_id).toBe("rss list 0");
            expect(row.components[0].disabled).toBe(false);
            expect(row.components[1].custom_id).toBe("rss list 2");
            expect(row.components[1].disabled).toBe(true);
        });
    });

    describe("GIVEN Previous is clicked back to page 0", () => {
        test("EXPECT page 1 of 2 to be shown", async () => {
            const interaction = createInteraction({ customId: "rss list 0" });
            await new Rss().execute(interaction);

            const payload = (interaction.update as jest.Mock).mock.calls[0][0];
            expect(payload.embeds[0].toJSON().footer).toEqual({ text: "6 feeds · Page 1 of 2" });

            const row = payload.components[0].toJSON();
            expect(row.components[0].disabled).toBe(true);
            expect(row.components[1].disabled).toBe(false);
            expect(row.components[1].custom_id).toBe("rss list 1");
        });
    });

    describe("GIVEN the requested page no longer exists", () => {
        test("EXPECT an ephemeral unavailable-page error", async () => {
            fetchAllByGuildId.mockResolvedValue(createFeeds(2));

            const interaction = createInteraction({ customId: "rss list 3" });
            await new Rss().execute(interaction);

            expect(interaction.reply).toHaveBeenCalledWith({
                content: "That page is no longer available.",
                ephemeral: true,
            });
            expect(interaction.update).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN an invalid page token", () => {
        test.each([
            [ "rss list -1" ],
            [ "rss list abc" ],
            [ "rss list 1.5" ],
        ])("EXPECT '%s' to be rejected with an ephemeral error", async (customId) => {
            const interaction = createInteraction({ customId });
            await new Rss().execute(interaction);

            expect(interaction.reply).toHaveBeenCalledWith({
                content: "Invalid page.",
                ephemeral: true,
            });
            expect(fetchAllByGuildId).not.toHaveBeenCalled();
        });
    });
});
