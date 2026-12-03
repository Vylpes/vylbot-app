# RSS Feeds

VylBot can watch RSS (and Atom) feeds and post new items into a Discord channel. Feeds are managed per server with the `/rss` slash command.

## Permissions

| Who | Requirement |
|-----|-------------|
| Moderators using `/rss` | **Moderate Members** (`ModerateMembers`). The command is registered with this as its default member permission, so members without it don't see the command. Server admins can change who can use it under *Server Settings → Integrations → VylBot → /rss*. |
| Moderators using the list pagination buttons | **Moderate Members**. This is checked again when *Previous* or *Next* is clicked. |
| The bot, in each target channel | **View Channel**, **Send Messages** and **Embed Links**. Without these, new items and error notices can't be posted. |

`/rss` can only be used in a server, not in DMs. Each server can only see and manage its own feeds.

## Commands

| Command | Description |
|---------|-------------|
| `/rss add url:<url> channel:<channel>` | Subscribe a text or announcement channel to a feed. The bot fetches the feed first to check that it is valid, then replies with the new feed **ID**. |
| `/rss remove id:<id>` | Remove a subscription. |
| `/rss list` | List this server's subscriptions, 5 per page, with *Previous*/*Next* buttons. Disabled feeds are marked `[disabled]`. |
| `/rss test url:<url>` | Fetch and parse a feed without subscribing to it. Shows the feed title and item count, or the error. |
| `/rss disable id:<id>` | Pause a subscription without removing it. |
| `/rss enable id:<id>` | Resume a paused or auto-disabled subscription and reset its failure count. |

Feed IDs are 5-character codes such as `K3F9Q`, and they are not case-sensitive. Use `/rss list` to find them.

## How it works

- **Polling:** every enabled feed is checked every **15 minutes**.
- **No backlog on subscribe:** when a feed is added, the bot records the newest item it has. Only items published after that are posted, so subscribing doesn't flood the channel with old posts. If the feed is empty when added, the first check that finds items records the newest one without posting it, and items after that are posted as normal.
- **Posting order:** new items are posted oldest-first, as one embed per item. Each embed has the item title (linked), the feed title, a snippet of up to 4000 characters and the publish date. If the item has an image, it is shown as the large embed image (see *Item images* below).
- **Item images:** the image is taken from the first usable source in this order: an `<enclosure>` with an `image/*` type, `<media:content>` (with `medium="image"`, an `image/*` type, or no type), `<media:thumbnail>`, then the first `<img src="...">` in the item's HTML content. Only absolute `http`/`https` URLs of up to 2048 characters are used; anything else (relative paths, other schemes, longer URLs) is skipped and the next source is tried. Items without a usable image are posted without one.
- **Item identity:** items are tracked by `<guid>`, or by `<link>` when there is no guid, or by title and publish date when there is neither.
- **Rotated feeds:** if the last-seen item has dropped out of the feed, which happens with busy feeds that keep only a few items, at most the **10** newest items are posted. This prevents a flood.
- **Duplicates:** the same URL can't be added twice to the same channel. It can be added to different channels.
- **Overlapping checks:** if a check is still running when the next one is due (for example, many slow feeds), the next one is skipped, so items are never posted twice.

## Errors and auto-disable

- Each fetch has a **10 second** timeout, and a failed fetch is retried **once** before the check counts as a failure.
- On a failure, the bot posts an **RSS Feed Error** embed to the feed's channel. The embed shows the feed ID, the URL, the error and the failure count (for example `2/5`).
- After **5 consecutive failures** the feed is **automatically disabled**, and the error embed says so. Fix the problem (check it with `/rss test`), then run `/rss enable id:<id>`.
- A successful check resets the failure count to 0.
- Only `http://` and `https://` URLs of up to **2048** characters are accepted.
- Feeds on private or internal addresses (localhost, `10.x`, `172.16–31.x`, `192.168.x`, link-local `169.254.x`, IPv6 loopback/unique-local/link-local, and so on) are refused. This also applies to hostnames that resolve to such addresses and to redirects.

## Example configurations

```text
# Project release announcements into an announcements channel
/rss add url:https://git.vylpes.xyz/RabbitLabs/vylbot-app/releases.rss channel:#announcements

# A news/blog feed into a general news channel
/rss add url:https://blog.example.com/feed.xml channel:#news

# A subreddit (Reddit serves Atom feeds at /.rss)
/rss add url:https://www.reddit.com/r/discordapp/.rss channel:#reddit

# A YouTube channel's uploads
/rss add url:https://www.youtube.com/feeds/videos.xml?channel_id=<CHANNEL_ID> channel:#videos

# The same feed in two channels is allowed
/rss add url:https://blog.example.com/feed.xml channel:#staff-news
```

A typical workflow:

1. `/rss test url:https://blog.example.com/feed.xml` checks that the bot can read the feed.
2. `/rss add url:https://blog.example.com/feed.xml channel:#news` replies with an ID, for example `K3F9Q`.
3. `/rss list` shows `K3F9Q: #news https://blog.example.com/feed.xml`.
4. `/rss disable id:K3F9Q` pauses the feed temporarily, and `/rss enable id:K3F9Q` resumes it.
5. `/rss remove id:K3F9Q` unsubscribes.

## Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| `Invalid RSS feed URL` | The URL isn't `http(s)://`, or it is malformed. |
| `RSS feed URL points to a private or internal address` | The feed is hosted on a LAN, loopback or other internal address, which the bot doesn't fetch from. |
| `Failed to fetch or parse RSS feed: Status code 404` (or 403, 500, …) | The URL is wrong, or the site is blocking or failing the request. |
| `Failed to fetch or parse RSS feed: …` mentioning XML or a non-feed error | The URL is a web page, not a feed. Look for the site's RSS/Atom link. |
| Feed added but nothing posts | No new items have been published since it was added. Checks run every 15 minutes. |
| Feed shows `[disabled]` in `/rss list` | It was disabled manually, or automatically after 5 failures. Use `/rss enable`. |
| Error embeds stop appearing but no items post | The bot has lost permission to post in that channel. Check its channel permissions. |

## Developer notes

| Component | File |
|-----------|------|
| Slash command | `src/commands/rss.ts` |
| List pagination buttons (`rss list <page>`) | `src/buttonEvents/rss.ts` |
| Fetching, parsing, new-item detection, embeds, item images (`GetItemImageUrl`) | `src/helpers/RssFeedHelper.ts` |
| 15-minute poller | `src/timers/RssTimer.ts`, registered in `src/client/client.ts` |
| Entity / table `rss_feed` | `src/database/entities/RssFeed.ts` |
| Migrations | `src/database/migrations/3.4.0/`, SQL in `database/3.4.0/` |

Tunables are exported from `RssFeedHelper.ts`: `RSS_LIST_PAGE_SIZE` (5), `RSS_FETCH_RETRY_COUNT` (1) and `RSS_MAX_FAILED_ATTEMPTS` (5) and `RSS_MAX_URL_LENGTH` (2048). The fetch timeout (10s) and the rotated-feed cap (10) are module constants there.

The bot logs RSS activity to the console with an `RSS:` prefix. This includes each run, fetches, retries, posts, failure counts and manual enable/disable.

### Tests

| Area | Test file |
|------|-----------|
| Parser service | `tests/helpers/RssFeedHelper.test.ts`, `tests/helpers/RssFeedHelper.list.test.ts` |
| Entity queries | `tests/database/entites/RssFeed.test.ts` |
| Command | `tests/commands/rss.test.ts` |
| Buttons | `tests/buttonEvents/rss.test.ts` |
| Timer | `tests/timers/RssTimer.test.ts` |
| End-to-end flow | `tests/integration/rss.test.ts` |

The end-to-end test runs the real command, helper, `rss-parser` and timer against XML fixtures, using an in-memory repository in place of the database.

```bash
yarn test
```
