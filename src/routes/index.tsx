import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "Better Beginnings — Voxel Sandbox Survival" },
      {
        name: "description",
        content:
          "A browser voxel sandbox survival game: explore infinite procedural worlds, mine, craft, build and survive.",
      },
    ],
  }),
});

function Index() {
  return <LazyGameRoot />;
}

import { useEffect, useState } from "react";

/**
 * The game bundles three.js and canvas APIs, so it is loaded client-side only.
 * The server renders a simple boot screen.
 */
function LazyGameRoot() {
  const [Root, setRoot] = useState<null | React.ComponentType>(null);

  useEffect(() => {
    let alive = true;
    import("@/game/ui/GameRoot")
      .then((mod) => {
        if (alive) setRoot(() => mod.GameRoot);
      })
      .catch((err) => {
        console.error("Failed to load game", err);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!Root) {
    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "#0a0c10",
          color: "#cfd8e4",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 14,
          fontFamily: "monospace",
        }}
      >
        <div style={{ fontSize: 30, fontWeight: 900, letterSpacing: 2 }}>BETTER BEGINNINGS</div>
        <div style={{ opacity: 0.7, fontSize: 13 }}>Loading game engine…</div>
      </div>
    );
  }
  return <Root />;
}
