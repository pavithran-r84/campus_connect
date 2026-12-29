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
  allow_existing?: boolean;
  ignore_existing?: boolean;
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

    if (body?.action === 'delete_users') {
      const targetIds: string[] = Array.isArray(body?.user_ids)
        ? Array.from(new Set(body.user_ids.map((id: unknown) => String(id || '').trim()).filter(Boolean)))
        : [];
      if (targetIds.length === 0) {
        return new Response(JSON.stringify({ error: 'No user_ids provided for deletion.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const deleteResults: Array<{ user_id: string; status: 'deleted' | 'error'; error?: string }> = [];
      for (const uid of targetIds) {
        if (uid === caller.id) {
          deleteResults.push({ user_id: uid, status: 'error', error: 'Cannot delete your own admin account.' });
          continue;
        }
        try {
          // faculty_profiles.user_id is ON DELETE SET NULL, so delete linked faculty record explicitly
          const { error: facDelErr } = await adminClient.from('faculty_profiles').delete().eq('user_id', uid);
          if (facDelErr) throw facDelErr;

          const { error: authDelErr } = await adminClient.auth.admin.deleteUser(uid);
          if (authDelErr) {
            // If user already missing in Auth, ensure profile row is deleted cleanly
            const { error: profDelErr } = await adminClient.from('profiles').delete().eq('id', uid);
            if (profDelErr) throw new Error(authDelErr.message);
          }
          deleteResults.push({ user_id: uid, status: 'deleted' });
        } catch (err) {
          deleteResults.push({
            user_id: uid,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      if (targetIds.length === 1 && deleteResults[0]?.status === 'error') {
        return new Response(JSON.stringify({ error: deleteResults[0].error, results: deleteResults }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ results: deleteResults }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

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
      status: 'created' | 'reused' | 'reset' | 'skipped_existing' | 'error';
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
      if (!item.ignore_existing && rawPassword.length < 6) {
        results.push({
          email: normalizedEmail,
          status: 'error',
          error: 'Password must be at least 6 characters (use a 6+ character register number).',
        });
        continue;
      }

      try {
        let userId = authByEmail.get(normalizedEmail);
        let status: 'created' | 'reused' | 'reset' = 'reused';

        if (!userId) {
          if (rawPassword.length < 6) {
            results.push({
              email: normalizedEmail,
              status: 'error',
              error: 'Password must be at least 6 characters (use a 6+ character register number).',
            });
            continue;
          }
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
            console.error('[admin-create-users] createUser failed:', normalizedEmail, createErr);
            throw new Error(`Error creating user (${normalizedEmail}): ${createErr?.message || 'No user returned.'}`);
          }
          if (!created.user.email_confirmed_at) {
            console.warn('[admin-create-users] createUser returned unconfirmed user; forcing email_confirm:', normalizedEmail);
            const { error: confErr } = await adminClient.auth.admin.updateUserById(created.user.id, {
              email_confirm: true,
            });
            if (confErr) {
              console.error('[admin-create-users] confirm fallback failed:', normalizedEmail, confErr);
              throw new Error(`User created but failed to confirm email: ${confErr.message}`);
            }
          }
          userId = created.user.id;
          authByEmail.set(normalizedEmail, userId);
          status = 'created';
        } else if (item.reset_password) {
          const { error: resetErr } = await adminClient.auth.admin.updateUserById(userId, {
            password: rawPassword,
            email_confirm: true,
          });
          if (resetErr) {
            console.error('[admin-create-users] updateUserById reset failed:', normalizedEmail, resetErr);
            throw new Error(`Error resetting password (${normalizedEmail}): ${resetErr.message}`);
          }
          status = 'reset';
        } else if (item.ignore_existing) {
          results.push({
            email: normalizedEmail,
            user_id: userId,
            status: 'skipped_existing',
            error: `Account already exists for ${normalizedEmail} — ignored.`,
          });
          continue;
        } else if (!item.allow_existing) {
          // Option (b): refuse silent password skip on existing email during single-create
          const msg = `Account already exists for ${normalizedEmail}. Use Reset password instead.`;
          results.push({ email: normalizedEmail, status: 'error', error: msg });
          continue;
        }

        let existingIsActive = true;
        if (status === 'reset' || status === 'reused') {
          const { data: prevProf } = await adminClient
            .from('profiles')
            .select('is_active')
            .eq('id', userId)
            .maybeSingle();
          if (prevProf && typeof prevProf.is_active === 'boolean') {
            existingIsActive = prevProf.is_active;
          }
        }

        // Ensure public.profiles carries the exact role & display name (overrides trigger's student default)
        const profilePayload: Record<string, unknown> = {
          id: userId,
          email: normalizedEmail,
          role,
          display_name: displayName,
          is_active: status === 'created' ? true : existingIsActive,
          updated_at: new Date().toISOString(),
        };
        if (status === 'created' || status === 'reset') {
          profilePayload.last_password_changed_at = null;
        }

        let { error: upsertErr } = await adminClient.from('profiles').upsert(profilePayload);
        if (upsertErr && /last_password_changed_at/i.test(upsertErr.message || '')) {
          delete profilePayload.last_password_changed_at;
          ({ error: upsertErr } = await adminClient.from('profiles').upsert(profilePayload));
        }
        if (upsertErr) {
          console.error('[admin-create-users] profiles upsert failed:', normalizedEmail, upsertErr);
          throw new Error(`Error saving profile (${normalizedEmail}): ${upsertErr.message}`);
        }

        results.push({
          email: normalizedEmail,
          password: status === 'created' || status === 'reset' ? rawPassword : undefined,
          user_id: userId,
          status,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[admin-create-users] item failed:', normalizedEmail, msg);
        results.push({
          email: normalizedEmail,
          status: 'error',
          error: msg,
        });
      }
    }

    if (users.length === 1 && results[0]?.status === 'error') {
      const errMsg = results[0].error || 'Failed to provision account.';
      const statusCode = errMsg.includes('already exists') ? 409 : 400;
      return new Response(JSON.stringify({ error: errMsg, results }), {
        status: statusCode,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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
