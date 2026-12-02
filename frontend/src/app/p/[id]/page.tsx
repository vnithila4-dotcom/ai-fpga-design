"use client";
import { Suspense, use } from "react";
import { Workspace } from "@/components/workspace/Workspace";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Suspense><Workspace pid={id} /></Suspense>;
}
