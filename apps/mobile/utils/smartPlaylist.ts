import { format } from "date-fns/format";
import { isValid } from "date-fns/isValid";
import { parseISO } from "date-fns/parseISO";
import type {
  SmartPlaylistCriteria,
  SmartPlaylistNode,
} from "@/services/navidrome/smartPlaylists";
import {
  parseServerVersion,
  supportsMultiFieldSort,
  supportsReplayGainCriteria,
  supportsTagPresenceOperators,
} from "@/utils/navidromeVersion";

export type FieldValueType =
  | "string"
  | "integer"
  | "decimal"
  | "rating"
  | "boolean"
  | "date"
  | "playlist";

export interface SmartPlaylistField {
  key: string;
  valueType: FieldValueType;
  i18nKey: string;
  // Server version (Navidrome) at which this criteria field became available.
  // Undefined = available on every version we support smart playlists on.
  minVersion?: "v062";
  // Tag/role (JSON-backed) field — supports the isMissing/isPresent operators.
  tagPresence?: boolean;
}

export const SMART_PLAYLIST_FIELDS: SmartPlaylistField[] = [
  { key: "title", valueType: "string", i18nKey: "title" },
  { key: "album", valueType: "string", i18nKey: "album" },
  { key: "artist", valueType: "string", i18nKey: "artist" },
  { key: "albumartist", valueType: "string", i18nKey: "albumartist" },
  { key: "genre", valueType: "string", i18nKey: "genre", tagPresence: true },
  { key: "comment", valueType: "string", i18nKey: "comment" },
  { key: "year", valueType: "integer", i18nKey: "year" },
  { key: "playcount", valueType: "integer", i18nKey: "playcount" },
  { key: "rating", valueType: "rating", i18nKey: "rating" },
  { key: "loved", valueType: "boolean", i18nKey: "loved" },
  { key: "dateadded", valueType: "date", i18nKey: "dateadded" },
  { key: "lastplayed", valueType: "date", i18nKey: "lastplayed" },
  { key: "bpm", valueType: "integer", i18nKey: "bpm" },
  { key: "duration", valueType: "integer", i18nKey: "duration" },
  // ReplayGain criteria, added in Navidrome v0.62.0.
  {
    key: "rgalbumgain",
    valueType: "decimal",
    i18nKey: "rgalbumgain",
    minVersion: "v062",
  },
  {
    key: "rgalbumpeak",
    valueType: "decimal",
    i18nKey: "rgalbumpeak",
    minVersion: "v062",
  },
  {
    key: "rgtrackgain",
    valueType: "decimal",
    i18nKey: "rgtrackgain",
    minVersion: "v062",
  },
  {
    key: "rgtrackpeak",
    valueType: "decimal",
    i18nKey: "rgtrackpeak",
    minVersion: "v062",
  },
];

// Fields available for the active server, hiding criteria the server is too old
// to understand so older Navidrome versions keep working.
export function getAvailableFields(
  serverVersion: string | null,
): SmartPlaylistField[] {
  const allowReplayGain = supportsReplayGainCriteria(serverVersion);
  return SMART_PLAYLIST_FIELDS.filter(
    (f) => f.minVersion !== "v062" || allowReplayGain,
  );
}

// Operators valid for a given field on the active server, appending the
// version-gated tag-presence operators for tag fields.
export function getOperatorsForField(
  field: SmartPlaylistField,
  serverVersion: string | null,
): RuleOperator[] {
  const base = OPERATORS_BY_VALUE_TYPE[field.valueType];
  if (field.tagPresence && supportsTagPresenceOperators(serverVersion)) {
    return [...base, "isMissing", "isPresent"];
  }
  return base;
}

export function isTagPresenceOperator(op: RuleOperator): boolean {
  return op === "isMissing" || op === "isPresent";
}

export const SMART_PLAYLIST_PLAYLIST_REFS: SmartPlaylistField[] = [
  { key: "id", valueType: "playlist", i18nKey: "inPlaylist" },
];

export const SORTABLE_FIELDS = [
  "title",
  "album",
  "artist",
  "albumartist",
  "genre",
  "year",
  "playcount",
  "rating",
  "dateadded",
  "lastplayed",
  "bpm",
  "duration",
  "random",
] as const;

export type SortableField = (typeof SORTABLE_FIELDS)[number];

export type RuleOperator =
  | "is"
  | "isNot"
  | "contains"
  | "notContains"
  | "startsWith"
  | "endsWith"
  | "gt"
  | "lt"
  | "inTheRange"
  | "before"
  | "after"
  | "inTheLast"
  | "notInTheLast"
  | "inPlaylist"
  | "notInPlaylist"
  | "isMissing"
  | "isPresent";

export const OPERATORS_BY_VALUE_TYPE: Record<FieldValueType, RuleOperator[]> = {
  string: ["is", "isNot", "contains", "notContains", "startsWith", "endsWith"],
  integer: ["is", "isNot", "gt", "lt", "inTheRange"],
  decimal: ["is", "isNot", "gt", "lt", "inTheRange"],
  rating: ["is", "isNot", "gt", "lt", "inTheRange"],
  date: ["before", "after", "inTheLast", "notInTheLast"],
  boolean: ["is"],
  playlist: ["inPlaylist", "notInPlaylist"],
};

export const RULE_OPERATORS: RuleOperator[] = [
  "is",
  "isNot",
  "contains",
  "notContains",
  "startsWith",
  "endsWith",
  "gt",
  "lt",
  "inTheRange",
  "before",
  "after",
  "inTheLast",
  "notInTheLast",
  "inPlaylist",
  "notInPlaylist",
  "isMissing",
  "isPresent",
];

// Navidrome lowercases every operator and field key before matching it, so a
// criteria authored elsewhere may carry any casing; resolve back to ours.
export function getOperatorByKey(key: string): RuleOperator | undefined {
  const lower = key.toLowerCase();
  return RULE_OPERATORS.find((op) => op.toLowerCase() === lower);
}

// Playlist refs are searched too, so an inPlaylist/notInPlaylist rule read back
// from the server resolves to its own field rather than falling through as unknown.
export function getFieldByKey(key: string): SmartPlaylistField | undefined {
  const lower = key.toLowerCase();
  return [...SMART_PLAYLIST_FIELDS, ...SMART_PLAYLIST_PLAYLIST_REFS].find(
    (f) => f.key === lower,
  );
}

export interface FormRule {
  field: string;
  operator: RuleOperator;
  value: string;
  valueMax: string;
  boolValue: boolean;
  playlistId: string;
}

export interface FormRuleGroup {
  combinator: "all" | "any";
  rules: FormNode[];
}

// A rule (or group) the editor can't model without changing it, kept exactly as
// the server sent it so that saving doesn't delete it.
export interface FormUnknownRule {
  raw: SmartPlaylistNode;
}

export type FormNode = FormRule | FormRuleGroup | FormUnknownRule;

export function isRuleGroup(node: FormNode): node is FormRuleGroup {
  return "rules" in node;
}

export function isUnknownRule(node: FormNode): node is FormUnknownRule {
  return "raw" in node;
}

export type RuleValueKind = "text" | "number" | "date" | "boolean" | "playlist";

export function getRuleValueKind(
  field: SmartPlaylistField,
  op: RuleOperator,
): RuleValueKind {
  if (field.valueType === "playlist") return "playlist";
  if (field.valueType === "boolean" || isTagPresenceOperator(op))
    return "boolean";
  if (field.valueType === "string") return "text";
  if (field.valueType === "date")
    return op === "inTheLast" || op === "notInTheLast" ? "number" : "date";
  return "number";
}

// The timestamp forms Navidrome reads. Since 0.66 anything else makes the
// playlist silently empty; before, it was compared as text and matched at random.
const CRITERIA_DATE =
  /^\d{4}(-\d{2}(-\d{2}([ T]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?)?)?$/;

export function parseCriteriaDate(value: string): Date | null {
  if (!CRITERIA_DATE.test(value)) return null;
  const date = parseISO(value);
  return isValid(date) ? date : null;
}

export function toCriteriaDate(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

export function hasCriteriaTime(value: string): boolean {
  return value.length > "yyyy-MM-dd".length;
}

// Confirming the day a date already falls on keeps the time it carries, which
// the picker can't show.
export function pickCriteriaDate(current: string, picked: Date): string {
  const day = toCriteriaDate(picked);
  const before = parseCriteriaDate(current);
  return before && hasCriteriaTime(current) && toCriteriaDate(before) === day
    ? current
    : day;
}

// Number pads type the region's separator. Only for decimals: in a whole number
// a comma is more likely to group thousands.
function ruleNumber(field: SmartPlaylistField, value: string): number {
  const text = value.trim();
  if (!text) return Number.NaN;
  return Number(field.valueType === "decimal" ? text.replace(",", ".") : text);
}

export type RuleProblem = "date" | "number" | "playlist";

export function getRuleProblem(rule: FormRule): RuleProblem | null {
  const field = getFieldByKey(rule.field);
  if (!field) return null;
  switch (getRuleValueKind(field, rule.operator)) {
    case "date":
      return parseCriteriaDate(rule.value) ? null : "date";
    case "number":
      return Number.isFinite(ruleNumber(field, rule.value)) &&
        (rule.operator !== "inTheRange" ||
          Number.isFinite(ruleNumber(field, rule.valueMax)))
        ? null
        : "number";
    case "playlist":
      return rule.playlistId.trim() ? null : "playlist";
    default:
      return null;
  }
}

export function hasRuleProblem(nodes: FormNode[]): boolean {
  return nodes.some((node) => {
    if (isUnknownRule(node)) return false;
    return isRuleGroup(node)
      ? hasRuleProblem(node.rules)
      : getRuleProblem(node) !== null;
  });
}

export interface FormSortEntry {
  field: SortableField;
  direction: "asc" | "desc";
}

// Presets offered for `refreshDelay`, in the duration syntax Navidrome parses
// (`utils.ParseDuration` extends Go durations with `d` = 24h and `w` = 168h).
// "" means "don't send the key", i.e. fall back to the server's global delay.
export const REFRESH_DELAY_PRESETS = [
  "",
  "1h",
  "6h",
  "12h",
  "1d",
  "1w",
] as const;

// Everything in a criteria blob the editor doesn't model, kept opaque and
// round-tripped verbatim: the server rewrites the whole blob from what we send,
// so a key we drop is gone from the playlist. Naming nothing means a key a
// future Navidrome adds survives an edit without a change here — today that
// covers `limitPercent` and `offset` authored in an .nsp file or Navidrome's
// own UI.
export type SmartPlaylistPassthrough = Record<string, unknown>;

export interface SmartPlaylistFormState {
  name: string;
  comment: string;
  isPublic: boolean;
  combinator: "all" | "any";
  rules: FormNode[];
  sorts: FormSortEntry[];
  limit: string;
  refreshDelay: string;
  passthrough?: SmartPlaylistPassthrough;
}

function coerceRuleValue(rule: FormRule): SmartPlaylistNode | null {
  const field = getFieldByKey(rule.field);
  if (!field) return null;
  const op = rule.operator;
  switch (getRuleValueKind(field, op)) {
    case "playlist":
      return { [op]: { id: rule.playlistId.trim() } };
    case "boolean":
      return { [op]: { [field.key]: rule.boolValue } };
    case "number":
      return {
        [op]: {
          [field.key]:
            op === "inTheRange"
              ? [
                  ruleNumber(field, rule.value),
                  ruleNumber(field, rule.valueMax),
                ]
              : ruleNumber(field, rule.value),
        },
      };
    default:
      return { [op]: { [field.key]: rule.value } };
  }
}

function serializeNodes(nodes: FormNode[]): SmartPlaylistNode[] {
  return nodes.flatMap((node): SmartPlaylistNode[] => {
    if (isUnknownRule(node)) return [node.raw];
    if (!isRuleGroup(node)) {
      const rule = coerceRuleValue(node);
      return rule ? [rule] : [];
    }
    const children = serializeNodes(node.rules);
    if (children.length === 0) return [];
    return [node.combinator === "any" ? { any: children } : { all: children }];
  });
}

export function toNavidromeCriteria(
  form: SmartPlaylistFormState,
  serverVersion: string | null,
): SmartPlaylistCriteria {
  const rules = serializeNodes(form.rules);

  // Seeded with the unmodeled keys first, so the ones the editor owns always win
  // over a stale copy of themselves. Ungated on the server version: a server too
  // old to understand a key never sent it back in the first place, and dropping
  // one we did read is the data loss this guards against.
  const criteria: SmartPlaylistCriteria = { ...form.passthrough };
  if (form.combinator === "any") {
    criteria.any = rules;
  } else {
    criteria.all = rules;
  }

  if (form.sorts.length > 0) {
    // An unreadable version (a "dev" build) must not cost the playlist a sort
    // field it already had.
    const allowMulti =
      supportsMultiFieldSort(serverVersion) ||
      parseServerVersion(serverVersion) === null;
    const sorts = allowMulti ? form.sorts : form.sorts.slice(0, 1);
    if (sorts.length === 1) {
      criteria.sort = sorts[0].field;
      criteria.order = sorts[0].direction;
    } else {
      // `order` is one direction for the whole list; the server ignores a
      // comma-separated one. Each field carries its own as a prefix instead.
      criteria.sort = sorts
        .map((s) => (s.direction === "desc" ? `-${s.field}` : s.field))
        .join(",");
    }
  }

  if (form.limit && form.limit.trim().length > 0) {
    const limit = Number(form.limit);
    if (!Number.isNaN(limit) && limit > 0) criteria.limit = Math.floor(limit);
  }

  // Not gated on the server version either: `supportsRefreshDelay` decides
  // whether the *editor* offers the control, but a value we read back has to
  // survive a save regardless — including when the version string is unknown on
  // a server new enough to have sent one.
  if (form.refreshDelay) {
    criteria.refreshDelay = form.refreshDelay;
  }

  return criteria;
}

function entryOf(value: unknown): [string, unknown] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  return entries.length === 1 ? entries[0] : null;
}

function sameRuleValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => sameRuleValue(v, b[i]));
  const isScalar = (v: unknown) =>
    typeof v === "string" || typeof v === "number" || typeof v === "boolean";
  return isScalar(a) && isScalar(b) && String(a) === String(b);
}

// Null when the form can't hold the rule and give it back unchanged: a field,
// operator or value shape the editor has no control for.
function parseRule(key: string, payload: unknown): FormRule | null {
  const operator = getOperatorByKey(key);
  const entry = entryOf(payload);
  if (!operator || !entry) return null;
  const [fieldKey, raw] = entry;
  const field = getFieldByKey(fieldKey);
  if (!field) return null;
  if (
    !isTagPresenceOperator(operator) &&
    !OPERATORS_BY_VALUE_TYPE[field.valueType].includes(operator)
  )
    return null;

  const rule: FormRule = {
    ...defaultRule(),
    field: field.key,
    operator,
  };
  switch (getRuleValueKind(field, operator)) {
    case "playlist":
      rule.playlistId = String(raw ?? "");
      break;
    case "boolean":
      rule.boolValue = Boolean(raw);
      break;
    default:
      if (operator === "inTheRange" && Array.isArray(raw)) {
        rule.value = String(raw[0] ?? "");
        rule.valueMax = String(raw[1] ?? "");
      } else {
        rule.value = String(raw ?? "");
      }
  }

  const saved = entryOf(entryOf(coerceRuleValue(rule))?.[1])?.[1];
  return sameRuleValue(raw, saved) ? rule : null;
}

// Rules and nested `all`/`any` groups parse to any depth, and what the editor
// can't model is carried as is, so a criteria authored elsewhere (an .nsp file,
// another client) survives an edit.
function parseNodes(nodes: SmartPlaylistNode[]): FormNode[] {
  return nodes.map((node): FormNode => {
    const entry = entryOf(node);
    if (!entry) return { raw: node };
    const [key, payload] = entry;
    const conjunction = key.toLowerCase();
    if (conjunction === "all" || conjunction === "any") {
      if (!Array.isArray(payload) || payload.length === 0) return { raw: node };
      return { combinator: conjunction, rules: parseNodes(payload) };
    }
    return parseRule(key, payload) ?? { raw: node };
  });
}

// A field's direction is its `+`/`-` prefix, reversed when `order` is "desc".
// Wavio used to write one `order` per field instead, which no server applies:
// read back as it was meant, so that saving repairs the playlist.
function parseSorts(sort: string, order: string): FormSortEntry[] {
  const orders = order.split(",").map((o) => o.trim().toLowerCase());
  return sort
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((part, i) => {
      const reversed = (orders.length > 1 ? orders[i] : orders[0]) === "desc";
      const descending = part.startsWith("-") !== reversed;
      return {
        field: part.replace(/^[+-]\s*/, "") as SortableField,
        direction: descending ? "desc" : "asc",
      };
    });
}

export function fromNavidromeCriteria(
  criteria: SmartPlaylistCriteria | null | undefined,
): Pick<
  SmartPlaylistFormState,
  "combinator" | "rules" | "sorts" | "limit" | "refreshDelay" | "passthrough"
> {
  const combinator: "all" | "any" = criteria?.any ? "any" : "all";
  const rawRules = combinator === "any" ? criteria?.any : criteria?.all;
  const rules = parseNodes(rawRules ?? []);

  const sorts = parseSorts(criteria?.sort ?? "", criteria?.order ?? "");

  const {
    all: _all,
    any: _any,
    sort: _sort,
    order: _order,
    limit: _limit,
    refreshDelay: _refreshDelay,
    ...passthrough
  } = criteria ?? ({} as SmartPlaylistCriteria);

  return {
    combinator,
    rules,
    sorts,
    limit: criteria?.limit ? String(criteria.limit) : "",
    refreshDelay: criteria?.refreshDelay ?? "",
    passthrough,
  };
}

export function defaultRuleGroup(): FormRuleGroup {
  return { combinator: "any", rules: [defaultRule()] };
}

export function defaultRule(): FormRule {
  return {
    field: "title",
    operator: "contains",
    value: "",
    valueMax: "",
    boolValue: false,
    playlistId: "",
  };
}

export function ruleForField(
  field: SmartPlaylistField,
  operator: RuleOperator,
): FormRule {
  return {
    ...defaultRule(),
    field: field.key,
    operator,
    value:
      getRuleValueKind(field, operator) === "date"
        ? toCriteriaDate(new Date())
        : "",
  };
}

// Switching between "before a date" and "in the last N days" changes what the
// value means, so the old one can't be carried over.
export function withOperator(rule: FormRule, operator: RuleOperator): FormRule {
  const field = getFieldByKey(rule.field);
  if (
    !field ||
    getRuleValueKind(field, rule.operator) === getRuleValueKind(field, operator)
  )
    return { ...rule, operator };
  return ruleForField(field, operator);
}

export function describeUnknownRule({ raw }: FormUnknownRule): {
  field?: string;
  operator?: RuleOperator;
  value: string;
} {
  const [key, payload] = entryOf(raw) ?? [];
  const operator = key ? getOperatorByKey(key) : undefined;
  const [field, value] = entryOf(payload) ?? [];
  if (!operator || !field) return { value: JSON.stringify(raw) };
  return {
    field,
    operator,
    value: typeof value === "string" ? value : JSON.stringify(value),
  };
}
