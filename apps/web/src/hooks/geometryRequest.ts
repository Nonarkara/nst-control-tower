// Only the production bundle knows the digests of its public assets. During
// development keep normal browser revalidation so edits are picked up.
declare const __NST_GEOMETRY__: Record<string, string>;
export function geometryRequest(path: string, retry: boolean, versions: Record<string, string> = typeof __NST_GEOMETRY__ === "undefined" ? {} : __NST_GEOMETRY__) {
  const version = versions[path];
  const cache: RequestCache = retry ? "reload" : version ? "force-cache" : "default";
  return { url: version ? path + "?v=" + version : path, cache };
}
