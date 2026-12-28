import { LogoIcon } from "@/components/icons";

export function Shell({ title, text, children }: { title: string; text: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8">
        <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
          <LogoIcon className="size-5" />
        </span>
        <div className="space-y-1.5">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-muted">{text}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
