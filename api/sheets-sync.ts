import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const LEGACY_PROTECTED_SPREADSHEET_ID = '1wbkwesaXXScHy5wb9OyQPLgWKzAWwasZ_EVi1pTiea0';

interface SyncRequestBody {
  monthId: string;
  spreadsheetId: string;
  payloadHash: string;
  tabs: Array<{ title: string; rows: string[][] }>;
}

function base64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getGoogleAccessToken(serviceAccountJson: string): Promise<string> {
  const creds = JSON.parse(serviceAccountJson) as {
    client_email?: string;
    private_key?: string;
    token_uri?: string;
  };
  if (!creds.client_email || !creds.private_key) {
    throw new Error('Invalid GOOGLE_SERVICE_ACCOUNT_JSON: missing client_email or private_key.');
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: creds.token_uri ?? 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    }),
  );

  const sign = crypto.createSign('RSA-SHA256');
  sign.update(`${header}.${claim}`);
  sign.end();
  const normalizedPrivateKey = creds.private_key.replace(/\\n/g, '\n');
  const signature = base64Url(sign.sign(normalizedPrivateKey));
  const assertion = `${header}.${claim}.${signature}`;

  const tokenRes = await fetch(creds.token_uri ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status}): ${errText}`);
  }
  const tokenData = (await tokenRes.json()) as { access_token: string };
  return tokenData.access_token;
}

async function ensureTabsExist(
  spreadsheetId: string,
  accessToken: string,
  tabTitles: string[],
): Promise<void> {
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!metaRes.ok) {
    throw new Error(`Failed to read target Google Sheet metadata (${metaRes.status}).`);
  }
  const meta = (await metaRes.json()) as {
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  const existing = new Set((meta.sheets ?? []).map((s) => s.properties?.title).filter(Boolean));
  const missing = tabTitles.filter((t) => !existing.has(t));
  if (missing.length === 0) return;

  const batchRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: missing.map((title) => ({ addSheet: { properties: { title } } })),
      }),
    },
  );
  if (!batchRes.ok) {
    throw new Error(`Failed to create reporting tabs in Google Sheet (${batchRes.status}).`);
  }
}

function cleanEnv(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.trim().replace(/^['"]|['"]$/g, '');
}

async function verifySupabaseUser(
  supabaseUrl: string,
  apiKey: string,
  token: string,
): Promise<{ userId?: string; error?: string }> {
  try {
    const resp = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      return { error: `HTTP ${resp.status}${text ? `: ${text.slice(0, 120)}` : ''}` };
    }
    const data = (await resp.json()) as { id?: string };
    if (!data.id) {
      return { error: 'No user id in auth response' };
    }
    return { userId: data.id };
  } catch (err) {
    const e = err as Error & { cause?: { message?: string; code?: string; hostname?: string } };
    const code = e.cause?.code || e.cause?.message || e.message || 'fetch failed';
    let host = '';
    try {
      host = e.cause?.hostname || new URL(supabaseUrl).hostname;
    } catch {
      host = supabaseUrl;
    }
    return { error: `${code} [host=${host}]` };
  }
}

export default async function handler(
  req: { method?: string; headers: Record<string, string | undefined>; body?: SyncRequestBody },
  res: { status: (code: number) => { json: (data: unknown) => void } },
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const supabaseUrl = cleanEnv(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL)?.replace(/\/+$/, '');
  const serviceRoleKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const anonKey = cleanEnv(process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY);
  const serviceAccountJson = cleanEnv(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);

  if (!supabaseUrl || !serviceRoleKey) {
    res.status(500).json({ error: 'Server Supabase configuration missing.' });
    return;
  }

  const authHeader = req.headers.authorization || req.headers.Authorization;
  const token = authHeader?.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    res.status(401).json({ error: 'Missing Authorization bearer token.' });
    return;
  }

  let authResult = await verifySupabaseUser(supabaseUrl, serviceRoleKey, token);
  if (!authResult.userId && anonKey) {
    authResult = await verifySupabaseUser(supabaseUrl, anonKey, token);
  }
  if (!authResult.userId) {
    res.status(401).json({
      error: `Invalid Supabase session (${authResult.error ?? 'unknown'}).`,
    });
    return;
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let { data: actorMember, error: memberErr } = await adminClient
    .from('members')
    .select('id, role')
    .eq('auth_user_id', authResult.userId)
    .maybeSingle();

  if (!actorMember && anonKey) {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const fallbackMember = await userClient
      .from('members')
      .select('id, role')
      .eq('auth_user_id', authResult.userId)
      .maybeSingle();
    if (fallbackMember.data) {
      actorMember = fallbackMember.data;
      memberErr = null;
    }
  }

  if (!actorMember || !['admin', 'manager'].includes(actorMember.role)) {
    const reason = memberErr?.message ? ` (${memberErr.message})` : !actorMember ? ' (member record not found)' : ` (role=${actorMember.role})`;
    res.status(403).json({ error: `Only admins or managers can trigger Google Sheets sync${reason}.` });
    return;
  }

  const body = req.body;
  if (!body?.monthId || !body.spreadsheetId || !body.payloadHash || !Array.isArray(body.tabs)) {
    res.status(400).json({ error: 'Invalid sync payload.' });
    return;
  }

  if (body.spreadsheetId.includes(LEGACY_PROTECTED_SPREADSHEET_ID)) {
    res.status(400).json({ error: 'Cannot overwrite the original legacy Google Sheet.' });
    return;
  }

  // Prevent duplicate exports for identical snapshot hash
  const { data: existingSync } = await adminClient
    .from('sheets_sync_logs')
    .select('id, created_at')
    .eq('month_id', body.monthId)
    .eq('spreadsheet_id', body.spreadsheetId)
    .eq('payload_hash', body.payloadHash)
    .eq('status', 'success')
    .maybeSingle();

  if (existingSync) {
    await adminClient.from('sheets_sync_logs').insert({
      month_id: body.monthId,
      spreadsheet_id: body.spreadsheetId,
      payload_hash: body.payloadHash,
      status: 'skipped_duplicate',
      sheet_tabs_updated: [],
      triggered_by: actorMember.id,
      error_message: 'Skipped duplicate export (unchanged snapshot already synced).',
    });
    res.status(200).json({
      status: 'skipped_duplicate',
      message: 'Snapshot unchanged since last successful sync.',
    });
    return;
  }

  if (!serviceAccountJson) {
    await adminClient.from('sheets_sync_logs').insert({
      month_id: body.monthId,
      spreadsheet_id: body.spreadsheetId,
      payload_hash: body.payloadHash,
      status: 'failed',
      sheet_tabs_updated: [],
      triggered_by: actorMember.id,
      error_message: 'GOOGLE_SERVICE_ACCOUNT_JSON is not configured on the server.',
    });
    res.status(503).json({
      status: 'failed',
      error: 'GOOGLE_SERVICE_ACCOUNT_JSON is not configured on the server.',
    });
    return;
  }

  try {
    const accessToken = await getGoogleAccessToken(serviceAccountJson);
    await ensureTabsExist(
      body.spreadsheetId,
      accessToken,
      body.tabs.map((t) => t.title),
    );

    const writeRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(body.spreadsheetId)}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: body.tabs.map((t) => ({
            range: `'${t.title}'!A1`,
            majorDimension: 'ROWS',
            values: t.rows,
          })),
        }),
      },
    );

    if (!writeRes.ok) {
      const errBody = await writeRes.text();
      throw new Error(`Sheets API write failed (${writeRes.status}): ${errBody}`);
    }

    await adminClient.from('sheets_sync_logs').insert({
      month_id: body.monthId,
      spreadsheet_id: body.spreadsheetId,
      payload_hash: body.payloadHash,
      status: 'success',
      sheet_tabs_updated: body.tabs.map((t) => t.title),
      row_counts: Object.fromEntries(body.tabs.map((t) => [t.title, t.rows.length])),
      triggered_by: actorMember.id,
    });

    res.status(200).json({
      status: 'success',
      tabsUpdated: body.tabs.map((t) => t.title),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Google Sheets export failed.';
    await adminClient.from('sheets_sync_logs').insert({
      month_id: body.monthId,
      spreadsheet_id: body.spreadsheetId,
      payload_hash: body.payloadHash,
      status: 'failed',
      sheet_tabs_updated: [],
      triggered_by: actorMember.id,
      error_message: msg,
    });
    res.status(502).json({ status: 'failed', error: msg });
  }
}
