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
    return this.incrementByWithinWindow(key, 1, windowSeconds);
  }

  async incrementByWithinWindow(key: string, amount: number, windowSeconds: number): Promise<number | null> {
    try {
      if (this.client.status === "wait") {
        await this.client.connect();
      }
      const count = await this.client.incrby(key, amount);
      if (count === amount) await this.client.expire(key, windowSeconds);
      return count;
    } catch (error) {
      console.error("Redis rate limit failed", { error });
      return null;
    }
  }

  async getValue(key: string): Promise<string | null> {
    try {
      if (this.client.status === "wait") {
        await this.client.connect();
      }
      return await this.client.get(key);
    } catch (error) {
      console.error("Redis read failed", { error });
      return null;
    }
  }

  async setWithinWindow(key: string, value: string, windowSeconds: number): Promise<boolean> {
    try {
      if (this.client.status === "wait") {
        await this.client.connect();
      }
      await this.client.set(key, value, "EX", windowSeconds);
      return true;
    } catch (error) {
      console.error("Redis write failed", { error });
      return false;
    }
  }

  async setIfAbsentWithinWindow(key: string, value: string, windowSeconds: number): Promise<boolean | null> {
    try {
      if (this.client.status === "wait") {
        await this.client.connect();
      }
      const result = await this.client.set(key, value, "EX", windowSeconds, "NX");
      return result === "OK";
    } catch (error) {
      console.error("Redis conditional write failed", { error });
      return null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.client.disconnect();
  }
}
