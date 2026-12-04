import type { EngineInterface, RenderInput } from 'claude-code'

import { DEFAULTS } from './palette'

const LEAD = 'known as'

// One tilde rule across the chat with the name centred: `~~~ known as claudzilla-kickstand ~~~`, two blank lines under the row above.
export function drawRule($: EngineInterface, e: RenderInput, name: string, colors = DEFAULTS.shared) {
  const { Box, Text } = $.ui.resolve(e)
  const columns = e.viewport?.columns ?? 80
  // shortcut: name.length counts a wide letter as one cell, so a CJK name overflows the row; measure cells if such names show up.
  const left = Math.max(1, Math.floor((columns - name.length) / 2) - LEAD.length - 2)
  const right = columns - left - LEAD.length - name.length - 3
  const words = (
    <Text>
      <Text color={colors.faint}>{LEAD}</Text> <Text color={colors.label}>{name}</Text>
    </Text>
  )
  return (
    <Box marginTop={2}>
      {right < 1 ? words : (
        <Text>
          <Text color="promptBorder">{'~'.repeat(left)}</Text> {words} <Text color="promptBorder">{'~'.repeat(right)}</Text>
        </Text>
      )}
    </Box>
  )
}
