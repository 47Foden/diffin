"use client";
import { useEffect, useState } from "react";
import type { Card } from "@/types";
import type { Input } from "@/lib/cards";
import ChangeCard from "@/components/ChangeCard";
export default function CardView({ query }: { query: Input }) {
  const [card, set] = useState<Card>(),
    [message, status] = useState("연구 흐름을 확인하고 있습니다.");
  useEffect(() => {
    const a = new AbortController();
    fetch("/api/card", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(query),
      signal: a.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        set(await r.json());
      })
      .catch(() => status("근거가 충분한 자료를 찾지 못했어요"));
    return () => a.abort();
  }, [query]);
  return card ? <ChangeCard card={card} /> : <p>{message}</p>;
}
