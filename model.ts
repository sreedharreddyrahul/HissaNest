export const friends = [
  "Aarav Mehta",
  "Priya Sharma",
  "Rohan Kapoor",
  "Ananya Rao",
  "Karan Patel",
];
export const groups = ["Goa trip", "Flatmates", "Weekend crew", "Personal"];
export const categories = [
  "Food",
  "Travel",
  "Groceries",
  "Entertainment",
  "Home",
  "Payment",
];
export type Entry = {
  title: string;
  friend: number;
  group: number;
  category: number;
  total: number;
  delta: number;
  date: string;
};
