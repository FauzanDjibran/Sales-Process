/** An amount in words, as a bill prints it. Client-safe and pure. */

const ONES = ["", "Satu", "Dua", "Tiga", "Empat", "Lima", "Enam", "Tujuh", "Delapan", "Sembilan", "Sepuluh", "Sebelas"];
const SCALES: [size: number, name: string][] = [
  [1e12, "Triliun"],
  [1e9, "Miliar"],
  [1e6, "Juta"],
  [1e3, "Ribu"],
];

function words(n: number): string {
  if (n < 12) return ONES[n];
  if (n < 20) return `${ONES[n - 10]} Belas`;
  if (n < 100) return `${ONES[Math.floor(n / 10)]} Puluh ${words(n % 10)}`;
  if (n < 200) return `Seratus ${words(n - 100)}`;
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} Ratus ${words(n % 100)}`;
  if (n < 2000) return `Seribu ${words(n - 1000)}`;
  const [size, name] = SCALES.find(([s]) => n >= s)!;
  return `${words(Math.floor(n / size))} ${name} ${words(n % size)}`;
}

const whole = (n: number) => (n ? words(n).replace(/\s+/g, " ").trim() : "Nol");

/** `Sepuluh Juta Rupiah`; a foreign amount adds its cents: `Seratus Dolar Amerika Serikat Lima Puluh Sen`. */
export function terbilang(amount: number, currency: { label: string; name: string }): string {
  const cents = Math.round(Math.abs(amount) * 100);
  const sign = amount < 0 && cents ? "Minus " : "";
  if (currency.label === "IDR") return `${sign}${whole(Math.round(cents / 100))} Rupiah`;
  const unit = currency.label === "USD" ? "Dolar Amerika Serikat" : currency.name;
  const sen = cents % 100;
  return `${sign}${whole(Math.floor(cents / 100))} ${unit}${sen ? ` ${whole(sen)} Sen` : ""}`;
}
