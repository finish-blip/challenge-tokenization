export type NftAttribute = { trait_type: string; value: string | number };

export function isValidNftAttributes(value: unknown): value is NftAttribute[] {
  return (
    Array.isArray(value) &&
    value.length <= 20 &&
    value.every(
      attribute =>
        attribute !== null &&
        typeof attribute === "object" &&
        typeof attribute.trait_type === "string" &&
        attribute.trait_type.trim().length > 0 &&
        attribute.trait_type.length <= 80 &&
        ((typeof attribute.value === "string" && attribute.value.trim().length > 0 && attribute.value.length <= 200) ||
          (typeof attribute.value === "number" && Number.isFinite(attribute.value))),
    )
  );
}
