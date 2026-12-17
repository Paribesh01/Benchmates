// Read a public web page as text. Read-only, so Bots can use it without an approval; addresses on
// this machine or the private network are refused, also after redirects or through DNS.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

const blocked = new net.BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) blocked.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of [["::", 127], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const)
  blocked.addSubnet(ip, bits, "ipv6");

export function isPrivate(ip: string): boolean {
  return blocked.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
}

const refuse = () => new Error("that address is on a private network");

const MAX_BYTES = 2_000_000;
const MAX_CHARS = 7_000; // about 2,000 tokens: small enough for free-tier rate limits

function get(url: URL, signal: AbortSignal): Promise<{ status: number; location?: string; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    if (url.protocol !== "http:" && url.protocol !== "https:") return reject(new Error("only http and https links work"));
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) && isPrivate(host)) return reject(refuse());
    const req = (url.protocol === "https:" ? https : http).get(
      url,
      {
        signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; BotReader/1.0)", accept: "text/html,*/*;q=0.8", "accept-encoding": "identity" },
        // Check the very address the socket connects to.
        lookup: (name, options, cb) =>
          dns.lookup(name, { ...options, all: true }, (err, addrs) => {
            if (err) return cb(err, "", 0);
            if (addrs.some((a) => isPrivate(a.address))) return cb(refuse(), "", 0);
            if (options.all) return cb(null, addrs);
            cb(null, addrs[0]!.address, addrs[0]!.family);
          }),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () =>
          resolve({
            status: res.statusCode ?? 0,
            location: res.headers.location,
            type: res.headers["content-type"] ?? "",
            body: Buffer.concat(chunks).toString("utf8"),
          });
        res.on("data", (c: Buffer) => {
          chunks.push(c);
          size += c.length;
          if (size > MAX_BYTES) {
            done();
            res.destroy();
          }
        });
        res.on("end", done);
        res.on("error", reject);
      },
    );
    req.on("error", reject);
  });
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", hellip: "…" };
const decode = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

export function htmlToText(html: string, base: URL): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|head|template)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<a\b[^>]*?href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
      const name = label.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      // Keep links that look like headlines, so the Bot can cite and follow them.
      return name.length > 25 && URL.canParse(href, base) ? `${name} (${new URL(decode(href), base).href})` : name;
    })
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decode(text).replace(/[ \t\r\f\v]+/g, " ").replace(/ ?\n[ \n]*/g, "\n").trim();
}

/** RSS and Atom: one line per story instead of raw XML. */
export function feedToText(xml: string): string {
  const field = (item: string, tag: string) =>
    decode(decode((new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(item)?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, "")))
      .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)].slice(0, 25).map(([, , item]) => {
    const link = field(item!, "link") || (/<link\b[^>]*href="([^"]+)"/i.exec(item!)?.[1] ?? "");
    const about = field(item!, "description").slice(0, 140);
    const title = field(item!, "title");
    return [
      `- ${title}`,
      field(item!, "pubDate") || field(item!, "updated"),
      link.length <= 200 ? link : "", // some feeds have huge redirect links
      about.startsWith(title.slice(0, 40)) ? "" : about,
    ].filter(Boolean).join(" | ");
  }).join("\n");
}

export async function readPage(link: string, signal?: AbortSignal): Promise<{ url: string; title?: string; text: string; truncated?: boolean }> {
  if (!URL.canParse(link)) throw new Error("url must be a full link, like https://example.com/page");
  const timeout = AbortSignal.timeout(20_000);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let url = new URL(link);
  for (let hop = 0; hop < 6; hop++) {
    const res = await get(url, stop);
    if (res.status >= 300 && res.status < 400 && res.location) {
      url = new URL(res.location, url);
      continue;
    }
    if (res.status >= 400) throw new Error(`the site answered HTTP ${res.status}`);
    if (!/text|json|xml|^$/.test(res.type)) throw new Error(`not a readable page (${res.type})`);
    const html = /html/.test(res.type);
    const text = html ? htmlToText(res.body, url) : /<(rss|feed|rdf:RDF)\b/.test(res.body.slice(0, 2000)) ? feedToText(res.body) : res.body;
    const title = html ? decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(res.body)?.[1]?.trim() ?? "") : "";
    return { url: url.href, ...(title && { title }), text: text.slice(0, MAX_CHARS), ...(text.length > MAX_CHARS && { truncated: true }) };
  }
  throw new Error("too many redirects");
}
