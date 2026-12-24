import { Global, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { PrismaModule } from "../prisma/prisma.module";
import { RedisModule } from "../redis/redis.module";
import { AbuseDetectionService } from "./abuse-detection.service";
import { CloudflareBlockService } from "./cloudflare-block.service";
import { AuditService } from "./audit.service";
import { BackgroundJobsService } from "./background-jobs.service";
import { GlobalRateLimitGuard } from "./global-rate-limit.guard";

@Global()
@Module({
  imports: [PrismaModule, RedisModule],
  providers: [
    AbuseDetectionService,
    CloudflareBlockService,
    AuditService,
    BackgroundJobsService,
    { provide: APP_GUARD, useClass: GlobalRateLimitGuard }
  ],
  exports: [AbuseDetectionService, AuditService, BackgroundJobsService]
})
export class CommonModule {}
