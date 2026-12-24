import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor(@Inject(ConfigService) configService: ConfigService) {
    const redisUrl = configService.get<string>("REDIS_URL") ?? "redis://localhost:6379";
    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1
    });
  }

  async ping(): Promise<"ok" | "error"> {
    try {
      if (this.client.status === "wait") {
        await this.client.connect();
      }
      await this.client.ping();
      return "ok";
    } catch (error) {
      console.error("Redis health check failed", { error });
      return "error";
    }
  }

  async incrementWithinWindow(key: string, windowSeconds: number): Promise<number | null> {
    try {
      if (this.client.status === "wait") {
        await this.client.connect();
      }
      const count = await this.client.incr(key);
      if (count === 1) await this.client.expire(key, windowSeconds);
      return count;
    } catch (error) {
      console.error("Redis rate limit failed", { error });
      return null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.client.disconnect();
  }
}
