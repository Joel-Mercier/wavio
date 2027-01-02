import {
  type FormNode,
  type FormRule,
  fromNavidromeCriteria,
  getAvailableFields,
  getFieldByKey,
  getOperatorsForField,
  getRuleProblem,
  hasRuleProblem,
  parseCriteriaDate,
  pickCriteriaDate,
  ruleForField,
  type SmartPlaylistFormState,
  toNavidromeCriteria,
  withOperator,
} from "@/utils/smartPlaylist";

const baseRule = (over: Partial<FormRule>): FormRule => ({
  field: "title",
  operator: "contains",
  value: "",
  valueMax: "",
  boolValue: false,
  playlistId: "",
  ...over,
});

const form = (rules: FormNode[]): SmartPlaylistFormState => ({
  name: "test",
  comment: "",
  isPublic: false,
  combinator: "all",
  rules,
  sorts: [],
  limit: "",
  refreshDelay: "",
});

const V062 = "0.62.0";
const V061 = "0.61.0";
const V063 = "0.63.2";
const V064 = "0.64.0";

describe("smartPlaylist ReplayGain criteria", () => {
  it("coerces a ReplayGain field to a numeric Navidrome rule", () => {
    const criteria = toNavidromeCriteria(
      form([baseRule({ field: "rgalbumgain", operator: "gt", value: "-6.5" })]),
      V062,
    );
    expect(criteria.all).toEqual([{ gt: { rgalbumgain: -6.5 } }]);
  });

  it("round-trips a ReplayGain rule", () => {
    const original = form([
      baseRule({ field: "rgtrackpeak", operator: "lt", value: "1" }),
    ]);
    const parsed = fromNavidromeCriteria(toNavidromeCriteria(original, V062));
    expect(parsed.rules).toEqual([
      baseRule({ field: "rgtrackpeak", operator: "lt", value: "1" }),
    ]);
  });

  it("hides ReplayGain fields on servers older than v0.62.0", () => {
    const keys = getAvailableFields(V061).map((f) => f.key);
    expect(keys).not.toContain("rgalbumgain");
    expect(getAvailableFields(V062).map((f) => f.key)).toContain("rgalbumgain");
  });
});

describe("smartPlaylist isMissing/isPresent operators", () => {
  it("coerces a tag-presence rule to a boolean Navidrome rule", () => {
    const criteria = toNavidromeCriteria(
      form([
        baseRule({ field: "genre", operator: "isMissing", boolValue: true }),
      ]),
      V062,
    );
    expect(criteria.all).toEqual([{ isMissing: { genre: true } }]);
  });

  it("round-trips a tag-presence rule", () => {
    const original = form([
      baseRule({ field: "genre", operator: "isPresent", boolValue: false }),
    ]);
    const parsed = fromNavidromeCriteria(toNavidromeCriteria(original, V062));
    expect(parsed.rules).toEqual([
      baseRule({ field: "genre", operator: "isPresent", boolValue: false }),
    ]);
  });

  it("exposes tag-presence operators only for tag fields on v0.62.0+", () => {
    const genre = getFieldByKey("genre");
    const title = getFieldByKey("title");
    if (!genre || !title) throw new Error("expected genre and title fields");
    expect(getOperatorsForField(genre, V062)).toContain("isMissing");
    expect(getOperatorsForField(genre, V062)).toContain("isPresent");
    expect(getOperatorsForField(genre, V061)).not.toContain("isMissing");
    expect(getOperatorsForField(title, V062)).not.toContain("isMissing");
  });
});

describe("smartPlaylist rule groups", () => {
  it("serializes a nested group alongside a top-level rule", () => {
    const criteria = toNavidromeCriteria(
      form([
        baseRule({ field: "loved", operator: "is", boolValue: true }),
        {
          combinator: "any",
          rules: [
            baseRule({ field: "playcount", operator: "gt", value: "10" }),
            baseRule({ field: "rating", operator: "is", value: "5" }),
          ],
        },
      ]),
      V062,
    );
    expect(criteria.all).toEqual([
      { is: { loved: true } },
      {
        any: [{ gt: { playcount: 10 } }, { is: { rating: 5 } }],
      },
    ]);
  });

  it("round-trips a one-level group", () => {
    const original = form([
      baseRule({ field: "title", operator: "contains", value: "love" }),
      {
        combinator: "any",
        rules: [baseRule({ field: "year", operator: "gt", value: "1990" })],
      },
    ]);
    const parsed = fromNavidromeCriteria(toNavidromeCriteria(original, V062));
    expect(parsed.rules).toEqual(original.rules);
  });

  it("round-trips a group nested three levels deep", () => {
    const original = form([
      {
        combinator: "any",
        rules: [
          baseRule({ field: "genre", operator: "is", value: "Rock" }),
          {
            combinator: "all",
            rules: [
              baseRule({ field: "bpm", operator: "lt", value: "100" }),
              {
                combinator: "any",
                rules: [
                  baseRule({
                    field: "album",
                    operator: "startsWith",
                    value: "A",
                  }),
                ],
              },
            ],
          },
        ],
      },
    ]);
    const parsed = fromNavidromeCriteria(toNavidromeCriteria(original, V062));
    expect(parsed.rules).toEqual(original.rules);
  });

  it("round-trips a playlist reference nested inside a group", () => {
    const original = form([
      {
        combinator: "all",
        rules: [
          baseRule({
            operator: "notInPlaylist",
            field: "id",
            playlistId: "pl-1",
          }),
        ],
      },
    ]);
    const parsed = fromNavidromeCriteria(toNavidromeCriteria(original, V062));
    expect(parsed.rules).toEqual(original.rules);
  });

  it("accepts the lowercased conjunction keys Navidrome parses", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ ANY: [{ is: { loved: true } }] }] as never,
    });
    expect(parsed.rules).toEqual([
      {
        combinator: "any",
        rules: [baseRule({ field: "loved", operator: "is", boolValue: true })],
      },
    ]);
  });
});

describe("smartPlaylist criteria the app can't model", () => {
  const roundTrip = (criteria: Record<string, unknown>) => {
    const parsed = fromNavidromeCriteria(criteria as never);
    return toNavidromeCriteria({ ...form(parsed.rules), ...parsed }, V064);
  };

  it.each([
    ["an unknown field", { is: { codec: "flac" } }],
    ["an unknown operator", { isBetween: { title: "x" } }],
    [
      "the song id, which shares its key with playlist rules",
      { is: { id: "s" } },
    ],
    ["a list of values", { is: { title: ["a", "b"] } }],
    [
      "a date range",
      { inTheRange: { dateadded: ["2020-01-01", "2021-01-01"] } },
    ],
    ["a playlist named by path", { inPlaylist: { path: "a.nsp" } }],
    ["a string that isn't really a number", { gt: { year: "abc" } }],
    ["a null value", { is: { title: null } }],
    ["several conjunctions in one node", { any: [], all: [] }],
    ["an empty group, which the server evaluates", { any: [] }],
  ])("gives back %s untouched", (_label, rule) => {
    const criteria = { all: [rule, { is: { loved: true } }] };
    expect(fromNavidromeCriteria(criteria as never).rules[0]).toEqual({
      raw: rule,
    });
    expect(roundTrip(criteria)).toEqual(criteria);
  });

  it("keeps an unknown rule inside its group, next to editable ones", () => {
    const criteria = {
      all: [{ any: [{ is: { codec: "flac" } }, { gt: { year: 1990 } }] }],
    };
    expect(fromNavidromeCriteria(criteria as never).rules).toEqual([
      {
        combinator: "any",
        rules: [
          { raw: { is: { codec: "flac" } } },
          baseRule({ field: "year", operator: "gt", value: "1990" }),
        ],
      },
    ]);
    expect(roundTrip(criteria)).toEqual(criteria);
  });

  it("still edits a number written as text", () => {
    expect(
      fromNavidromeCriteria({ all: [{ is: { year: "1994" } }] }).rules,
    ).toEqual([baseRule({ field: "year", operator: "is", value: "1994" })]);
  });

  it("never serializes an empty group", () => {
    const criteria = toNavidromeCriteria(
      form([
        baseRule({ field: "title", operator: "contains", value: "love" }),
        { combinator: "any", rules: [] },
      ]),
      V062,
    );
    expect(criteria.all).toEqual([{ contains: { title: "love" } }]);
  });

  it("accepts the operator and field casing Navidrome lowercases", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ IsNot: { Title: "x" } }, { NOTINTHELAST: { LastPlayed: 30 } }],
    } as never);
    expect(parsed.rules).toEqual([
      baseRule({ field: "title", operator: "isNot", value: "x" }),
      baseRule({ field: "lastplayed", operator: "notInTheLast", value: "30" }),
    ]);
  });
});

describe("smartPlaylist refreshDelay", () => {
  it("round-trips a refresh delay", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ is: { loved: true } }],
      sort: "random",
      limit: 500,
      refreshDelay: "1d",
    });
    expect(parsed.refreshDelay).toBe("1d");
    const criteria = toNavidromeCriteria(
      { ...form(parsed.rules), ...parsed },
      V064,
    );
    expect(criteria.refreshDelay).toBe("1d");
  });

  it("omits the key entirely when left on the server default", () => {
    const criteria = toNavidromeCriteria(
      form([baseRule({ value: "x" })]),
      V064,
    );
    expect(criteria).not.toHaveProperty("refreshDelay");
  });

  // The editor hides the control below v0.64.0, but a value already on the
  // playlist must survive a save made from an older-looking server — including
  // one whose version string we couldn't parse at all.
  it("preserves a delay it can't offer a control for", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ is: { loved: true } }],
      refreshDelay: "1w",
    });
    expect(
      toNavidromeCriteria({ ...form(parsed.rules), ...parsed }, V063)
        .refreshDelay,
    ).toBe("1w");
    expect(
      toNavidromeCriteria({ ...form(parsed.rules), ...parsed }, null)
        .refreshDelay,
    ).toBe("1w");
  });

  it("keeps a delay authored outside our presets", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ is: { loved: true } }],
      refreshDelay: "1d12h",
    });
    expect(parsed.refreshDelay).toBe("1d12h");
  });
});

describe("smartPlaylist criteria keys the editor doesn't model", () => {
  it("carries limitPercent and offset through a form round-trip", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ is: { loved: true } }],
      limitPercent: 25,
      offset: 10,
    });
    expect(parsed.passthrough).toEqual({ limitPercent: 25, offset: 10 });
    const criteria = toNavidromeCriteria(
      { ...form(parsed.rules), ...parsed },
      V064,
    );
    expect(criteria.limitPercent).toBe(25);
    expect(criteria.offset).toBe(10);
  });

  it("doesn't invent them when the playlist had none", () => {
    const parsed = fromNavidromeCriteria({ all: [{ is: { loved: true } }] });
    expect(parsed.passthrough).toEqual({});
    const criteria = toNavidromeCriteria(
      { ...form(parsed.rules), ...parsed },
      V064,
    );
    expect(criteria).not.toHaveProperty("limitPercent");
    expect(criteria).not.toHaveProperty("offset");
  });

  // limitPercent: 0 is a real value Navidrome clamps to, and `if (value)`
  // would drop it.
  it("preserves a zero offset", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ is: { loved: true } }],
      offset: 0,
    });
    expect(
      toNavidromeCriteria({ ...form(parsed.rules), ...parsed }, V064).offset,
    ).toBe(0);
  });

  // The point of keeping the blob opaque: a criteria key Navidrome hasn't
  // shipped yet survives an edit without anything here naming it.
  it("carries a key this app has never heard of", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ is: { loved: true } }],
      somethingNavidromeAddsLater: { nested: ["value"] },
    });
    expect(parsed.passthrough).toEqual({
      somethingNavidromeAddsLater: { nested: ["value"] },
    });
    const criteria = toNavidromeCriteria(
      { ...form(parsed.rules), ...parsed },
      V064,
    );
    expect(criteria.somethingNavidromeAddsLater).toEqual({
      nested: ["value"],
    });
  });

  it("never lets a stale copy of a modeled key back in", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ is: { loved: true } }],
      sort: "artist",
      order: "asc",
      limit: 20,
      refreshDelay: "1h",
      offset: 5,
    });
    expect(parsed.passthrough).toEqual({ offset: 5 });
    const criteria = toNavidromeCriteria(
      {
        ...form(parsed.rules),
        ...parsed,
        sorts: [{ field: "title", direction: "desc" }],
        limit: "3",
        refreshDelay: "6h",
      },
      V064,
    );
    expect(criteria.sort).toBe("title");
    expect(criteria.order).toBe("desc");
    expect(criteria.limit).toBe(3);
    expect(criteria.refreshDelay).toBe("6h");
    expect(criteria.offset).toBe(5);
  });

  // Clearing the limit means "no limit", and the editor's empty value has to
  // win over the one the server sent — the modeled keys aren't passthrough.
  it("drops a modeled key the editor cleared", () => {
    const parsed = fromNavidromeCriteria({
      all: [{ is: { loved: true } }],
      limit: 20,
      offset: 5,
    });
    const criteria = toNavidromeCriteria(
      { ...form(parsed.rules), ...parsed, limit: "" },
      V064,
    );
    expect(criteria).not.toHaveProperty("limit");
    expect(criteria.offset).toBe(5);
  });
});

describe("smartPlaylist rule validation", () => {
  const dated = (value: string) =>
    baseRule({ field: "dateadded", operator: "before", value });

  it.each([
    "2030",
    "2030-12",
    "2030-12-31",
    "2030-12-31 10:20:30",
    "2030-12-31T10:20:30",
    "2030-12-31T10:20:30Z",
    "2030-12-31T10:20:30.5+02:00",
  ])("accepts %s", (value) => {
    expect(getRuleProblem(dated(value))).toBeNull();
  });

  it.each(["", "31/12/2030", "2020-1-5", "2030-13-01", "2030-02-31", "30"])(
    "refuses %p as a date",
    (value) => {
      expect(getRuleProblem(dated(value))).toBe("date");
    },
  );

  it("keeps a badly written date editable, and flagged, when loaded", () => {
    const { rules } = fromNavidromeCriteria({
      all: [{ any: [{ before: { dateadded: "31/12/2030" } }] }],
    });
    expect(rules).toEqual([
      { combinator: "any", rules: [dated("31/12/2030")] },
    ]);
    expect(hasRuleProblem(rules)).toBe(true);
  });

  it("refuses numbers JSON would turn into null", () => {
    const year = (over: Partial<FormRule>) =>
      getRuleProblem(baseRule({ field: "year", operator: "gt", ...over }));
    expect(year({ value: "1990" })).toBeNull();
    expect(year({ value: "" })).toBe("number");
    expect(year({ value: "3,5" })).toBe("number");
    expect(year({ operator: "inTheRange", value: "1990" })).toBe("number");
    expect(
      year({ operator: "inTheRange", value: "1990", valueMax: "2000" }),
    ).toBeNull();
    expect(
      getRuleProblem(
        baseRule({ field: "lastplayed", operator: "inTheLast", value: "x" }),
      ),
    ).toBe("number");
  });

  it("reads a decimal comma in decimal fields", () => {
    const rule = baseRule({
      field: "rgtrackgain",
      operator: "inTheRange",
      value: "-6,5",
      valueMax: "3.5",
    });
    expect(getRuleProblem(rule)).toBeNull();
    expect(toNavidromeCriteria(form([rule]), V062).all).toEqual([
      { inTheRange: { rgtrackgain: [-6.5, 3.5] } },
    ]);
  });

  it("saves a pasted playlist id without its spaces", () => {
    const rule = baseRule({
      field: "id",
      operator: "inPlaylist",
      playlistId: "abc ",
    });
    expect(toNavidromeCriteria(form([rule]), V062).all).toEqual([
      { inPlaylist: { id: "abc" } },
    ]);
  });

  it("keeps a date's time when the same day is confirmed", () => {
    const day = new Date(2024, 0, 1);
    expect(pickCriteriaDate("2024-01-01 18:30:00", day)).toBe(
      "2024-01-01 18:30:00",
    );
    expect(pickCriteriaDate("2024-01-02 18:30:00", day)).toBe("2024-01-01");
    expect(pickCriteriaDate("2024", day)).toBe("2024-01-01");
    expect(pickCriteriaDate("01/01/2024", day)).toBe("2024-01-01");
  });

  it("leaves empty text and rules it can't edit alone", () => {
    expect(
      hasRuleProblem([
        baseRule({ field: "comment", operator: "is", value: "" }),
        { raw: { is: { codec: "flac" } } },
      ]),
    ).toBe(false);
  });

  it("starts a date rule on a valid date and drops it for a day count", () => {
    const field = getFieldByKey("dateadded");
    if (!field) throw new Error("expected dateadded");
    const rule = ruleForField(field, "before");
    expect(parseCriteriaDate(rule.value)).not.toBeNull();
    expect(withOperator(rule, "after").value).toBe(rule.value);
    const counted = withOperator(rule, "inTheLast");
    expect(counted.value).toBe("");
    expect(
      parseCriteriaDate(
        withOperator({ ...counted, value: "30" }, "after").value,
      ),
    ).not.toBeNull();
  });
});

describe("smartPlaylist sorting", () => {
  const sorted = (sort: string, order?: string) =>
    fromNavidromeCriteria({ all: [{ is: { loved: true } }], sort, order });
  const save = (parsed: ReturnType<typeof sorted>) => {
    const { sort, order } = toNavidromeCriteria(
      { ...form(parsed.rules), ...parsed },
      V064,
    );
    return { sort, order };
  };

  it("gives each field its own direction", () => {
    const parsed = sorted("-year,+title");
    expect(parsed.sorts).toEqual([
      { field: "year", direction: "desc" },
      { field: "title", direction: "asc" },
    ]);
    expect(save(parsed)).toEqual({ sort: "-year,title", order: undefined });
  });

  it("applies a single order to every field, as the server does", () => {
    expect(save(sorted("year,-title", "desc"))).toEqual({
      sort: "-year,title",
      order: undefined,
    });
  });

  it("repairs the order list older versions of Wavio wrote", () => {
    expect(save(sorted("year,title", "desc,asc"))).toEqual({
      sort: "-year,title",
      order: undefined,
    });
  });

  it("keeps every sort field when the server version can't be read", () => {
    const parsed = sorted("-year,title");
    for (const version of [null, "dev"])
      expect(
        toNavidromeCriteria({ ...form(parsed.rules), ...parsed }, version).sort,
      ).toBe("-year,title");
    expect(
      toNavidromeCriteria({ ...form(parsed.rules), ...parsed }, "0.56.1").sort,
    ).toBe("year");
  });

  it("keeps a single sort as field and order", () => {
    expect(save(sorted("year", "desc"))).toEqual({
      sort: "year",
      order: "desc",
    });
    expect(save(sorted("-year"))).toEqual({ sort: "year", order: "desc" });
  });
});
