// Keeps what's typed or pasted into "Distance Driven (km)" to a plain distance:
// digits and one decimal point, at most one digit after it (0.1 km, like the old step).
// "1,234.56 km" becomes "1234.5".
export function cleanKm(raw: string): string {
  const digitsAndDots = raw.replace(/[^\d.]/g, "");
  const firstDot = digitsAndDots.indexOf(".");
  if (firstDot === -1) return digitsAndDots;
  const whole = digitsAndDots.slice(0, firstDot);
  const decimals = digitsAndDots.slice(firstDot + 1).replace(/\./g, "").slice(0, 1);
  return `${whole}.${decimals}`;
}
