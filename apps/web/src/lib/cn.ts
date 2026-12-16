export type ClassValue = string | number | false | null | undefined;

/** Joins conditional class names without pulling in a dependency. */
export function cn(...values: ClassValue[]): string {
  return values.filter((value) => Boolean(value)).join(" ");
}
