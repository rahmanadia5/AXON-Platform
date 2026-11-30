"use client";
import { useEffect } from "react";

export default function Home() {
  useEffect(() => {
    import("@/lib/app").then((m) => m.mount());
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return <div id="root" />;
}
