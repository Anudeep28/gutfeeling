import { describe, expect, it } from "vitest";
import {
  dailyBudgetMg,
  doseBand,
  doseBandMessage,
  formatMg,
  intakeMg,
  percentOfBudget,
  type DoseReference,
} from "./dose";

const adi: DoseReference = { kind: "ADI", value: 5, unit: "mg/kg bw per day", mgPerKgBwPerDay: 5 };
const ul: DoseReference = { kind: "UL", value: 25, unit: "mg/day", mgPerDay: 25 };

describe("dailyBudgetMg", () => {
  it("scales a body-weight ADI by body weight", () => {
    expect(dailyBudgetMg(adi, 60)).toBe(300);
    expect(dailyBudgetMg(adi, 20)).toBe(100);
  });

  it("uses an absolute UL as-is regardless of body weight", () => {
    expect(dailyBudgetMg(ul, 60)).toBe(25);
    expect(dailyBudgetMg(ul, 20)).toBe(25);
  });

  it("rejects invalid body weights", () => {
    expect(dailyBudgetMg(adi, 0)).toBeNull();
    expect(dailyBudgetMg(adi, Number.NaN)).toBeNull();
  });
});

describe("intake and percentage", () => {
  it("computes intake from concentration and portion", () => {
    expect(intakeMg(150, 330)).toBeCloseTo(495);
    expect(intakeMg(0, 100)).toBe(0);
    expect(intakeMg(-5, 100)).toBe(0);
  });

  it("computes percent of budget and bands it", () => {
    expect(percentOfBudget(150, 300)).toBe(50);
    expect(percentOfBudget(10, 0)).toBeNull();
    expect(doseBand(20)).toBe("well-within");
    expect(doseBand(80)).toBe("within");
    expect(doseBand(140)).toBe("above");
  });
});

describe("formatMg", () => {
  it("switches units for legibility", () => {
    expect(formatMg(2500)).toBe("2.5 g");
    expect(formatMg(300)).toBe("300 mg");
    expect(formatMg(0.25)).toBe("250 µg");
    expect(formatMg(0.0004)).toBe("400 ng");
  });
});

describe("doseBandMessage", () => {
  it("frames an ADI exceedance as a lifetime average, not harm", () => {
    expect(doseBandMessage("above", "ADI")).toContain("lifetime daily average");
  });

  it("frames an ARfD exceedance as a single-portion signal", () => {
    expect(doseBandMessage("above", "ARfD")).toContain("single portion");
  });
});
