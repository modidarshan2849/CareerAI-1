export function resolveLocationSalary(
  location: string | null | undefined,
  fallbackSalary: string | null | undefined,
  description: string | null | undefined
): string {
  const baseSal = String(fallbackSalary || "").trim();
  const loc = String(location || "").trim();
  const desc = String(description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  if (!loc || !desc) return baseSal;

  const cityPart = loc.split(",")[0]?.trim();
  const statePart = loc.split(",")[1]?.trim();

  const candidates = [loc, cityPart, statePart]
    .map((s) => String(s || "").trim())
    .filter((s) => s.length >= 2);

  for (const token of candidates) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp(
      `${escaped}[^\n$]{0,40}(\$[0-9]{2,3}(?:,[0-9]{3}|k)(?:\.\d+)?\s*(?:-|–|—|to)\s*\$[0-9]{2,3}(?:,[0-9]{3}|k)(?:\.\d+)?)`,
      "i"
    );
    const match = desc.match(rx);
    if (match && match[1]) {
      return match[1].replace(/\s+/g, " ").trim();
    }
  }

  return baseSal;
}
