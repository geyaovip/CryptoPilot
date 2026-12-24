import { describe, expect, it, vi } from "vitest";
import { AbuseDetectionService } from "./abuse-detection.service";

function request(path: string, userAgent = "Mozilla/5.0") {
  return { path, originalUrl: path, url: path, ip: "203.0.113.10", headers: { "user-agent": userAgent } } as never;
}

describe("AbuseDetectionService", () => {
  it("marks scanner paths for a decoy response", async () => {
    const service = new AbuseDetectionService();
    const decision = await service.inspect(request("/wp-config.php"));
    expect(decision.decoy).toBe(true);
    expect(decision.blocked).toBe(false);
  });

  it("blocks repeated automation and exploit signals", async () => {
    const redis = {
      incrementByWithinWindow: vi.fn().mockResolvedValue(8),
      getValue: vi.fn().mockResolvedValue(null),
      setWithinWindow: vi.fn().mockResolvedValue(true)
    };
    const cloudflare = { syncHighConfidenceIp: vi.fn().mockResolvedValue(undefined) };
    const service = new AbuseDetectionService(redis as never, cloudflare as never);
    const decision = await service.inspect(request("/wp-config.php?x=../../etc/passwd", "python-urllib/3.13"));
    expect(decision.blocked).toBe(true);
    expect(redis.setWithinWindow).toHaveBeenCalled();
    expect(cloudflare.syncHighConfidenceIp).toHaveBeenCalledWith(
      "203.0.113.10",
      8,
      ["scanner_path", "automation_user_agent", "exploit_marker"]
    );
  });

  it("keeps normal requests clean", async () => {
    const service = new AbuseDetectionService();
    await expect(service.inspect(request("/api/health"))).resolves.toMatchObject({ blocked: false, decoy: false });
  });
});
