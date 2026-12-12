/** Stepped colour key for a satellite layer, low to high. */
export function ColorRamp({ palette }: { palette: readonly string[] }) {
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-sm" aria-hidden="true">
      {palette.map((color) => (
        <span key={color} className="flex-1" style={{ backgroundColor: color }} />
      ))}
    </div>
  );
}
