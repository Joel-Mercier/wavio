export const isUnmeteredConnection = (type: string): boolean =>
  type === "wifi" || type === "ethernet";
