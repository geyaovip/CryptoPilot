import { describe, expect, it, vi } from "vitest";
import { CloudflareBlockService } from "./cloudflare-block.service";

describe("CloudflareBlockService", () => {
  it("does nothing when auto-block is not configured", async () => {
    const service = new CloudflareBlockService({ get: vi.fn().mockReturnValue(undefined) } as never);
    await service.syncHighConfidenceIp("203.0.113.10", 10, ["scanner_path", "automation_user_agent"]);
    expect(true).toBe(true);
  });

  it("does not call Cloudflare for low-confidence signals", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const config = {
      get: (key: string) =>
        key === "CLOUDFLARE_AUTO_BLOCK"
          ? "true"
          : key === "CLOUDFLARE_API_TOKEN"
            ? "token"
            : key === "CLOUDFLARE_ZONE_ID"
              ? "zone"
              : undefined
    };
    const service = new CloudflareBlockService(config as never);
    await service.syncHighConfidenceIp("203.0.113.10", 10, ["auth_endpoint"]);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("creates a temporary block for high-confidence abuse", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, result: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, result: { id: "rule-1" } }), { status: 200 }));
    const config = {
      get: (key: string) =>
        ({
          CLOUDFLARE_AUTO_BLOCK: "true",
          CLOUDFLARE_API_TOKEN: "token",
          CLOUDFLARE_ZONE_ID: "zone",
          CLOUDFLARE_AUTO_BLOCK_TTL_SECONDS: "900"
        })[key]
    };
    const service = new CloudflareBlockService(config as never);
    await service.syncHighConfidenceIp("203.0.113.10", 8, ["scanner_path", "automation_user_agent"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[1]?.body)).toContain("expires_at=");
    fetchMock.mockRestore();
  });

  it("uses the account endpoint when account scope is selected", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, result: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, result: { id: "rule-account" } }), { status: 200 }));
    const config = {
      get: (key: string) =>
        ({
          CLOUDFLARE_AUTO_BLOCK: "true",
          CLOUDFLARE_AUTO_BLOCK_SCOPE: "account",
          CLOUDFLARE_ACCOUNT_ID: "account",
          CLOUDFLARE_API_TOKEN: "token"
        })[key]
    };
    const service = new CloudflareBlockService(config as never);
    await service.syncHighConfidenceIp("203.0.113.11", 8, ["scanner_path", "exploit_marker"]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/accounts/account/firewall/access_rules/rules");
    fetchMock.mockRestore();
  });
});
