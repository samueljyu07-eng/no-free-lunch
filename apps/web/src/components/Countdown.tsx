"use client";

import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/format";

/** Live "time until" text, ticking every second. */
export function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  if (now === null) return <>…</>;
  return <>{formatDuration(Date.parse(to) - now)}</>;
}
