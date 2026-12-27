// What was chosen in a PropertyChoice: property ids, null for every property,
// or undefined if the form says neither. Never guess here: guessing "all"
// would show too much.
export function readAccess(formData: FormData): string[] | null | undefined {
  const access = formData.get("access");
  if (access === "all") return null;
  if (access === "selected") return formData.getAll("propertyId").map(String);
  return undefined;
}
