import { describe, expect, it } from "vitest";
import { createCaptchaChallenge, verifyCaptchaChallenge } from "./captcha.util";

describe("captcha challenge", () => {
  it("verifies a signed arithmetic challenge", () => {
    const challenge = createCaptchaChallenge("test-secret");
    const match = challenge.question.match(/^(\d+) \+ (\d+) = \?$/);
    expect(match).not.toBeNull();
    const answer = Number(match?.[1]) + Number(match?.[2]);
    expect(verifyCaptchaChallenge(challenge.token, String(answer), "test-secret")).toBe(true);
    expect(verifyCaptchaChallenge(challenge.token, String(answer + 1), "test-secret")).toBe(false);
  });
});
