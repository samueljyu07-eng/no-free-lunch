import { Suspense } from "react";
import { notFound } from "next/navigation";
import { GAME_IDS, isGameId } from "@nfl/engine";
import { PlayClient } from "./PlayClient";

export function generateStaticParams() {
  return GAME_IDS.map((game) => ({ game }));
}

export default function PlayPage({ params }: PageProps<"/play/[game]">) {
  return (
    <Suspense fallback={<div className="p-10 text-white/50">Loading…</div>}>
      <PlayRoute params={params} />
    </Suspense>
  );
}

async function PlayRoute({ params }: { params: PageProps<"/play/[game]">["params"] }) {
  const { game } = await params;
  if (!isGameId(game)) notFound();
  return <PlayClient game={game} />;
}
