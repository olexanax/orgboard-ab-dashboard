import type { ReactElement } from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'

export const RESET_VIEW_TIP = 'Restore the default order of columns and rows and remove pins.'

interface TipProps {
  text: string
  wrap?: boolean
  children: ReactElement
}

export function Tip({ text, wrap = false, children }: TipProps) {
  return (
    <Tooltip.Provider delayDuration={300}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          {wrap ? <span className="tip-wrap">{children}</span> : children}
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content className="tip" side="top" sideOffset={6}>
            {text}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}
