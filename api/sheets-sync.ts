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

interface SheetTabInput {
  title: string;
  rows: string[][];
}

function hexToRgbColor(hex: string): { red: number; green: number; blue: number } {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  return { red: r, green: g, blue: b };
}

function getTabThemeHex(title: string): { header: string; soft: string } {
  if (title.endsWith('_Deposits')) return { header: '#059669', soft: '#ECFDF5' };
  if (title.endsWith('_Expenses')) return { header: '#D97706', soft: '#FFFBEB' };
  if (title.endsWith('_Settlement')) return { header: '#4F46E5', soft: '#EEF2FF' };
  return { header: '#762BFF', soft: '#F3EAFF' };
}

async function ensureTabsExist(
  spreadsheetId: string,
  accessToken: string,
  tabTitles: string[],
): Promise<Map<string, number>> {
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!metaRes.ok) {
    throw new Error(`Failed to read target Google Sheet metadata (${metaRes.status}).`);
  }
  const meta = (await metaRes.json()) as {
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };
  const sheetMap = new Map<string, number>();
  for (const s of meta.sheets ?? []) {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      sheetMap.set(s.properties.title, s.properties.sheetId);
    }
  }
  const missing = tabTitles.filter((t) => !sheetMap.has(t));
  if (missing.length > 0) {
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
    const batchJson = (await batchRes.json()) as {
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    };
    for (const reply of batchJson.replies ?? []) {
      const p = reply.addSheet?.properties;
      if (p?.title && typeof p.sheetId === 'number') {
        sheetMap.set(p.title, p.sheetId);
      }
    }
  }
  return sheetMap;
}

async function styleSyncedTabs(
  spreadsheetId: string,
  accessToken: string,
  tabs: SheetTabInput[],
  sheetMap: Map<string, number>,
): Promise<void> {
  const requests: unknown[] = [];

  for (const tab of tabs) {
    const sheetId = sheetMap.get(tab.title);
    if (typeof sheetId !== 'number') continue;

    const rowCount = Math.max(tab.rows.length, 1);
    const colCount = Math.max(...tab.rows.map((r) => r.length), 1);
    const theme = getTabThemeHex(tab.title);
    const isSettlement = tab.title.endsWith('_Settlement');
    const headerRowIndex = isSettlement ? 5 : 0;

    // 1. Set colorful tab indicator
    requests.push({
      updateSheetProperties: {
        properties: {
          sheetId,
          tabColorStyle: { rgbColor: hexToRgbColor(theme.header) },
          gridProperties: { frozenRowCount: isSettlement ? 0 : 1 },
        },
        fields: 'tabColorStyle,gridProperties.frozenRowCount',
      },
    });

    // 1b. Clear stale formatting below the active table rows
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: Math.max(colCount, 15) },
        cell: {},
        fields: 'userEnteredFormat',
      },
    });

    // 2. Base clean body font & padding
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: colCount },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 1, green: 1, blue: 1 },
            textFormat: { fontSize: 10, bold: false, foregroundColor: hexToRgbColor('#0F172A') },
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)',
      },
    });

    // 3. Soft zebra striping for data rows
    for (let r = headerRowIndex + 1; r < rowCount; r++) {
      if ((r - headerRowIndex) % 2 === 0) {
        requests.push({
          repeatCell: {
            range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: colCount },
            cell: {
              userEnteredFormat: { backgroundColor: hexToRgbColor('#F8FAFC') },
            },
            fields: 'userEnteredFormat.backgroundColor',
          },
        });
      }
    }

    // 4. Settlement summary card (rows 0..3)
    if (isSettlement && rowCount > 4) {
      requests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 4 },
          cell: {
            userEnteredFormat: {
              backgroundColor: hexToRgbColor(theme.soft),
              textFormat: { bold: true, foregroundColor: hexToRgbColor('#1E1B4B') },
            },
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat)',
        },
      });
    }

    // 5. Bold colorful header row
    if (rowCount > headerRowIndex) {
      requests.push({
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: headerRowIndex,
            endRowIndex: headerRowIndex + 1,
            startColumnIndex: 0,
            endColumnIndex: colCount,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: hexToRgbColor(theme.header),
              textFormat: { bold: true, fontSize: 10, foregroundColor: { red: 1, green: 1, blue: 1 } },
            },
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat)',
        },
      });
    }

    // 6. Highlight TOTAL row if present
    const lastRow = tab.rows[rowCount - 1];
    if (lastRow && String(lastRow[0] ?? '').toUpperCase() === 'TOTAL') {
      requests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: rowCount - 1, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: colCount },
          cell: {
            userEnteredFormat: {
              backgroundColor: hexToRgbColor(theme.soft),
              textFormat: { bold: true, foregroundColor: hexToRgbColor('#1E1B4B') },
            },
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat)',
        },
      });
    }

    // 7. Auto-resize all columns so nothing is clipped
    requests.push({
      autoResizeDimensions: {
        dimensions: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: colCount },
      },
    });
  }

  if (requests.length === 0) return;

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests }),
    },
  );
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
    const sheetMap = await ensureTabsExist(
      body.spreadsheetId,
      accessToken,
      body.tabs.map((t) => t.title),
    );

    // Clear all existing cell values in each target tab so deleted/fewer rows never leave duplicates behind
    const clearRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(body.spreadsheetId)}/values:batchClear`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ranges: body.tabs.map((t) => `'${t.title}'`),
        }),
      },
    );

    if (!clearRes.ok) {
      const errBody = await clearRes.text();
      throw new Error(`Sheets API clear failed (${clearRes.status}): ${errBody}`);
    }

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

    await styleSyncedTabs(body.spreadsheetId, accessToken, body.tabs, sheetMap);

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
