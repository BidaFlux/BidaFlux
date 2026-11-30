/** Network marks: Base's current logo (a blue square) and a four-point spark for Unichain. */
export default function ChainMark({ chainId, small = false }: { chainId: number; small?: boolean }) {
  if (chainId === 1301)
    return (
      <span className={`chain-mark uni${small ? " sm" : ""}`} aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M12 3c.8 4.6 4.4 8.2 9 9-4.6.8-8.2 4.4-9 9-.8-4.6-4.4-8.2-9-9 4.6-.8 8.2-4.4 9-9z" fill="#fff" />
        </svg>
      </span>
    );
  return (
    <span className={`chain-mark base${small ? " sm" : ""}`} aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <rect x="0" y="0" width="24" height="24" rx="4" fill="#0000FF" />
      </svg>
    </span>
  );
}
