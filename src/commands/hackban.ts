import { Command } from "../type/command";
import Audit from "../database/entities/Audit";
import { AuditType } from "../constants/AuditType";
import { ChatInputCommandInteraction, EmbedBuilder, PermissionsBitField, SlashCommandBuilder, TextChannel, User } from "discord.js";
import EmbedColours from "../constants/EmbedColours";
import SettingsHelper from "../helpers/SettingsHelper";

export default class Hackban extends Command {
    constructor() {
        super();

        this.CommandBuilder = new SlashCommandBuilder()
            .setName("hackban")
            .setDescription("Ban a user by their id, even if they are not in the server")
            .setDefaultMemberPermissions(PermissionsBitField.Flags.BanMembers)
            .addStringOption(option =>
                option
                    .setName("userid")
                    .setDescription("The id of the user")
                    .setRequired(true))
            .addStringOption(option =>
                option
                    .setName("reason")
                    .setDescription("The reason"));
    }

    public override async execute(interaction: ChatInputCommandInteraction) {
        if (!interaction.isChatInputCommand()) return;
        if (!interaction.guildId) return;
        if (!interaction.guild) return;

        const userId = interaction.options.getString("userid", true).trim();
        const reasonInput = interaction.options.getString("reason");
        const reason = reasonInput ? reasonInput : "*none*";

        if (!/^\d{17,20}$/.test(userId)) {
            await interaction.reply("Invalid user id.");
            return;
        }

        let user: User;

        try {
            user = await interaction.client.users.fetch(userId);
        } catch {
            await interaction.reply("User not found.");
            return;
        }

        try {
            await interaction.guild.bans.create(userId, { reason: reasonInput ?? undefined });
        } catch {
            await interaction.reply("Unable to ban user. Please check my permissions and try again.");
            return;
        }

        const audit = new Audit(userId, AuditType.Ban, reason, interaction.user.id, interaction.guildId);
        await audit.Save(Audit, audit);

        await interaction.reply("Successfully banned user.");

        const channelName = await SettingsHelper.GetSetting("channels.logs.mod", interaction.guildId);

        if (!channelName) return;

        const channel = interaction.guild.channels.cache.find(x => x.name == channelName) as TextChannel;

        if (!channel) return;

        const logEmbed = new EmbedBuilder()
            .setColor(EmbedColours.Ok)
            .setTitle("Member Banned")
            .setDescription(`<@${user.id}> \`${user.tag}\``)
            .setThumbnail(user.avatarURL())
            .addFields([
                {
                    name: "Moderator",
                    value: `<@${interaction.user.id}>`,
                },
                {
                    name: "Reason",
                    value: reason,
                },
            ]);

        await channel.send({ embeds: [ logEmbed ]});
    }
}
