export const paymentCases = [
  ["0", "0", "0"],
  ["3", "2244000", "2692800"],
  ["10", "2440000", "2928000"],
  ["170", "6920000", "8304000"],
  ["179.99", "7199720", "8639664"],
  ["180", "7200000", "8640000"],
  ["200", "7200000", "8640000"],
  ["220", "7200000", "8640000"],
  ["220.01", "7200280", "8640336"],
  ["230", "7480000", "8976000"],
  ["241.8", "7810400", "9372480"],
] as const;

export const exampleParameters = {
  targetHours: "200",
  lowerTolerancePercent: "10",
  upperTolerancePercent: "10",
  hourlyRate: "280",
  fixedFee: "72000",
  fixedFeeMode: "net",
  vatPercent: "20",
} as const;
