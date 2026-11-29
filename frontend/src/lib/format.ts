export const shortAddress = (a: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");

export const shortHash = (h: string) => (h ? `${h.slice(0, 10)}…${h.slice(-8)}` : "—");

export const formatDate = (unixSeconds: number) =>
  unixSeconds ? new Date(unixSeconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";

export const sameAddress = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Byte length of a string as the contract counts it (UTF-8). */
export const byteLength = (s: string) => new TextEncoder().encode(s).length;
