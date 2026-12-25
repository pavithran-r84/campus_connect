import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface ProvisionUserInput {
  email: string;
  password: string;
  role: 'student' | 'faculty' | 'hod' | 'admin';
  display_name: string;
  register_number?: string;
  reset_password?: boolean;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      return new Response(JSON.stringify({ error: 'Missing Supabase server environment configuration.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!jwt) {
      return new Response(JSON.stringify({ error: 'Missing Bearer authentication token.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: { user: caller }, error: callerErr } = await callerClient.auth.getUser(jwt);
    if (callerErr || !caller) {
      return new Response(JSON.stringify({ error: 'Authentication required.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerProfile, error: profErr } = await adminClient
      .from('profiles')
      .select('role, is_active')
      .eq('id', caller.id)
      .maybeSingle();

    if (profErr || !callerProfile || callerProfile.role !== 'admin' || !callerProfile.is_active) {
      return new Response(JSON.stringify({ error: 'Admin authorization required.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const users: ProvisionUserInput[] = Array.isArray(body?.users) ? body.users : [];
    if (users.length === 0) {
      return new Response(JSON.stringify({ error: 'No users provided.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Load existing auth users across pages so duplicates are matched accurately
    const authByEmail = new Map<string, string>();
    let page = 1;
    while (true) {
      const { data: listData, error: listErr } = await adminClient.auth.admin.listUsers({ page, perPage: 1000 });
      if (listErr) throw listErr;
      const batch = listData?.users || [];
      for (const u of batch) {
        if (u.email) authByEmail.set(u.email.toLowerCase(), u.id);
      }
      if (batch.length < 1000) break;
      page++;
    }

    const results: Array<{
      email: string;
      password?: string;
      user_id?: string;
      status: 'created' | 'reused' | 'reset' | 'error';
      error?: string;
    }> = [];

    for (const item of users) {
      const normalizedEmail = String(item.email || '').trim().toLowerCase();
      const rawPassword = String(item.password ?? '');
      const role = item.role || 'student';
      const displayName = String(item.display_name || normalizedEmail.split('@')[0]).trim();

      if (!normalizedEmail || !rawPassword) {
        results.push({ email: normalizedEmail, status: 'error', error: 'Missing email or password.' });
        continue;
      }

      try {
        let userId = authByEmail.get(normalizedEmail);
        let status: 'created' | 'reused' | 'reset' = 'reused';

        if (!userId) {
          const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
            email: normalizedEmail,
            password: rawPassword,
            email_confirm: true,
            user_metadata: {
              role,
              display_name: displayName,
              ...(item.register_number ? { register_number: item.register_number } : {}),
            },
          });
          if (createErr || !created.user) {
            throw createErr || new Error('Failed to create Auth user.');
          }
          userId = created.user.id;
          authByEmail.set(normalizedEmail, userId);
          status = 'created';
        } else if (item.reset_password) {
          const { error: resetErr } = await adminClient.auth.admin.updateUserById(userId, {
            password: rawPassword,
            email_confirm: true,
          });
          if (resetErr) throw resetErr;
          status = 'reset';
        }

        // Ensure public.profiles carries the exact role & display name (overrides trigger's student default)
        const { error: upsertErr } = await adminClient.from('profiles').upsert({
          id: userId,
          email: normalizedEmail,
          role,
          display_name: displayName,
          is_active: true,
          updated_at: new Date().toISOString(),
        });
        if (upsertErr) throw upsertErr;

        results.push({
          email: normalizedEmail,
          password: status === 'created' || status === 'reset' ? rawPassword : undefined,
          user_id: userId,
          status,
        });
      } catch (err) {
        results.push({
          email: normalizedEmail,
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return new Response(JSON.stringify({ results }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected server error.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
