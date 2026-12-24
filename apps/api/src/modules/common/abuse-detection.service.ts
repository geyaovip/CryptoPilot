import { createHash } from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import type { Request } from "express";
import { RedisService } from "../redis/redis.service";
import { CloudflareBlockService } from "./cloudflare-block.service";

const SCORE_WINDOW_SECONDS = 15 * 60;
const BLOCK_SECONDS = 15 * 60;
const BLOCK_THRESHOLD = 8;
const LOCAL_STATE_LIMIT = 10_000;

const SCANNER_PATHS = [
  /(?:^|\/)\.env(?:\.|$)/i,
  /(?:^|\/)wp-(?:admin|config\.php|login\.php)/i,
  /(?:^|\/)(?:phpmyadmin|adminer\.php|server-status|actuator|cgi-bin)(?:\/|$)/i,
  /(?:^|\/)(?:vendor\/phpunit|etc\/passwd|proc\/self\/environ)(?:\/|$)/i
];

const AUTOMATION_USER_AGENTS = [
  /python-urllib/i,
  /python-requests/i,
  /bissa-nemesiis/i,
  /sqlmap/i,
  /zgrab/i,
  /masscan/i,
  /nmap/i,
  /nikto/i,
  /nuclei/i,
  /go-http-client/i
];

const EXPLOIT_MARKERS = [
  /\.\.(?:\/|%2f)/i,
  /(?:union\s+select|\bselect\b.+\bfrom\b)/i,
  /(?:<script|javascript:|%3cscript)/i,
  /(?:\$\{jndi:|powershell|cmd\.exe)/i
];

type LocalState = { score: number; resetAt: number; blockedUntil: number };

export type AbuseDecision = {
  blocked: boolean;
  decoy: boolean;
  score: number;
  retryAfterSeconds: number;
  signals: string[];
};

@Injectable()
export class AbuseDetectionService {
  private readonly localStates = new Map<string, LocalState>();

  constructor(
    @Optional() @Inject(RedisService) private readonly redis?: RedisService,
    @Optional() @Inject(CloudflareBlockService) private readonly cloudflareBlock?: CloudflareBlockService
  ) {}

  async inspect(request: Request): Promise<AbuseDecision> {
    const ip = clientIp(request);
    const ipKey = hashIp(ip);
    const now = Date.now();
    const local = this.localStates.get(ipKey);
    if (local && local.blockedUntil > now) {
      return this.blockedDecision(local.score, Math.ceil((local.blockedUntil - now) / 1000));
    }

    const path = request.originalUrl ?? request.url ?? "";
    const signals = this.signalsFor(request, path);
    const blockKey = `abuse:block:${ipKey}`;
    if (signals.length === 0) {
      const remoteBlock = await this.redis?.getValue(blockKey);
      if (remoteBlock) return this.blockedDecision(BLOCK_THRESHOLD, BLOCK_SECONDS);
      return this.cleanDecision();
    }

    const score = await this.incrementScore(ipKey, signals.length, now);
    if (score >= BLOCK_THRESHOLD) {
      const blockedUntil = now + BLOCK_SECONDS * 1000;
      this.remember(ipKey, { score, resetAt: now + SCORE_WINDOW_SECONDS * 1000, blockedUntil });
      await this.redis?.setWithinWindow(blockKey, "1", BLOCK_SECONDS);
      void this.cloudflareBlock?.syncHighConfidenceIp(ip, score, signals);
      console.warn("Abuse detection blocked request source", { ip, path: path.slice(0, 256), signals, score });
      return this.blockedDecision(score, BLOCK_SECONDS);
    }

    return {
      blocked: false,
      decoy: signals.includes("scanner_path"),
      score,
      retryAfterSeconds: 0,
      signals
    };
  }

  private signalsFor(request: Request, path: string): string[] {
    const userAgent = String(request.headers["user-agent"] ?? "");
    const combined = `${path} ${userAgent}`;
    const signals: string[] = [];
    if (SCANNER_PATHS.some((pattern) => pattern.test(path))) signals.push("scanner_path");
    if (AUTOMATION_USER_AGENTS.some((pattern) => pattern.test(userAgent))) signals.push("automation_user_agent");
    if (EXPLOIT_MARKERS.some((pattern) => pattern.test(combined))) signals.push("exploit_marker");
    if (path.includes("/api/auth/magic-link")) signals.push("auth_endpoint");
    return signals;
  }

  private async incrementScore(ipKey: string, signalCount: number, now: number): Promise<number> {
    const redisScore = await this.redis?.incrementByWithinWindow(`abuse:score:${ipKey}`, signalCount, SCORE_WINDOW_SECONDS);
    if (redisScore !== undefined && redisScore !== null) return redisScore;

    const local = this.localStates.get(ipKey);
    const score = local && local.resetAt > now ? local.score + signalCount : signalCount;
    this.remember(ipKey, { score, resetAt: now + SCORE_WINDOW_SECONDS * 1000, blockedUntil: 0 });
    return score;
  }

  private remember(ipKey: string, state: LocalState) {
    if (this.localStates.size >= LOCAL_STATE_LIMIT && !this.localStates.has(ipKey)) {
      const oldest = this.localStates.keys().next().value;
      if (oldest) this.localStates.delete(oldest);
    }
    this.localStates.set(ipKey, state);
  }

  private cleanDecision(): AbuseDecision {
    return { blocked: false, decoy: false, score: 0, retryAfterSeconds: 0, signals: [] };
  }

  private blockedDecision(score: number, retryAfterSeconds: number): AbuseDecision {
    return { blocked: true, decoy: false, score, retryAfterSeconds, signals: ["blocked_source"] };
  }
}

export function clientIp(request: Request): string {
  const cloudflareIp = request.headers["cf-connecting-ip"];
  if (typeof cloudflareIp === "string" && cloudflareIp.trim()) return cloudflareIp.trim();
  const forwarded = request.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim();
  return request.ip ?? "unknown";
}

function hashIp(ip: string): string {
  return createHash("sha256").update(ip).digest("hex").slice(0, 24);
}
