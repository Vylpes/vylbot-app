import { ChatInputCommandInteraction, SlashCommandOptionsOnlyBuilder, SlashCommandSubcommandsOnlyBuilder } from "discord.js";

export type CommandBuilder = SlashCommandOptionsOnlyBuilder | SlashCommandSubcommandsOnlyBuilder;

export abstract class Command {
    public CommandBuilder: CommandBuilder;

    public abstract execute(interaction: ChatInputCommandInteraction): Promise<void> | void;
}
