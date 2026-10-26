// Scrape Value Line's "Market Daily Updates" list (https://www.valueline.com/markets/articles)
// and publish an RSS 2.0 feed with the full text of each "Stock Market Today" post,
// written to public/valueline.xml + index.html. Value Line has no official feed.
import { writeFile, mkdir } from "node:fs/promises";

const BASE = "https://www.valueline.com";
const LIST = process.env.VALUELINE_LIST_URL ?? `${BASE}/markets/articles`;
const SELF = process.env.FEED_SELF_URL ?? ""; // public URL of the published feed, for <atom:self>
const MAX_ITEMS = Number(process.env.VALUELINE_MAX_ITEMS ?? 10); // one list page
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36";

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const esc = (s) => xml(s).replace(/"/g, "&quot;");
const cdata = (h) => `<![CDATA[${String(h).replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchHtml(url, looksRight, what) {
  const tries = 3;
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const resp = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" } });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      if (!looksRight(text)) throw new Error(`response was not the ${what}`);
      return text;
    } catch (e) {
      last = e.message;
      console.warn(`${what} fetch attempt ${i + 1}/${tries} failed: ${last}`);
      if (i < tries - 1) await sleep(2000 * (i + 1));
    }
  }
  throw new Error(`${what} fetch failed after ${tries} attempts: ${last}`);
}

// <li class="article-item"><div class="date">October 23, 2026</div><a href="...">Title</a></li>
function parseList(html) {
  const items = [];
  for (const m of html.matchAll(/<li class="article-item">\s*<div class="date">([^<]+)<\/div>\s*<a href="([^"]+)">([^<]+)<\/a>/g)) {
    const [, dateStr, href, title] = m;
    items.push({ dateStr: dateStr.trim(), link: new URL(href, BASE).href, title: decode(title.trim()) });
  }
  return items;
}

function decode(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "’");
}

// The featured <article> on a post page holds the byline and the Word-pasted body:
//   <h3>Title</h3><p>Author | <span class="js-format-date">10/23/2026</span></p><div>…body…</div>
function parseArticle(html) {
  const m = html.match(/<h2>Featured Article:<\/h2>\s*<article>([\s\S]*?)<\/article>/);
  if (!m) return null;
  const art = m[1];
  const author = art.match(/<p>([^<|]+?)\s*\|\s*<span class="js-format-date">/)?.[1]?.trim() ?? "";
  const body = art.match(/<\/p>\s*<div>([\s\S]*)<\/div>\s*$/)?.[1] ?? "";
  return { author: decode(author), body: cleanBody(body) };
}

// Strip the Word paste cruft (nested styled <span>s, style attrs, &nbsp; spacer paragraphs).
function cleanBody(h) {
  return h
    .replace(/<\/?span[^>]*>/g, "")
    .replace(/\s(style|class)="[^"]*"/g, "")
    .replace(/<p>(\s|&nbsp;)*<\/p>/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

// List dates are calendar days ("October 23, 2026"). Posts go up before the 9:30 ET
// open, so date each at 08:00 ET (12:00 UTC is close enough across DST).
function pubDate(dateStr) {
  const d = new Date(`${dateStr} 12:00:00 UTC`);
  if (Number.isNaN(d.getTime())) throw new Error(`unparseable list date: ${dateStr}`);
  return d;
}

const listHtml = await fetchHtml(LIST, (t) => t.includes('class="article-item"'), "article list");
const list = parseList(listHtml).slice(0, MAX_ITEMS);
if (!list.length) throw new Error("parsed 0 articles from the list — refusing to publish an empty feed");

const items = [];
for (const it of list) {
  let art = null;
  try {
    art = parseArticle(await fetchHtml(it.link, (t) => t.includes("Featured Article:"), "article"));
  } catch (e) {
    console.warn(`${it.link}: ${e.message} — publishing without full text`);
  }
  const body = art?.body || `<p><a href="${esc(it.link)}">Read on Value Line &raquo;</a></p>`;
  items.push({ ...it, id: `valueline:${new URL(it.link).pathname.split("/").pop()}`, date: pubDate(it.dateStr), author: art?.author ?? "", body });
  await sleep(500);
}

const itemXml = items
  .map((it) =>
    [
      "    <item>",
      `      <title>${xml(it.title)}</title>`,
      `      <link>${xml(it.link)}</link>`,
      `      <guid isPermaLink="false">${xml(it.id)}</guid>`,
      `      <pubDate>${it.date.toUTCString()}</pubDate>`,
      ...(it.author ? [`      <dc:creator>${xml(it.author)}</dc:creator>`] : []),
      `      <description>${cdata(it.body)}</description>`,
      "    </item>",
    ].join("\n"),
  )
  .join("\n");

const now = new Date().toUTCString();
const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Value Line: Stock Market Today</title>
    <link>${LIST}</link>
${SELF ? `    <atom:link href="${xml(SELF)}" rel="self" type="application/rss+xml" />\n` : ""}    <description>Value Line's daily pre-market "Stock Market Today" updates, as an RSS feed (unofficial).</description>
    <language>en-us</language>
    <generator>valueline-rss</generator>
    <lastBuildDate>${now}</lastBuildDate>
${itemXml}
  </channel>
</rss>
`;

await mkdir("public", { recursive: true });
await writeFile("public/valueline.xml", feed, "utf8");
await writeFile(
  "public/index.html",
  `<!doctype html><meta charset="utf-8"><title>valueline-rss</title>
<body style="font:15px/1.5 system-ui,sans-serif;max-width:700px;margin:3rem auto;padding:0 1rem">
<h1>valueline-rss</h1>
<p>An unofficial RSS 2.0 feed for Value Line's <a href="${LIST}">Stock Market Today</a> daily updates, with full text.</p>
<p>Feed: <a href="./valueline.xml">valueline.xml</a> — ${items.length} posts (latest: ${xml(items[0].title)}), updated ${now}.</p>
</body>`,
  "utf8",
);
console.log(`Wrote public/valueline.xml (${items.length} posts, latest: ${items[0].title})`);
