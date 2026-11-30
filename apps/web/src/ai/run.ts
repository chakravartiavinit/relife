import { generateText, type GenerateTextResult, type OutputInterface, type ToolSet } from 'ai'
import { and, count, eq, gt } from 'drizzle-orm'
import { db, schema } from '@/db'
import { scopedUser } from '@/core/context'
import { AI_OFF_MESSAGE, aiAllowed, hasMembers } from '@/core/multi-user'
import { getUser } from '@/core/user'
import { maskCall } from './mask'
import { modelId, type Task } from './models'
import { failedRun, prepareRuntime, successfulRun } from './runtime-policy'

/** Model calls one person may make in 24 hours: the owner pays for the shared model. `LLM_DAILY_CALLS` sets it; 0 means no limit. */
export const DEFAULT_DAILY_CALLS = 200
export const dailyCallCap = () => {
  const n = Number(process.env.LLM_DAILY_CALLS)
  return process.env.LLM_DAILY_CALLS?.trim() && Number.isInteger(n) && n >= 0 ? n : DEFAULT_DAILY_CALLS
}
export const AI_CAP_MESSAGE = 'You have reached the daily limit of AI calls. It frees up over the next 24 hours. The person who runs this server can raise it with LLM_DAILY_CALLS.'

/** generateText with an llm_runs row for every call (tokens, latency, errors). */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export async function generate<TOOLS extends ToolSet = {}, OUTPUT extends OutputInterface = OutputInterface<string, string>>(
  task: Task, label: string, args: Parameters<typeof generateText<TOOLS, OUTPUT>>[0],
): Promise<GenerateTextResult<TOOLS, OUTPUT>> {
  const started = Date.now()
  const m = modelId(task) ?? 'unknown'
  // Whose call it is: logged per person, and refused for a member when the owner turned the shared model off.
  const who = scopedUser() ?? (await getUser().catch(() => null))
  // Nobody resolved: on a server with several people the owner's switch cannot be checked, so refuse.
  if (who ? !(await aiAllowed(who)) : await hasMembers()) throw new Error(AI_OFF_MESSAGE)
  const userId = who?.id
  const cap = dailyCallCap()
  if (userId && cap > 0) {
    const [{ n }] = await db.select({ n: count() }).from(schema.llmRuns)
      .where(and(eq(schema.llmRuns.userId, userId), gt(schema.llmRuns.createdAt, new Date(started - 86_400_000))))
    if (n >= cap) throw new Error(AI_CAP_MESSAGE)
  }
  const runtime = prepareRuntime(task, label, maskCall(args)) // masked here, once, whatever the call site did
  try {
    const res = await generateText(runtime.args)
    await db.insert(schema.llmRuns).values({ ...successfulRun(label, m, Date.now() - started, res.totalUsage, res.finishReason), userId }).catch(() => {})
    return res
  } catch (err) {
    await db.insert(schema.llmRuns).values({ ...failedRun(label, m, Date.now() - started, err, runtime.timeoutSignal, args.abortSignal), userId }).catch(() => {})
    throw err
  }
}
