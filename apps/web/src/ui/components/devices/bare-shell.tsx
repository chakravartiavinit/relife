import { Wordmark } from '../logo'

/**
 * The page frame for what a visitor sees before signing in: the wordmark on a ruled top line, then one left-aligned
 * column on the page background, like the first page of a notebook. No dashboard data, ever.
 */
export function BareShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="border-b border-divider">
        <div className="mx-auto flex h-16 w-full max-w-[1040px] items-center px-5 sm:px-10">
          <Wordmark className="h-7" />
        </div>
      </header>
      <div className="mx-auto w-full max-w-[1040px] flex-1 px-5 py-10 sm:px-10 sm:py-16">
        <div className="w-full max-w-[440px]">{children}</div>
      </div>
    </main>
  )
}
