const rupees = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export const money = (n: number) => "₹" + rupees.format(Math.abs(n) / 100);
