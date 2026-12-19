export const money = (n: number) =>
  "₹" +
  (Math.abs(n) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
