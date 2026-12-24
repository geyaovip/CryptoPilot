"use client";

import { Button, Card } from "@cryptopilot/ui";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuthStore } from "../lib/auth-store";
import { getApiUrl } from "../lib/api-url";
const betaDevLogin = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_BETA_DEV_LOGIN === "true";
type CaptchaChallenge = { token: string; question: string };

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const setAccessToken = useAuthStore((state) => state.setAccessToken);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [magicLinkUrl, setMagicLinkUrl] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<CaptchaChallenge | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [loading, setLoading] = useState(false);

  async function refreshCaptcha() {
    try {
      const response = await fetch(`${getApiUrl()}/api/auth/magic-link-challenge`, { cache: "no-store" });
      const body = (await response.json()) as { data?: CaptchaChallenge };
      if (response.ok && body.data) {
        setCaptcha(body.data);
        setCaptchaAnswer("");
      }
    } catch {
      setCaptcha(null);
    }
  }

  useEffect(() => {
    void refreshCaptcha();
  }, []);

  useEffect(() => {
    const token = searchParams.get("token");
    if (!token) return;
    setLoading(true);
    setInfo("正在验证登录链接...");
    const apiUrl = getApiUrl();
    void fetch(`${apiUrl}/api/auth/callback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token })
    })
      .then(async (response) => {
        const body = (await response.json()) as {
          data?: { access_token: string };
          message?: string;
        };
        if (!response.ok) throw new Error(body.message ?? "登录链接无效");
        setAccessToken(body.data?.access_token ?? null);
        router.replace("/");
        router.refresh();
      })
      .catch((err) => setError(err instanceof Error ? err.message : "登录失败"))
      .finally(() => {
        setInfo(null);
        setLoading(false);
      });
  }, [router, searchParams, setAccessToken]);

  async function handleMagicLink() {
    const normalizedEmail = email.trim().toLowerCase();
    if (loading || !normalizedEmail) {
      setError("请输入邮箱地址");
      return;
    }
    if (!captcha || !captchaAnswer.trim()) {
      setError("请先完成验证码");
      return;
    }
    setLoading(true);
    setError(null);
    setInfo("正在发送登录邮件...");
    setMagicLinkUrl(null);
    try {
      const apiUrl = getApiUrl();
      const response = await fetch(`${apiUrl}/api/auth/magic-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          captcha_token: captcha.token,
          captcha_answer: captchaAnswer.trim()
        })
      });
      const body = (await response.json()) as {
        data?: { message: string; magic_link_url?: string };
        message?: string;
      };
      if (!response.ok) throw new Error(body.message ?? "发送失败");
      setInfo(body.data?.message ?? "登录链接已发送，请查收邮件。");
      if (body.data?.magic_link_url) setMagicLinkUrl(body.data.magic_link_url);
    } catch (err) {
      setInfo(null);
      setError(err instanceof Error ? err.message : "发送失败");
    } finally {
      setLoading(false);
      void refreshCaptcha();
    }
  }

  async function handleDevLogin() {
    if (loading) return;
    setLoading(true);
    setError(null);
    setInfo("正在登录...");
    try {
      const apiUrl = getApiUrl();
      const response = await fetch(`${apiUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email })
      });
      const body = (await response.json()) as {
        data?: { access_token: string };
        message?: string;
      };
      if (!response.ok) throw new Error(body.message ?? "登录失败");
      setAccessToken(body.data?.access_token ?? null);
      router.push("/");
      router.refresh();
    } catch (err) {
      setInfo(null);
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="w-full max-w-md rounded-3xl border-[#D9D5C9] bg-white/95 p-6 shadow-[0_18px_70px_rgba(16,42,44,0.08)]">
      <p className="text-xs font-medium uppercase tracking-wide text-[#20808D]">CryptoPilot</p>
      <h1 className="mt-2 text-2xl font-semibold text-[#102A2C]">登录</h1>
      <p className="mt-2 text-sm leading-6 text-[#5F6868]">
        输入邮箱，我们会发送一个一次性登录链接到你的邮箱。
      </p>
      <div className="mt-6 space-y-3">
        <input
          className="h-12 w-full rounded-2xl border border-[#D9D5C9] bg-[#FCFCF9] px-4 text-sm outline-none placeholder:text-[#8A918C] focus:border-[#20808D]"
          placeholder="you@example.com"
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setError(null);
            setInfo(null);
          }}
        />
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 rounded-2xl border border-[#D9D5C9] bg-[#FCFCF9] px-4 py-3 text-sm text-[#5F6868]">
            验证码：{captcha?.question ?? "加载中…"}
          </span>
          <input
            aria-label="验证码答案"
            className="h-12 w-24 rounded-2xl border border-[#D9D5C9] bg-[#FCFCF9] px-3 text-center text-sm outline-none focus:border-[#20808D]"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="答案"
            value={captchaAnswer}
            onChange={(event) => {
              setCaptchaAnswer(event.target.value.replace(/[^0-9]/g, ""));
              setError(null);
            }}
          />
          <button
            className="text-xs text-[#20808D] underline"
            type="button"
            onClick={() => void refreshCaptcha()}
          >
            换题
          </button>
        </div>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {info ? <p className="text-sm text-[#20808D]">{info}</p> : null}
        {magicLinkUrl ? (
          <a className="block break-all text-sm text-[#20808D] underline" href={magicLinkUrl}>
            点此完成登录（开发环境链接）
          </a>
        ) : null}
        <Button
          className="w-full rounded-2xl border-[#20808D] bg-[#20808D] text-white hover:bg-[#186A73]"
          disabled={loading || !email.trim()}
          onClick={() => void handleMagicLink()}
        >
          {loading ? "处理中…" : "发送一次性登录链接"}
        </Button>
        {betaDevLogin ? (
          <Button
            className="w-full rounded-2xl border-[#D9D5C9] bg-white text-[#102A2C] hover:bg-[#F7F5EE]"
            disabled={loading}
            onClick={() => void handleDevLogin()}
          >
            Beta 快速登录（开发）
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
