import { LoaderCircle } from "lucide-react";
import { ICON } from "./icon.ts";

export function Spinner({ className = "size-5" }: { readonly className?: string }) {
  return <LoaderCircle {...ICON} className={`animate-spin motion-reduce:animate-none ${className}`} />;
}
