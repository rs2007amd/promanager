// "3 days ago"; the app has only recorded this since admin accounts were added
export function formatLastActive(date: Date | null | undefined, now = new Date()): string {
  if (!date) return "Not recorded yet";
  const days = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
  if (days < 1) return "In the last day";
  return days === 1 ? "1 day ago" : `${days} days ago`;
}
