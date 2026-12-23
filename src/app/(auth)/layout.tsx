import * as React from "react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-12">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,214,0,0.08),transparent_48%)]" />
      <div className="relative z-10 w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-base font-extrabold tracking-tight text-brand-ink shadow-md">
            Y
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-ink">YMUTE HQ</h1>
          <p className="mt-1 text-xs text-muted-ink">Internal Company Operating System</p>
        </div>
        {children}
      </div>
    </div>
  );
}
