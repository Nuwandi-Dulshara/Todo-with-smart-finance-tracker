export function minorAmountText(amount: number, precision: number) {
  const sign = amount < 0 ? "−" : "";
  const digits = String(Math.abs(amount)).padStart(precision + 1, "0");
  return sign + (precision ? digits.slice(0, -precision) + "." + digits.slice(-precision) : digits);
}

export function formatMinorMoney(currency: string, amount: number, precision: number) {
  return currency + " " + minorAmountText(amount, precision);
}
