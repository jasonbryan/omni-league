import { v } from 'convex/values';
import { env, query } from './_generated/server';
import { requireUser } from './lib/access';
import { programTypeValidator } from './lib/programs';
import { publishableProgramTypes } from './lib/programTypesOpen';

export const publishableTypes = query({
  args: {},
  returns: v.array(programTypeValidator),
  handler: async (ctx) => {
    await requireUser(ctx);
    return [...publishableProgramTypes(env)];
  },
});
