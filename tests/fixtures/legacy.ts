import type { LegacyArchive, LegacyLine } from "../../src/domain/legacy.ts";
export function legacyLine(changes: Partial<LegacyLine> = {}): LegacyLine {
  return {
    kod: "TASK-1",
    ad: "Synthetic historical task",
    durum: "Done",
    efor: "0.375",
    boy: "S",
    bas: "2026-11-03",
    bit: "2026-11-04",
    done: "2026-11-04",
    cizgi: [3, 4],
    ...changes,
  };
}
export function legacyArchive(): LegacyArchive {
  return {
    ay: "2026-11",
    durum: "kesin",
    zaman: "2026-12-01T00:30:00+03:00",
    is_gunu: 21,
    gunler: Array.from({ length: 30 }, (_, index) => {
      const gun = `2026-11-${String(index + 1).padStart(2, "0")}`;
      return {
        gun,
        hafta_sonu: [0, 6].includes(new Date(`${gun}T12:00:00Z`).getUTCDay()),
      };
    }),
    kisiler: {
      "person-a": {
        id: "person-a",
        ad: "synthetic",
        isim: "Synthetic Person",
        efor: "0.375000",
        sayilan: [legacyLine()],
        gec: [],
        bos: [],
        acik: [],
      },
    },
    uyarilar: [],
  };
}
