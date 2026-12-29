import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchTmapi1688ItemDetail, TmapiConfigError, TmapiError } from "./tmapi";

const originalToken = process.env.TMAPI_TOKEN;
const originalBaseUrl = process.env.TMAPI_BASE_URL;

afterEach(() => {
  if (originalToken === undefined) delete process.env.TMAPI_TOKEN;
  else process.env.TMAPI_TOKEN = originalToken;
  if (originalBaseUrl === undefined) delete process.env.TMAPI_BASE_URL;
  else process.env.TMAPI_BASE_URL = originalBaseUrl;
});

describe("TMAPI 1688 item detail client", () => {
  it("fails honestly when TMAPI_TOKEN is missing", async () => {
    delete process.env.TMAPI_TOKEN;
    await expect(fetchTmapi1688ItemDetail("123456789012")).rejects.toBeInstanceOf(TmapiConfigError);
  });

  it("sends the server-only token in the apikey header and returns JSON", async () => {
    process.env.TMAPI_TOKEN = "test-tmapi-token";
    process.env.TMAPI_BASE_URL = "https://api.tmapi.top/1688";
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ code: 200, data: { title: "Item" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const result = await fetchTmapi1688ItemDetail("123456789012", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ code: 200, data: { title: "Item" } });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.tmapi.top/1688/item_detail?item_id=123456789012&language=zh");
    expect((init.headers as Record<string, string>).apikey).toBe("test-tmapi-token");
    expect(init.method).toBe("GET");
  });

  it("surfaces TMAPI error messages and invalid JSON", async () => {
    process.env.TMAPI_TOKEN = "test-tmapi-token";
    const errorFetch = vi.fn(async () =>
      new Response(JSON.stringify({ code: 401, msg: "Invalid apikey" }), { status: 401 }),
    );
    await expect(
      fetchTmapi1688ItemDetail("123456789012", {
        fetchImpl: errorFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/Invalid apikey/);

    const badJsonFetch = vi.fn(async () => new Response("not json", { status: 200 }));
    await expect(
      fetchTmapi1688ItemDetail("123456789012", {
        fetchImpl: badJsonFetch as unknown as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(TmapiError);
  });

  it("rejects malformed offer IDs before fetching", async () => {
    process.env.TMAPI_TOKEN = "test-tmapi-token";
    await expect(fetchTmapi1688ItemDetail("abc")).rejects.toBeInstanceOf(TmapiError);
  });
});
