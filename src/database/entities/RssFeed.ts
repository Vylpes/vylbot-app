import { Column, Entity } from "typeorm";
import BaseEntity from "../../contracts/BaseEntity";
import StringTools from "../../helpers/StringTools";
import AppDataSource from "../dataSources/appDataSource";

@Entity()
export default class RssFeed extends BaseEntity {
    constructor(guildId: string, feedUrl: string, channelId: string) {
        super();

        this.FeedId = StringTools.RandomString(5).toUpperCase();
        this.GuildId = guildId;
        this.FeedUrl = feedUrl;
        this.ChannelId = channelId;
        this.FailedAttempts = 0;
        this.Disabled = false;
    }

    @Column()
    GuildId: string;

    @Column()
    FeedId: string;

    @Column()
    FeedUrl: string;

    @Column()
    ChannelId: string;

    @Column({ nullable: true })
    LastFetchedItemGuid?: string;

    @Column({ type: "int", default: 0 })
    FailedAttempts: number;

    @Column({ type: "boolean", default: false })
    Disabled: boolean;

    public static async FetchAllByGuildId(guildId: string): Promise<RssFeed[] | null> {
        const repository = AppDataSource.getRepository(RssFeed);

        const all = await repository.find({ where: { GuildId: guildId } });

        return all;
    }

    public static async FetchByFeedId(feedId: string, guildId: string): Promise<RssFeed | null> {
        const repository = AppDataSource.getRepository(RssFeed);

        const single = await repository.findOne({ where: { FeedId: feedId, GuildId: guildId } });

        return single;
    }

    public static async FetchByUrlAndChannel(guildId: string, feedUrl: string, channelId: string): Promise<RssFeed | null> {
        const repository = AppDataSource.getRepository(RssFeed);

        const single = await repository.findOne({ where: { GuildId: guildId, FeedUrl: feedUrl, ChannelId: channelId } });

        return single;
    }

    public static async FetchAllEnabled(): Promise<RssFeed[]> {
        const repository = AppDataSource.getRepository(RssFeed);

        return repository.find({ where: { Disabled: false } });
    }
}
