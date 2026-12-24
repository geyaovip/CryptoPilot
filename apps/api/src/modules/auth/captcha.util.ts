import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const TOKEN_SEPARATOR = ".";

type ChallengePayload = {
  left: number;
  right: number;
  expiresAt: number;
  nonce: string;
};

export type CaptchaChallenge = {
  token: string;
  question: string;
  expiresAt: string;
};

export function createCaptchaChallenge(secret: string): CaptchaChallenge {
  const payload: ChallengePayload = {
    left: randomInt(10, 90),
    right: randomInt(1, 10),
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
    nonce: randomInt(0, 1_000_000).toString(36)
  };
  const encoded = encodePayload(payload);
  return {
    token: `${encoded}${TOKEN_SEPARATOR}${sign(encoded, secret)}`,
    question: `${payload.left} + ${payload.right} = ?`,
    expiresAt: new Date(payload.expiresAt).toISOString()
  };
}

export function verifyCaptchaChallenge(token: string, answer: string, secret: string): boolean {
  const [encoded, signature] = token.split(TOKEN_SEPARATOR);
  if (!encoded || !signature) return false;

  const expectedSignature = sign(encoded, secret);
  const provided = Buffer.from(signature);
  const expected = Buffer.from(expectedSignature);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return false;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as ChallengePayload;
    const numericAnswer = Number(answer);
    return Number.isInteger(numericAnswer) && numericAnswer === payload.left + payload.right && payload.expiresAt > Date.now();
  } catch {
    return false;
  }
}

function encodePayload(payload: ChallengePayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}
