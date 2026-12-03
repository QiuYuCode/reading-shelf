import { getStore } from "@netlify/blobs";
import catalog from "../../public/books/catalog.json" with { type: "json" };

const books = new Set(catalog.map(({ id }) => id));
const pagesOrigin = "https://qiuyucode.github.io";

export const config = {
  path: "/api/book-stats",
  rateLimit: {
    windowLimit: 90,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
  },
};

async function totals(store, book) {
  const prefix = `events/${book}/`;
  const counts = { reads: 0, downloads: 0 };
  for await (const page of store.list({ prefix, paginate: true })) {
    for (const entry of page.blobs) {
      if (entry.key.startsWith(`${prefix}read/`)) counts.reads += 1;
      if (entry.key.startsWith(`${prefix}download/`)) counts.downloads += 1;
    }
  }
  return counts;
}

export default async function bookStats(request) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const allowed = origin === url.origin || origin === pagesOrigin;
  const headers = {
    "Cache-Control": "no-store",
    Vary: "Origin",
    ...(allowed ? { "Access-Control-Allow-Origin": origin } : {}),
  };
  const reply = (data, status = 200) => Response.json(data, { status, headers });
  if (request.method === "OPTIONS" && allowed) {
    return new Response(null, {
      status: 204,
      headers: { ...headers, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" },
    });
  }
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST, OPTIONS" } });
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

    await store.set(`events/${book}/${type}/${id}`, "1");
    return reply(await totals(store, book));
  } catch (error) {
    console.error("Could not access book statistics", error.name);
    return reply({ error: "Statistics temporarily unavailable" }, 503);
  }
}
