/** Include opaque extensions as well as native media. Authorization belongs to the caller. */
export function visitMediaReferences(
  value: unknown,
  visitPath: (path: string) => void,
) {
  const seen = new Set<unknown>();
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const record = node as Record<string, unknown>;
    for (const key of ["path", "assetId", "src", "url", "resourcePath"]) {
      if (typeof record[key] === "string") visitPath(record[key]);
    }
    for (const child of Object.values(record)) visit(child);
  };
  visit(value);
}
