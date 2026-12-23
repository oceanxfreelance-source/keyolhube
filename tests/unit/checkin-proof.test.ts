import { describe, expect, it } from "vitest";
import { networkKey, newQrSecret, onOfficeNetwork, printedCode, rotatingCode, verifyCode, QR_WINDOW_SECONDS } from "@/modules/attendance/proof";

describe("office network", () => {
  it("normalises IPv4 and IPv6 addresses", () => {
    expect(networkKey("203.0.113.7")).toBe("203.0.113.7");
    expect(networkKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(networkKey("2001:db8:1:2:aaaa::1")).toBe("2001:0db8:0001:0002::/64");
    expect(networkKey("not an ip")).toBeNull();
    expect(networkKey("999.1.1.1")).toBeNull();
  });
  it("matches IPv4 exactly and IPv6 by /64 network", () => {
    const nets = [{ ip: "203.0.113.7" }, { ip: networkKey("2001:db8:1:2::5")! }];
    expect(onOfficeNetwork("203.0.113.7", nets)).toBe(true);
    expect(onOfficeNetwork("203.0.113.8", nets)).toBe(false);
    expect(onOfficeNetwork("2001:db8:1:2:ffff:1:2:3", nets)).toBe(true);
    expect(onOfficeNetwork("2001:db8:1:3::5", nets)).toBe(false);
    expect(onOfficeNetwork(null, nets)).toBe(false);
  });
});

describe("QR codes", () => {
  const org = "11111111-1111-1111-1111-111111111111", secret = newQrSecret(), opts = { allowPrinted: false, printedVersion: 1 };
  it("accepts a fresh screen code and rejects it after about 90 seconds", () => {
    const t = Date.now(), code = rotatingCode(org, secret, t);
    expect(verifyCode(code, org, secret, opts, t + 60_000).ok).toBe(true);
    expect(verifyCode(code, org, secret, opts, t + (3 * QR_WINDOW_SECONDS + 1) * 1000)).toMatchObject({ ok: false, reason: expect.stringMatching(/expired/) });
  });
  it("rejects codes from another organisation or a forged signature", () => {
    const code = rotatingCode(org, secret);
    expect(verifyCode(code, "22222222-2222-2222-2222-222222222222", secret, opts).ok).toBe(false);
    expect(verifyCode(code.slice(0, -2) + "xx", org, secret, opts).ok).toBe(false);
    expect(verifyCode(code, org, newQrSecret(), opts).ok).toBe(false);
  });
  it("accepts printed codes only when allowed and only the current version", () => {
    const p1 = printedCode(org, secret, 1);
    expect(verifyCode(p1, org, secret, opts).ok).toBe(false);
    expect(verifyCode(p1, org, secret, { allowPrinted: true, printedVersion: 1 }).ok).toBe(true);
    expect(verifyCode(p1, org, secret, { allowPrinted: true, printedVersion: 2 })).toMatchObject({ ok: false, reason: expect.stringMatching(/replaced/) });
  });
});
