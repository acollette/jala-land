export type Address = `0x${string}`;
export type Hex = `0x${string}`;

/** Lower-case form, the one the desk compares and stores. */
export const lower = (a: string): Address => a.toLowerCase() as Address;
export const sameAddress = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
