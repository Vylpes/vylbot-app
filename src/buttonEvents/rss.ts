import { ButtonInteraction, PermissionFlagsBits } from "discord.js";
import RssFeed from "../database/entities/RssFeed";
import RssFeedHelper from "../helpers/RssFeedHelper";
import { ButtonEvent } from "../type/buttonEvent";

export default class Rss extends ButtonEvent {
    public override async execute(interaction: ButtonInteraction): Promise<void> {
        const action = interaction.customId.split(" ")[1];

        switch (action) {
            case "list":
                await this.ListFeeds(interaction);
                break;
            default:
                await interaction.reply({
                    content: "Subaction doesn't exist.",
                    ephemeral: true,
                });
        }
    }

    private async ListFeeds(interaction: ButtonInteraction): Promise<void> {
        if (!interaction.guildId) {
            await interaction.reply({
                content: "This command can only be used in a server.",
                ephemeral: true,
            });
            return;
        }

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
            await interaction.reply({
                content: "You do not have permission to manage RSS feeds.",
                ephemeral: true,
            });
            return;
        }

        const pageToken = interaction.customId.split(" ")[2];
        const page = Number(pageToken);

        if (!Number.isInteger(page) || page < 0) {
            await interaction.reply({
                content: "Invalid page.",
                ephemeral: true,
            });
            return;
        }

        const feeds = await RssFeed.FetchAllByGuildId(interaction.guildId) ?? [];
        const result = RssFeedHelper.GenerateListPage(feeds, page);

        if (!result) {
            await interaction.reply({
                content: "That page is no longer available.",
                ephemeral: true,
            });
            return;
        }

        await interaction.update({
            embeds: [ result.embed ],
            components: [ result.row ],
        });
    }
}
