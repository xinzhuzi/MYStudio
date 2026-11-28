export const MCP_HTTP_HEADERS_ERROR = "HTTP Header 格式无效";

const HTTP_HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

function hasInvalidHeaderValue(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if ((code <= 0x1f && code !== 0x09) || code === 0x7f || code > 0xff) return true;
  }
  return false;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function normalizeMcpHttpHeaders(
  value: unknown,
): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (!isPlainRecord(value)) throw new Error(MCP_HTTP_HEADERS_ERROR);

  const entries = Object.entries(value);
  if (entries.length === 0) return undefined;
  const seenNames = new Set<string>();
  for (const [name, headerValue] of entries) {
    const normalizedName = name.toLowerCase();
    if (
      seenNames.has(normalizedName) ||
      !HTTP_HEADER_NAME_PATTERN.test(name) ||
      typeof headerValue !== "string" ||
      hasInvalidHeaderValue(headerValue)
    ) {
      throw new Error(MCP_HTTP_HEADERS_ERROR);
    }
    seenNames.add(normalizedName);
  }
  return Object.fromEntries(entries) as Record<string, string>;
}
