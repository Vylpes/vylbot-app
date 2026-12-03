import { CacheType, ChatInputCommandInteraction, EmbedBuilder, GuildBasedChannel, PermissionsBitField, SlashCommandBuilder } from "discord.js";
import { Command } from "../../../type/command";
import { default as eLobby } from "../../../database/entities/501231711271780357/Lobby";
import EmbedColours from "../../../constants/EmbedColours";

export default class ListLobby extends Command {
    constructor() {
        super();

        this.CommandBuilder = new SlashCommandBuilder()
            .setName('listlobby')
            .setDescription('Lists all channels set up as lobbies')
            .setDefaultMemberPermissions(PermissionsBitField.Flags.ModerateMembers);
    }

    public override async execute(interaction: ChatInputCommandInteraction<CacheType>) {
        if (!interaction.guild) {
            await interaction.reply('Guild not found.');
            return;
        }

        const channels: eLobby[] = [];

        for (const channel of interaction.guild.channels.cache.map(x => x)) {
            const lobby = await eLobby.FetchOneByChannelId(channel.id);

            if (lobby) {
                channels.push(lobby);
            }
        }

        const embed = new EmbedBuilder()
            .setColor(EmbedColours.Ok)
            .setTitle("Lobbies")
            .setDescription(`Channels: ${channels.length}`);

        for (const lobby of channels) {
            embed.addFields([
                {
                    name: `# ${lobby.Name}`,
                    value: `Last Used: ${lobby.LastUsed}`
                }
            ]);
        }

        await interaction.reply({ embeds: [ embed ]});
    }
}