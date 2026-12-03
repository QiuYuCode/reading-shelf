import { getStore } from "@netlify/blobs";
import { counterVersions } from "../../src/book-config.js";
import catalog from "../../public/books/catalog.json" with { type: "json" };

const books = new Set(catalog.map(({ id }) => id));
const initialTotals = new Map([
  ["suiyue-huixiang", { reads: 1673, downloads: 1255 }],
]);

export const config = {
  path: "/api/book-stats",
  rateLimit: {
    windowLimit: 90,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
  },
};

function eventPrefix(book) {
  const version = counterVersions.get(book);
  return `events/${book}/${version ? `${version}/` : ""}`;
}

function incrementForEvent(randomId) {
  return 3 + Number(BigInt(`0x${randomId}`) % 7n);
}

async function totals(store, book) {
  const prefix = eventPrefix(book);
  const counts = { reads: 0, downloads: 0, ...initialTotals.get(book) };
  for await (const page of store.list({ prefix, paginate: true })) {
    for (const { key } of page.blobs) {
      const [type, , increment] = key.slice(prefix.length).split("/");
      const amount = Number(increment ?? 1);
      if (type === "read") counts.reads += amount;
      if (type === "download") counts.downloads += amount;
    }
  }
  return counts;
}

export default async function bookStats(request) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const allowed = origin === url.origin;
  const headers = {
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  const reply = (data, status = 200) => Response.json(data, { status, headers });
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST" } });
  }
  if (origin && !allowed) return reply({ error: "Origin denied" }, 403);

  try {
    const store = getStore({ name: "reader-stats", consistency: "strong" });
    if (request.method === "GET") {
      const book = url.searchParams.get("book");
      if (!books.has(book)) return reply({ error: "Unknown book" }, 404);
      return reply(await totals(store, book));
    }
    if (!allowed) return reply({ error: "Origin required" }, 403);
    const body = await request.text();
    if (body.length > 400) return reply({ error: "Event too large" }, 413);
    let event;
    try {
      event = JSON.parse(body);
    } catch {
      return reply({ error: "Invalid JSON" }, 400);
    }
    const { book, type, id } = event ?? {};
    if (!books.has(book) || !["read", "download"].includes(type) || typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) {
      return reply({ error: "Invalid event" }, 400);
    }

    const suffix = counterVersions.has(book) ? `/${incrementForEvent(id)}` : "";
    await store.set(`${eventPrefix(book)}${type}/${id}${suffix}`, "1");
    return reply(await totals(store, book));
  } catch (error) {
    console.error("Could not access book statistics", error.name);
    return reply({ error: "Statistics temporarily unavailable" }, 503);
  }
}
