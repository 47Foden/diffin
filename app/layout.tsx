import "pretendard/dist/web/variable/pretendardvariable.css";
import "./globals.css";
import Link from "next/link";
import { Suspense } from "react";
import { Layers, ArrowUpRight } from "lucide-react";
import SessionSidebar from "@/components/SessionSidebar";
export const metadata = {
  title: "Diffin · 연구 흐름 탐색",
  description: "개념의 발전 흐름과 연구 동향을 논문으로 탐색하세요.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <Suspense>
          <SessionSidebar />
        </Suspense>
        <div className="app-content lg:pl-64">
          <header className="border-b bg-paper">
            <nav className="mx-auto flex max-w-[1008px] items-center justify-between px-5 py-5 sm:px-6">
              <Link
                className="flex items-center gap-2 text-2xl font-extrabold tracking-tight"
                href="/"
              >
                <Layers className="text-accent" strokeWidth={2.5} size={29} />
                Diffin
              </Link>
              <Link
                href="/#demo"
                className="flex items-center gap-1 text-sm font-semibold hover:text-accent"
              >
                데모 개념 <ArrowUpRight size={16} />
              </Link>
            </nav>
          </header>
          <main className="mx-auto w-[calc(100%-40px)] max-w-[960px] py-10 sm:py-16">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
