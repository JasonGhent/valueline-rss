# valueline-rss

An unofficial RSS 2.0 feed for Value Line's daily
[Stock Market Today](https://www.valueline.com/markets/articles) updates, which have no
official feed. One item per post, with the full article text, published via GitHub Pages.

## Output

- Feed: `https://<owner>.github.io/valueline-rss/valueline.xml`
- Index: `https://<owner>.github.io/valueline-rss/`

## How it works

`src/build.mjs` (Node) fetches the "Market Daily Updates" list (the 10 newest posts),
then each post page, and pulls the featured article's byline and body. The body is
Word-pasted HTML, so nested styled `<span>`s, `style` attributes and `&nbsp;` spacer
paragraphs are stripped. A post whose page can't be fetched or parsed is still
published, linking out instead of carrying full text.

`.github/workflows/build.yml` runs it weekdays at 15:00 UTC (posts go up before the
9:30 ET open) on a GitHub-hosted runner and deploys `public/` to GitHub Pages.

### A note on dates

The list gives calendar dates only, so `pubDate` is that day at 12:00 UTC (about
08:00 ET, before the open). Item identity is the post's URL slug
(`valueline:stock-market-today-october-23,-2026`).

## Setup

1. Create the GitHub repo and push this directory.
2. Repo **Settings → Pages → Source: GitHub Actions**, and set the repo variable
   `PUBLISH_PAGES=true`.
3. Run the **Build & publish Value Line RSS** workflow once (Actions tab → Run
   workflow), or wait for the weekday cron.
4. Subscribe your reader to `https://<owner>.github.io/valueline-rss/valueline.xml`.
