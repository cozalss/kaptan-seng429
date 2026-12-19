"use client";

import "@/components/solo/solo.css";

import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/marks";
import { Toaster } from "@/components/ui/toast";
import { ApiProvider } from "@/lib/api/react";
import { ROUTES } from "@/lib/nav";

/** The landing is a static file; on a person's own install "/" opens the tool, so the landing is linked by its file. */
const LANDING = "/index.html";

/**
 * The simulation's own frame, apart from the signed-in app: the wordmark back to the landing and one way into the
 * panel. No account, no search, no app nav: a visitor from the landing needs none of them.
 */
export function OpenFrame({ children }: { children: ReactNode }) {
  return (
    <ApiProvider>
      <div data-solo className="flex min-h-dvh flex-col text-ink">
        <a href="#icerik" className="sr-only-focusable fixed top-2 left-2 z-[70] inline-flex min-h-11 items-center border-2 border-ink bg-panel px-3 py-2 text-ui font-medium">
          İçeriğe geç
        </a>
        <header className="bar">
          <div className="bar__row u-page">
            <a href={LANDING} aria-label="KAPtan tanıtım sayfası" className="bar-home flex h-11 shrink-0 items-center focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand">
              <Wordmark className="solo-wordmark h-9 w-auto sm:h-10" title="KAPtan" />
            </a>
            <div className="ml-auto flex items-center gap-2">
              <a href={LANDING} className="hidden min-h-11 items-center px-3 text-ui text-ink-soft hover:text-ink sm:inline-flex">
                Tanıtım sayfası
              </a>
              <a href={ROUTES.login} className="inline-flex min-h-11 items-center border-2 border-ink bg-panel px-4 text-ui font-medium hover:bg-ink hover:text-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand">
                Panele gir
              </a>
            </div>
          </div>
        </header>
        <main id="icerik" tabIndex={-1} className="flex-1 outline-none">
          <div className="u-page pt-4 pb-16 sm:pt-8 sm:pb-24">{children}</div>
        </main>
        <Toaster />
      </div>
    </ApiProvider>
  );
}
