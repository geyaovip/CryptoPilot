import { Body, Controller, Get, Headers, Inject, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { ok } from "../common/api-response";
import { AuthService } from "./auth.service";
import { AuthCallbackDto } from "./dto/auth-callback.dto";
import { LoginDto } from "./dto/login.dto";
import { MagicLinkDto } from "./dto/magic-link.dto";

@Controller("auth")
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Get("me")
  async getMe(
    @Headers("authorization") authorization?: string,
    @Headers("x-user-id") legacyUserId?: string
  ) {
    return ok(await this.authService.getCurrentUser(authorization, legacyUserId));
  }

  @Post("login")
  async login(@Body() dto: LoginDto) {
    return ok(await this.authService.loginWithEmail(dto.email));
  }

  @Post("magic-link")
  async requestMagicLink(@Body() dto: MagicLinkDto, @Req() request: Request) {
    return ok(await this.authService.requestMagicLink(dto, clientIp(request)));
  }

  @Get("magic-link-challenge")
  getMagicLinkChallenge() {
    return ok(this.authService.createMagicLinkChallenge());
  }

  @Post("callback")
  async callback(@Body() dto: AuthCallbackDto) {
    return ok(await this.authService.consumeMagicLink(dto.token));
  }

  @Post("logout")
  logout() {
    return ok(this.authService.logout());
  }
}

function clientIp(request: Request): string {
  const cloudflareIp = request.headers["cf-connecting-ip"];
  if (typeof cloudflareIp === "string" && cloudflareIp.trim()) return cloudflareIp.trim();
  const forwarded = request.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim();
  return request.ip ?? "unknown";
}
