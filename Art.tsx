import { FileText } from "lucide-react";
import { memo, useEffect, useState } from "react";
const previews = new WeakMap<File, { url: string; uses: number }>();
export function useURL(file: File) {
  const [url, set] = useState("");
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const entry = previews.get(file) ?? {
      url: URL.createObjectURL(file),
      uses: 0,
    };
    previews.set(file, entry);
    entry.uses++;
    set(entry.url);
    return () => {
      if (!--entry.uses) {
        previews.delete(file);
        URL.revokeObjectURL(entry.url);
      }
    };
  }, [file]);
  return url;
}
export const Thumb = memo(function Thumb({ file }: { file: File }) {
  const url = useURL(file);
  const [bad, setBad] = useState(false);
  if (file.type.startsWith("image/") && file.type !== "image/svg+xml" && !bad)
    return (
      <img
        className="photo"
        src={url || undefined}
        alt=""
        onError={() => setBad(true)}
      />
    );
  return <FileText className="paper" aria-hidden />;
});
