import { isIP } from "node:net";
import { Cron } from "@nestjs/schedule";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RedisService } from "../redis/redis.service";

type CloudflareRule = { id?: string; mode?: string; notes?: string; configuration?: { target?: string; value?: string } };
type CloudflareResponse<T> = { success: boolean; errors?: Array<{ code?: number; message?: string }>; result?: T };

const CLOUDFLARE_API_BASE = "https://api.cloudflare.com/client/v4";
const REQUEST_TIMEOUT_MS = 8_000;

@Injectable()
export class CloudflareBlockService {
  private missingConfigWarningShown = false;

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Optional() @Inject(RedisService) private readonly redis?: RedisService
  ) {}

  async syncHighConfidenceIp(ip: string, score: number, signals: string[]): Promise<void> {
    if (!this.isHighConfidence(score, signals) || !isIP(ip) || this.isAllowlisted(ip)) return;

    const settings = this.settings();
    if (!settings) {
      if (!this.missingConfigWarningShown) {
        this.missingConfigWarningShown = true;
        console.warn(
          "Cloudflare auto-block is disabled until CLOUDFLARE_AUTO_BLOCK, CLOUDFLARE_API_TOKEN and the selected zone/account ID are configured"
        );
      }
      return;
    }

    const endpoint = `${CLOUDFLARE_API_BASE}/${settings.scope}/${settings.identifier}/firewall/access_rules/rules`;
    const dedupe = await this.redis?.setIfAbsentWithinWindow(`cloudflare:auto-block:${ip}`, "1", settings.ttlSeconds);
    if (dedupe === false) return;
    try {
      const existing = await this.request<CloudflareRule[]>(`${endpoint}?configuration.target=ip&configuration.value=${encodeURIComponent(ip)}&mode=block&per_page=1`, settings.token);
      if (!existing.success) {
        this.logFailure("list", ip, existing.errors);
        return;
      }
      if (existing.result?.some((rule) => rule.mode === "block" && rule.configuration?.value === ip)) return;

      const created = await this.request<CloudflareRule>(endpoint, settings.token, {
        method: "POST",
        body: JSON.stringify({
          mode: "block",
          configuration: { target: "ip", value: ip },
          notes: `CryptoPilot auto-block expires_at=${new Date(Date.now() + settings.ttlSeconds * 1000).toISOString()} score=${score} signals=${signals.join(",")}`
        })
      });
      if (created.success) {
        console.warn("Cloudflare auto-block rule created", { ip, rule_id: created.result?.id, score, signals });
      } else {
        this.logFailure("create", ip, created.errors);
      }
    } catch (error) {
      console.error("Cloudflare auto-block request failed", {
        ip,
        error: error instanceof Error ? error.message : "unknown error"
      });
    }
  }

  @Cron("0 */10 * * * *")
  async cleanupExpiredRules(): Promise<void> {
    const settings = this.settings();
    if (!settings) return;
    const endpoint = `${CLOUDFLARE_API_BASE}/${settings.scope}/${settings.identifier}/firewall/access_rules/rules?per_page=100`;
    try {
      const response = await this.request<CloudflareRule[]>(endpoint, settings.token);
      if (!response.success || !response.result) return;
      const now = Date.now();
      await Promise.all(
        response.result
          .filter((rule) => rule.id && rule.notes?.includes("CryptoPilot auto-block"))
          .filter((rule) => {
            const match = rule.notes?.match(/expires_at=([^\s]+)/);
            return match ? Date.parse(match[1]) <= now : false;
          })
          .map((rule) => this.request(`${endpoint.split("?")[0]}/${rule.id}`, settings.token, { method: "DELETE" }))
      );
    } catch (error) {
      console.error("Cloudflare auto-block cleanup failed", { error: error instanceof Error ? error.message : "unknown error" });
    }
  }

  private isHighConfidence(score: number, signals: string[]): boolean {
    return score >= 8 && signals.includes("scanner_path") && (signals.includes("automation_user_agent") || signals.includes("exploit_marker"));
  }

  private settings(): { token: string; scope: "zones" | "accounts"; identifier: string; ttlSeconds: number } | null {
    if (this.config.get<string>("CLOUDFLARE_AUTO_BLOCK") !== "true") return null;
    const token = this.config.get<string>("CLOUDFLARE_API_TOKEN")?.trim();
    const scope = this.config.get<string>("CLOUDFLARE_AUTO_BLOCK_SCOPE") === "account" ? "accounts" : "zones";
    const identifier = (scope === "zones" ? this.config.get<string>("CLOUDFLARE_ZONE_ID") : this.config.get<string>("CLOUDFLARE_ACCOUNT_ID"))?.trim();
    if (!token || !identifier) return null;
    const configuredTtl = Number(this.config.get<string>("CLOUDFLARE_AUTO_BLOCK_TTL_SECONDS"));
    const ttlSeconds = Number.isFinite(configuredTtl) && configuredTtl >= 300 ? Math.floor(configuredTtl) : 15 * 60;
    return { token, scope, identifier, ttlSeconds };
  }

  private isAllowlisted(ip: string): boolean {
    const allowlist = this.config.get<string>("CLOUDFLARE_AUTO_BLOCK_ALLOWLIST") ?? "";
    return allowlist.split(",").map((value) => value.trim()).filter(Boolean).includes(ip);
  }

  private async request<T>(url: string, token: string, init: RequestInit = {}): Promise<CloudflareResponse<T>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
        signal: controller.signal
      });
      const body = (await response.json()) as CloudflareResponse<T>;
      if (!response.ok) return { success: false, errors: body.errors ?? [{ message: `HTTP ${response.status}` }] };
      return body;
    } finally {
      clearTimeout(timeout);
    }
  }

  private logFailure(operation: string, ip: string, errors?: Array<{ code?: number; message?: string }>) {
    console.error("Cloudflare auto-block operation failed", {
      operation,
      ip,
      errors: errors?.map((error) => ({ code: error.code, message: error.message }))
    });
  }
}
