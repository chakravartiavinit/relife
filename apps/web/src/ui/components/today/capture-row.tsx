'use client'

import type { PulseTile } from '@/core/pulse'
import { openCapture } from '../capture/capture-data'
import { PulseLine } from './pulse-line'

/** A Life pulse row with nothing logged yet: it reads like any pulse row, and a tap opens Capture to log it. */
export function CaptureRow({ tile }: { tile: PulseTile }) {
  return (
    <button type="button" onClick={() => openCapture()} aria-label={`${tile.measure}: ${tile.value}${tile.sub ? ` · ${tile.sub}` : ''}. Log it`} className="block w-full text-start">
      <PulseLine tile={tile} />
    </button>
  )
}
