import { describe, expect, it } from "vitest";
import { forTouch, NOTICES } from "./notices";

describe("avisos", () => {
  it("con el dedo ninguno nombra una tecla", () => {
    for (const { text } of Object.values(NOTICES)) expect(forTouch(text)).not.toMatch(/\[|\]/);
    expect(forTouch(NOTICES.zoneBlackout.text)).toContain("USAR");
    expect(forTouch(NOTICES.hidelocker.text)).toContain("LATIDO");
  });
});
