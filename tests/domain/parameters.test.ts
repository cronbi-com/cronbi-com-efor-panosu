import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveParameters } from "../../src/domain/parameters.ts";
import { exampleParameters as defaults } from "../fixtures/payment-cases.ts";

const configuration = {
  defaults: [
    {
      id: "default-1",
      effectiveMonth: "2026-12",
      revision: 1,
      values: defaults,
    },
  ],
  titles: [
    {
      titleId: "title-a",
      versions: [
        {
          id: "title-1",
          effectiveMonth: "2026-12",
          revision: 1,
          values: { hourlyRate: "300", fixedFee: "80000" },
        },
      ],
    },
  ],
  assignments: [
    {
      memberId: "person-a",
      versions: [
        {
          id: "assign-1",
          effectiveMonth: "2026-12",
          revision: 1,
          titleId: "title-a",
        },
      ],
    },
  ],
  personal: [
    {
      memberId: "person-a",
      versions: [
        {
          id: "person-1",
          effectiveMonth: "2026-12",
          revision: 1,
          values: { hourlyRate: "0" },
        },
      ],
    },
  ],
  rules: [
    {
      id: "rules-1",
      effectiveMonth: "2026-12",
      revision: 1,
      values: {
        targetHours: "200",
        lowerTolerancePercent: "10",
        upperTolerancePercent: "10",
      },
    },
  ],
} as const;

test("alan bazlı kişisel → title → varsayılan; sıfır istisna korunur", () => {
  const r = resolveParameters(configuration, "person-a", "2026-12");
  assert.equal(r.parameters.hourlyRate, "0");
  assert.equal(r.parameters.fixedFee, "80000");
  assert.equal(r.parameters.vatPercent, "20");
  assert.equal(r.parameters.targetHours, "200");
  assert.equal(r.origins.hourlyRate.scope, "personal");
  assert.equal(r.origins.fixedFee.scope, "title");
  assert.equal(r.origins.vatPercent.scope, "default");
  assert.equal(r.origins.targetHours.scope, "rules");
});
test("title atanmayan varsayılana döner", () => {
  assert.equal(
    resolveParameters(configuration, "person-b", "2026-12").parameters
      .hourlyRate,
    "280",
  );
});
test("ortak ücret title bedelini değiştirmez; gelecekteki kayıt geçmişe işlemez", () => {
  const c = {
    ...configuration,
    defaults: [
      ...configuration.defaults,
      {
        id: "default-2",
        effectiveMonth: "2027-01",
        revision: 1,
        values: { ...defaults, hourlyRate: "400" },
      },
    ],
  };
  assert.equal(
    resolveParameters(c, "person-b", "2026-12").parameters.hourlyRate,
    "280",
  );
  assert.equal(
    resolveParameters(c, "person-b", "2027-01").parameters.hourlyRate,
    "400",
  );
  assert.equal(
    resolveParameters({ ...c, personal: [] }, "person-a", "2027-01").parameters
      .hourlyRate,
    "300",
  );
});
test("aynı ayda en yüksek revizyon geçerli; giriş sırası sonucu değiştirmez", () => {
  const c = {
    ...configuration,
    personal: [
      {
        memberId: "person-a",
        versions: [
          {
            id: "p2",
            effectiveMonth: "2026-12",
            revision: 2,
            values: { hourlyRate: "350" },
          },
          ...configuration.personal[0].versions,
        ],
      },
    ],
  };
  assert.equal(
    resolveParameters(c, "person-a", "2026-12").parameters.hourlyRate,
    "350",
  );
});
test("kişisel istisna kaldırma ve title atamasını kaldırma sürümlüdür", () => {
  const c = {
    ...configuration,
    personal: [
      {
        memberId: "person-a",
        versions: [
          ...configuration.personal[0].versions,
          { id: "p2", effectiveMonth: "2027-01", revision: 1, values: {} },
        ],
      },
    ],
    assignments: [
      {
        memberId: "person-a",
        versions: [
          ...configuration.assignments[0].versions,
          { id: "a2", effectiveMonth: "2027-01", revision: 1, titleId: null },
        ],
      },
    ],
  };
  assert.equal(
    resolveParameters(c, "person-a", "2026-12").parameters.hourlyRate,
    "0",
  );
  assert.equal(
    resolveParameters(c, "person-a", "2027-01").parameters.hourlyRate,
    "280",
  );
});
test("kurallar kişi/title tarafından değiştirilemez", () => {
  assert.throws(() =>
    resolveParameters(
      {
        ...configuration,
        personal: [
          {
            memberId: "person-a",
            versions: [
              {
                id: "p",
                effectiveMonth: "2026-12",
                revision: 1,
                values: { targetHours: "100" },
              },
            ],
          },
        ],
      } as never,
      "person-a",
      "2026-12",
    ),
  );
});
test("yeni title geçerlilikten önce kullanılamaz; bozuk kayıt sessiz geçilmez", () => {
  assert.throws(() =>
    resolveParameters({ ...configuration, titles: [] }, "person-a", "2026-12"),
  );
  assert.throws(() =>
    resolveParameters(
      {
        ...configuration,
        titles: [
          {
            titleId: "title-a",
            versions: [
              {
                id: "t2",
                effectiveMonth: "2027-01",
                revision: 1,
                values: { hourlyRate: "300" },
              },
            ],
          },
        ],
      },
      "person-a",
      "2026-12",
    ),
  );
  assert.throws(() => resolveParameters(configuration, "person-a", "2026-11"));
  const d = configuration.defaults[0];
  assert.throws(() =>
    resolveParameters(
      { ...configuration, defaults: [d, { ...d, id: "duplicate-revision" }] },
      "person-a",
      "2026-12",
    ),
  );
  assert.throws(() =>
    resolveParameters(
      {
        ...configuration,
        personal: [configuration.personal[0], configuration.personal[0]],
      },
      "person-a",
      "2026-12",
    ),
  );
});
test("sabit tutar biçimi tutarla birlikte miras alınır", () => {
  const c = {
    ...configuration,
    personal: [
      {
        memberId: "person-a",
        versions: [
          {
            id: "p1",
            effectiveMonth: "2026-12",
            revision: 1,
            values: { fixedFee: "96000", fixedFeeMode: "gross" as const },
          },
        ],
      },
    ],
  };
  const r = resolveParameters(c, "person-a", "2026-12");
  assert.equal(r.parameters.fixedFee, "96000");
  assert.equal(r.parameters.fixedFeeMode, "gross");
  assert.throws(() =>
    resolveParameters(
      {
        ...configuration,
        personal: [
          {
            memberId: "person-a",
            versions: [
              {
                id: "p",
                effectiveMonth: "2026-12",
                revision: 1,
                values: { fixedFeeMode: "gross" },
              },
            ],
          },
        ],
      } as never,
      "person-a",
      "2026-12",
    ),
  );
});
