// Type-checking the Supabase functions' shared helpers under Node: they only touch Deno.env, guarded at run time.
declare const Deno: { env: { get(key: string): string | undefined } };
