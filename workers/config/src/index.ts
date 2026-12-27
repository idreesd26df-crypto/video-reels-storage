import { handle, type Env } from './handler';

// Only a default export: the Workers runtime treats named exports as entrypoints
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env);
  },
};
