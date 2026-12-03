const FACTS = [
  {
    title: "The original file",
    text: "PintDown asks Pinterest for the upload itself, not the resized copy the site shows",
  },
  {
    title: "Lossless PNG",
    text: "Never resized or recompressed, colour profile kept, camera and location data removed",
  },
  {
    title: "Stays on this computer",
    text: "No account and no tracking, your browser only talks to PintDown",
  },
] as const;

export function EmptyState() {
  return (
    <ul className="grid gap-6 border-t border-line pt-8 sm:grid-cols-3 sm:gap-8">
      {FACTS.map((fact) => (
        <li key={fact.title}>
          <h2 className="font-semibold">{fact.title}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">{fact.text}</p>
        </li>
      ))}
    </ul>
  );
}
