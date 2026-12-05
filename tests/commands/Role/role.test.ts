import { ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import Role from "../../../src/commands/Role/role";
import { default as eRole } from "../../../src/database/entities/Role";

jest.mock("../../../src/database/entities/Role");

beforeEach(() => {
    jest.resetAllMocks();
});

function buildInteraction(serverRoles: { id: string, name: string }[]) {
    return {
        isChatInputCommand: jest.fn().mockReturnValue(true),
        guildId: "guildId",
        guild: {
            roles: {
                cache: {
                    find: jest.fn((predicate: (x: { id: string, name: string }) => boolean) => serverRoles.find(predicate)),
                },
            },
        },
        options: {
            getSubcommand: jest.fn().mockReturnValue("list"),
        },
        reply: jest.fn(),
    } as unknown as ChatInputCommandInteraction;
}

describe("execute", () => {
    describe("GIVEN subcommand is list", () => {
        test("EXPECT roles to be listed in alphabetical order, ignoring case", async () => {
            const serverRoles = [
                { id: "1", name: "Zebra" },
                { id: "2", name: "apple" },
                { id: "3", name: "Mango" },
                { id: "4", name: "banana" },
            ];

            (eRole.FetchAllByServerId as jest.Mock).mockResolvedValue(
                serverRoles.map(x => ({ RoleId: x.id })));

            const interaction = buildInteraction(serverRoles);

            await new Role().execute(interaction);

            expect(eRole.FetchAllByServerId).toHaveBeenCalledWith("guildId");
            expect(interaction.reply).toHaveBeenCalledTimes(1);

            const embed = (interaction.reply as jest.Mock).mock.calls[0][0].embeds[0] as EmbedBuilder;

            expect(embed.data.title).toBe("Roles");
            expect(embed.data.description).toBe("Roles: 4\n\napple\nbanana\nMango\nZebra");
        });

        test("EXPECT roles missing from the server to be left out", async () => {
            (eRole.FetchAllByServerId as jest.Mock).mockResolvedValue([
                { RoleId: "1" },
                { RoleId: "missing" },
                { RoleId: "2" },
            ]);

            const interaction = buildInteraction([
                { id: "1", name: "Role 10" },
                { id: "2", name: "Role 2" },
            ]);

            await new Role().execute(interaction);

            const embed = (interaction.reply as jest.Mock).mock.calls[0][0].embeds[0] as EmbedBuilder;

            expect(embed.data.description).toBe("Roles: 2\n\nRole 2\nRole 10");
        });

        test("EXPECT an empty list when the server has no roles", async () => {
            (eRole.FetchAllByServerId as jest.Mock).mockResolvedValue([]);

            const interaction = buildInteraction([]);

            await new Role().execute(interaction);

            const embed = (interaction.reply as jest.Mock).mock.calls[0][0].embeds[0] as EmbedBuilder;

            expect(embed.data.description).toBe("Roles: 0\n\n");
        });
    });
});
