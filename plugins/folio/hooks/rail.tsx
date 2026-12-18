import type { ClientModule } from 'claude-code'

// An opened card's side rail. A press is a down and up on it; it has no hover light.
const Rail: ClientModule<{ n: number }, { down?: boolean }> = ({ n }, surface) => {
  const { Box, Text } = surface.elements
  surface.onPointer(e => {
    if (e.type === 'leave') surface.setState({ down: false })
    else if (e.type === 'down' && e.button === 'left') surface.setState({ down: true })
    else if (e.type === 'up' && surface.state?.down) {
      surface.setState({ down: false })
      surface.post({ press: true })
    }
  })
  return (
    <Box flexDirection="column">
      {Array.from({ length: n }, () => <Text color="promptBorder">╎</Text>)}
    </Box>
  )
}

export default Rail
