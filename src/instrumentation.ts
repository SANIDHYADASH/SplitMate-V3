export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { Agent, setGlobalDispatcher } = await import('undici');
    // Node's fetch drops idle sockets after 4 s, so most navigations paid a fresh TLS handshake to Supabase.
    setGlobalDispatcher(new Agent({ keepAliveTimeout: 60_000, keepAliveMaxTimeout: 600_000 }));
  }
}
