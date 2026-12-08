import { ChatInputCommandInteraction, EmbedBuilder, PermissionsBitField, SlashCommandBuilder } from "discord.js";
import Hackban from "../../src/commands/hackban";
import Audit from "../../src/database/entities/Audit";
import { AuditType } from "../../src/constants/AuditType";
import SettingsHelper from "../../src/helpers/SettingsHelper";

jest.mock("../../src/database/entities/Audit");
jest.mock("../../src/helpers/SettingsHelper");

const USER_ID = "123456789012345678";

beforeEach(() => {
    jest.resetAllMocks();
});

function buildInteraction(options: { userId?: string, reason?: string | null, guildId?: string | null } = {}) {
    const channel = { name: "mod-logs", send: jest.fn() };

    const user = {
        id: USER_ID,
        tag: "baduser",
        avatarURL: jest.fn().mockReturnValue("https://avatar.url"),
    };

    const interaction = {
        isChatInputCommand: jest.fn().mockReturnValue(true),
        guildId: options.guildId === undefined ? "guildId" : options.guildId,
        guild: {
            bans: {
                create: jest.fn().mockResolvedValue(undefined),
            },
            channels: {
                cache: {
                    find: jest.fn((predicate: (x: { name: string }) => boolean) => [ channel ].find(predicate)),
                },
            },
        },
        client: {
            users: {
                fetch: jest.fn().mockResolvedValue(user),
            },
        },
        user: {
            id: "moderatorId",
        },
        options: {
            getString: jest.fn((name: string) => {
                if (name == "userid") return options.userId ?? USER_ID;
                if (name == "reason") return options.reason === undefined ? "Being bad" : options.reason;
                return null;
            }),
        },
        reply: jest.fn(),
    };

    return {
        interaction: interaction as unknown as ChatInputCommandInteraction,
        mocks: interaction,
        channel,
        user,
    };
}

describe("constructor", () => {
    test("EXPECT command to be configured correctly", () => {
        const command = new Hackban();

        expect(command.CommandBuilder).toBeInstanceOf(SlashCommandBuilder);

        const json = (command.CommandBuilder as SlashCommandBuilder).toJSON();

        expect(json.name).toBe("hackban");
        expect(json.description).toBe("Ban a user by their id, even if they are not in the server");
        expect(json.default_member_permissions).toBe(PermissionsBitField.Flags.BanMembers.toString());
        expect(json.options).toHaveLength(2);
        expect(json.options![0].name).toBe("userid");
        expect(json.options![0].required).toBe(true);
        expect(json.options![1].name).toBe("reason");
        expect(json.options![1].required).toBeFalsy();
    });
});

describe("execute", () => {
    describe("GIVEN a valid user id and reason", () => {
        test("EXPECT the user to be banned, audited, replied to and logged", async () => {
            (SettingsHelper.GetSetting as jest.Mock).mockResolvedValue("mod-logs");

            const { interaction, mocks, channel } = buildInteraction();

            await new Hackban().execute(interaction);

            expect(mocks.client.users.fetch).toHaveBeenCalledWith(USER_ID);
            expect(mocks.guild.bans.create).toHaveBeenCalledWith(USER_ID, { reason: "Being bad" });

            expect(Audit).toHaveBeenCalledWith(USER_ID, AuditType.Ban, "Being bad", "moderatorId", "guildId");
            const auditInstance = (Audit as unknown as jest.Mock).mock.instances[0];
            expect(auditInstance.Save).toHaveBeenCalledTimes(1);

            expect(mocks.reply).toHaveBeenCalledWith("Successfully banned user.");

            expect(SettingsHelper.GetSetting).toHaveBeenCalledWith("channels.logs.mod", "guildId");
            expect(channel.send).toHaveBeenCalledTimes(1);

            const embed = channel.send.mock.calls[0][0].embeds[0] as EmbedBuilder;

            expect(embed.data.title).toBe("Member Banned");
            expect(embed.data.description).toBe(`<@${USER_ID}> \`baduser\``);
            expect(embed.data.thumbnail?.url).toBe("https://avatar.url");
            expect(embed.data.fields).toEqual([
                { name: "Moderator", value: "<@moderatorId>" },
                { name: "Reason", value: "Being bad" },
            ]);
        });
    });

    describe("GIVEN no reason is given", () => {
        test("EXPECT the ban to have no reason and the audit to show none", async () => {
            const { interaction, mocks } = buildInteraction({ reason: null });

            await new Hackban().execute(interaction);

            expect(mocks.guild.bans.create).toHaveBeenCalledWith(USER_ID, { reason: undefined });
            expect(Audit).toHaveBeenCalledWith(USER_ID, AuditType.Ban, "*none*", "moderatorId", "guildId");
            expect(mocks.reply).toHaveBeenCalledWith("Successfully banned user.");
        });
    });

    describe("GIVEN the mod log channel is not set up", () => {
        test("EXPECT the user to still be banned and replied to", async () => {
            (SettingsHelper.GetSetting as jest.Mock).mockResolvedValue(null);

            const { interaction, mocks, channel } = buildInteraction();

            await new Hackban().execute(interaction);

            expect(mocks.guild.bans.create).toHaveBeenCalledTimes(1);
            expect(mocks.reply).toHaveBeenCalledWith("Successfully banned user.");
            expect(channel.send).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN the user id is not a valid id", () => {
        test("EXPECT an error reply and no ban", async () => {
            const { interaction, mocks } = buildInteraction({ userId: "not-an-id" });

            await new Hackban().execute(interaction);

            expect(mocks.reply).toHaveBeenCalledWith("Invalid user id.");
            expect(mocks.client.users.fetch).not.toHaveBeenCalled();
            expect(mocks.guild.bans.create).not.toHaveBeenCalled();
            expect(Audit).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN the user does not exist", () => {
        test("EXPECT an error reply and no ban", async () => {
            const { interaction, mocks } = buildInteraction();
            mocks.client.users.fetch.mockRejectedValue(new Error("Unknown User"));

            await new Hackban().execute(interaction);

            expect(mocks.reply).toHaveBeenCalledWith("User not found.");
            expect(mocks.guild.bans.create).not.toHaveBeenCalled();
            expect(Audit).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN the ban fails", () => {
        test("EXPECT an error reply and no audit", async () => {
            const { interaction, mocks } = buildInteraction();
            mocks.guild.bans.create.mockRejectedValue(new Error("Missing Permissions"));

            await new Hackban().execute(interaction);

            expect(mocks.reply).toHaveBeenCalledWith("Unable to ban user. Please check my permissions and try again.");
            expect(Audit).not.toHaveBeenCalled();
        });
    });

    describe("GIVEN the command is not run in a server", () => {
        test("EXPECT nothing to happen", async () => {
            const { interaction, mocks } = buildInteraction({ guildId: null });

            await new Hackban().execute(interaction);

            expect(mocks.reply).not.toHaveBeenCalled();
            expect(mocks.guild.bans.create).not.toHaveBeenCalled();
        });
    });
});
