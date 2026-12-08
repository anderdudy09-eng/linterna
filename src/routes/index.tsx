import { createFileRoute } from "@tanstack/react-router";
import { LinternaApp } from "@/components/linterna/app";

export const Route = createFileRoute("/")({
  component: LinternaApp,
});
