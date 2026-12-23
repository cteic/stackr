/** Stands in for a 24h change the price source never sent: a muted hyphen, named for screen readers. */
export function MissingChange() {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden>-</span>
      <span className="sr-only">24h change unavailable</span>
    </span>
  );
}
