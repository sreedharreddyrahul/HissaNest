export function AvailabilitySummary({
  days,
  compact = false,
}: {
  days: string;
  compact?: boolean;
}) {
  return (
    <>
      <div
        className={
          compact
            ? "bands mt-0 mb-2 gap-0.5 [&>span]:h-6 [&>span]:max-w-4"
            : "bands"
        }
        aria-hidden="true"
      >
        {[...days].map((code, index) => (
          <span key={index} className={code === "?" ? "U" : code} />
        ))}
      </div>
      <div className={compact ? "stats [&_b]:text-heading" : "stats"}>
        {[
          ["H", "In Nest"],
          ["A", "Away"],
          ["?", "Unknown"],
        ].map(([code, label]) => (
          <div key={code}>
            <b>{days.split(code).length - 1}</b>
            <small>{label}</small>
          </div>
        ))}
      </div>
    </>
  );
}
