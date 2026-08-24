function Line({ width }: { width: string }) {
  return <div className="dsa-skeleton h-3.5" style={{ width }} />;
}

function Block({ label, widths }: { label: string; widths: string[] }) {
  return (
    <section className="space-y-3">
      <div className="mono-meta">{label}</div>
      <div className="space-y-2.5">
        {widths.map((width, index) => (
          <Line key={index} width={width} />
        ))}
      </div>
    </section>
  );
}

export function ResultSkeleton() {
  return (
    <div className="space-y-8" aria-hidden="true">
      <div className="flex flex-wrap gap-2">
        <div className="dsa-skeleton h-6 w-32" />
        <div className="dsa-skeleton h-6 w-20" />
        <div className="dsa-skeleton h-6 w-24" />
        <div className="dsa-skeleton h-6 w-20" />
      </div>
      <Block
        label="Summary"
        widths={["100%", "97%", "92%", "99%", "64%"]}
      />
      <Block label="Key points" widths={["88%", "76%", "83%", "69%"]} />
      <Block label="Suggestions" widths={["81%", "72%"]} />
    </div>
  );
}
