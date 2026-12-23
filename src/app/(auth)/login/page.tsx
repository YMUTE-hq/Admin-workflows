import * as React from "react";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  let userCount = -1;
  try {
    userCount = await prisma.user.count();
  } catch {
    // Allow page to render cleanly if database is temporarily unreachable
  }

  if (userCount === 0) {
    redirect("/setup");
  }

  return (
    <React.Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-surface" />}>
      <LoginForm />
    </React.Suspense>
  );
}
