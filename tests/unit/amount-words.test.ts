import { describe, expect, it } from "vitest";
import { amountInWords } from "@/modules/documents/letterhead";

describe("amount in words", () => {
  it("writes amounts the way they appear on bank letters", () => {
    expect(amountInWords("0.00")).toBe("Zero rufiyaa");
    expect(amountInWords("15.50")).toBe("Fifteen rufiyaa and fifty laari");
    expect(amountInWords("1205.05")).toBe("One thousand two hundred and five rufiyaa and five laari");
    expect(amountInWords("118432.50")).toBe("One hundred and eighteen thousand four hundred and thirty-two rufiyaa and fifty laari");
    expect(amountInWords("2000000.00")).toBe("Two million rufiyaa");
    expect(amountInWords("1000099.00")).toBe("One million and ninety-nine rufiyaa");
  });
});
