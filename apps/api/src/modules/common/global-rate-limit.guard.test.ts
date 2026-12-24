import { ExecutionContext } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { AppHttpException } from "./app-http.exception";
import { GlobalRateLimitGuard } from "./global-rate-limit.guard";

function createContext(path: string, ip = "1.2.3.4"): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ method: "GET", url: path, ip, headers: {} })
    })
  } as unknown as ExecutionContext;
}

describe("GlobalRateLimitGuard", () => {
  it("skips health checks", async () => {
    const guard = new GlobalRateLimitGuard();
    await expect(guard.canActivate(createContext("/api/health"))).resolves.toBe(true);
  });

  it("skips public read endpoints", async () => {
    const guard = new GlobalRateLimitGuard();
    await expect(guard.canActivate(createContext("/api/feed?tab=for_you"))).resolves.toBe(true);
    await expect(guard.canActivate(createContext("/api/trending"))).resolves.toBe(true);
  });

  it("rate limits repeated requests", async () => {
    const guard = new GlobalRateLimitGuard();
    const ctx = createContext("/api/ai/search", "9.9.9.9");
    for (let i = 0; i < 180; i += 1) {
      await guard.canActivate(ctx);
    }
    await expect(guard.canActivate(ctx)).rejects.toThrow(AppHttpException);
  });
});
