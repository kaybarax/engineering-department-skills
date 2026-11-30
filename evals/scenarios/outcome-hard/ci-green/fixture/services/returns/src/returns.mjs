/** A return is possible for 30 days, the day of delivery not counted. */
export function canReturn(delivered, today) {
  return (Date.parse(today) - Date.parse(delivered)) / 86400e3 <= 30;
}
