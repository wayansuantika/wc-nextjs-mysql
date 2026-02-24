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

    await connectDB();

    const tableRows = await MySQLDB.query<{ table_name: string }[]>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
       ORDER BY table_name`
    );
    const tableNames = tableRows.map((row) => row.table_name);

    const tableStats: Record<string, number | string> = {};
    for (const name of tableNames) {
      try {
        const countRows = await MySQLDB.query<{ total: number }[]>(`SELECT COUNT(*) AS total FROM ${name}`);
        tableStats[name] = Number(countRows[0]?.total ?? 0);
      } catch {
        tableStats[name] = 'Error counting';
      }
    }

    const eventsCountRows = tableNames.includes('events')
      ? await MySQLDB.query<{ total: number }[]>('SELECT COUNT(*) AS total FROM events')
      : [];
    const eventsSampleRows = tableNames.includes('events')
      ? await MySQLDB.query<Record<string, unknown>[]>('SELECT * FROM events ORDER BY event_date DESC LIMIT 3')
      : [];
    const eventsData = tableNames.includes('events')
      ? { table: 'events', count: Number(eventsCountRows[0]?.total ?? 0), samples: eventsSampleRows }
      : null;

    const registrationsCountRows = tableNames.includes('event_registrations')
      ? await MySQLDB.query<{ total: number }[]>('SELECT COUNT(*) AS total FROM event_registrations')
      : [];
    const registrationsSampleRows = tableNames.includes('event_registrations')
      ? await MySQLDB.query<Record<string, unknown>[]>('SELECT * FROM event_registrations ORDER BY registered_at DESC LIMIT 3')
      : [];
    const registrationsData = tableNames.includes('event_registrations')
      ? {
          table: 'event_registrations',
          count: Number(registrationsCountRows[0]?.total ?? 0),
          samples: registrationsSampleRows
        }
      : null;

    return NextResponse.json({
      success: true,
      database: process.env.MYSQL_DATABASE || 'configured_db',
      tables: tableNames,
      table_counts: tableStats,
      events_analysis: eventsData,
      registrations_analysis: registrationsData,
      note: 'Diagnostics are now based on MySQL tables.'
    });
  } catch (error: unknown) {
    console.error('[Diagnostics] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({
      success: false,
      error: message
    }, { status: 500 });
  }
}
