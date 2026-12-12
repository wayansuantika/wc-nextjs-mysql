import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, verifyAdmin } from '@/lib/auth';
import { connectDB, MySQLDB } from '@/lib/db/mongodb';

export async function GET(request: NextRequest) {
  try {
    const authResult = verifyAuth(request);
    if ('error' in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const adminCheck = verifyAdmin(authResult.user);
    if (adminCheck) {
      return NextResponse.json({ error: adminCheck.error }, { status: adminCheck.status });
    }

    console.log('[Test] Connecting to database...');
    await connectDB();
    console.log('[Test] Connected successfully');

    const totalRows = await MySQLDB.query<{ total: number }[]>('SELECT COUNT(*) AS total FROM event_registrations');
    const totalRegistrations = Number(totalRows[0]?.total ?? 0);
    console.log('[Test] Total registrations:', totalRegistrations);

    const withoutRows = await MySQLDB.query<{ total: number }[]>(
      `SELECT COUNT(*) AS total
       FROM event_registrations
       WHERE reservation_code IS NULL OR reservation_code = ''`
    );
    const withoutCode = Number(withoutRows[0]?.total ?? 0);
    console.log('[Test] Without codes:', withoutCode);

    const withRows = await MySQLDB.query<{ total: number }[]>(
      `SELECT COUNT(*) AS total
       FROM event_registrations
       WHERE reservation_code IS NOT NULL AND reservation_code <> ''`
    );
    const withCode = Number(withRows[0]?.total ?? 0);
    console.log('[Test] With codes:', withCode);

    const samples = await MySQLDB.query<{
      id: string;
      user_email: string | null;
      event_title: string | null;
      reservation_code: string | null;
      status: string;
      registered_at: Date;
    }[]>(
      `SELECT
          er.id,
          u.email AS user_email,
          e.title AS event_title,
          er.reservation_code,
          er.status,
          er.registered_at
       FROM event_registrations er
       LEFT JOIN users u ON u.id = er.user_id
       LEFT JOIN events e ON e.id = er.event_id
       ORDER BY er.registered_at DESC
       LIMIT 5`
    );

    const sampleData = samples.map((reg) => ({
      id: reg.id,
      user_email: reg.user_email || 'Unknown',
      event_title: reg.event_title || 'Unknown',
      reservation_code: reg.reservation_code || 'NOT SET',
      status: reg.status,
      registered_at: reg.registered_at
    }));

    return NextResponse.json({
      success: true,
      database_connected: true,
      stats: {
        total_registrations: totalRegistrations,
        registrations_without_codes: withoutCode,
        registrations_with_codes: withCode
      },
      samples: sampleData
    });
  } catch (error: unknown) {
    console.error('[Test] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    const stack = error instanceof Error ? error.stack : undefined;
    return NextResponse.json({
      success: false,
      error: message,
      stack
    }, { status: 500 });
  }
}
