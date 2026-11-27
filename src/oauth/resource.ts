/** Returns this server's MCP URL if the resource parameter points to it, or null if it does not. */
export function canonicalResource(raw: string | undefined, mcpUrl: URL): string | null {
  if (raw === undefined) return mcpUrl.href;
  if (raw.includes('#')) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  // Parsing the URL already lowercases the host and removes the default port.
  const normalised = url.href.endsWith('/') ? url.href.slice(0, -1) : url.href;
  return normalised === mcpUrl.href ? mcpUrl.href : null;
}
