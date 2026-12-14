import { setupServer } from 'msw/node'

/** Handler'ları her test kendisi ekler: server.use(...). */
export const server = setupServer()
