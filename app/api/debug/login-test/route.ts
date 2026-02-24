import { NextRequest, NextResponse } from 'next/server';
import { UserDB } from '@/lib/db/mongodb';
import { verifyPassword } from '@/lib/auth';

export async function GET(_request: NextRequest) {
  const diagnostics: {
    timestamp: string;
    steps: Array<Record<string, unknown>>;
  } = {
    timestamp: new Date().toISOString(),
    steps: []
  };

  try {
    // Step 1: Check environment variables
    diagnostics.steps.push({
      step: 1,
      name: 'Environment Check',
      mysql_url_exists: !!process.env.MYSQL_URL,
      mysql_host_exists: !!process.env.MYSQL_HOST,
      mysql_database: process.env.MYSQL_DATABASE || null,
      jwt_secret_exists: !!process.env.JWT_SECRET,
      node_env: process.env.NODE_ENV
    });

    // Step 2: Test MySQL connection via UserDB
    try {
      const user = await UserDB.findByEmail('admin@clubwine.com');
      
      diagnostics.steps.push({
        step: 2,
        name: 'MySQL Connection',
        status: 'success',
        database_name: process.env.MYSQL_DATABASE || 'configured_db'
      });

      // Step 3: Check if admin user exists
      if (!user) {
        diagnostics.steps.push({
          step: 3,
          name: 'Admin User Check',
          status: 'not_found',
          message: 'Admin user not found in database'
        });
        
        return NextResponse.json({
          success: false,
          issue: 'Admin user does not exist',
          diagnostics
        });
      }

      diagnostics.steps.push({
        step: 3,
        name: 'Admin User Check',
        status: 'found',
        user_id: String(user._id),
        email: user.email,
        role: user.role,
        subscription_status: user.subscription_status,
        has_password: !!user.password,
        password_length: user.password?.length || 0,
        password_starts_with_bcrypt: user.password?.startsWith('$2a$') || user.password?.startsWith('$2b$')
      });

      // Step 4: Test password verification
      try {
        const isValid = await verifyPassword('Admin@2026', user.password);
        
        diagnostics.steps.push({
          step: 4,
          name: 'Password Verification',
          status: isValid ? 'success' : 'failed',
          password_match: isValid
        });

        if (!isValid) {
          return NextResponse.json({
            success: false,
            issue: 'Password hash does not match',
            hint: 'The password hash in DB may be incorrect. Try re-seeding accounts.',
            diagnostics
          });
        }

      } catch (pwError: unknown) {
        const passwordError = pwError instanceof Error ? pwError.message : 'Unknown error';
        diagnostics.steps.push({
          step: 4,
          name: 'Password Verification',
          status: 'error',
          error: passwordError
        });

        return NextResponse.json({
          success: false,
          issue: 'Password verification failed',
          diagnostics
        });
      }

      // Step 5: All checks passed
      diagnostics.steps.push({
        step: 5,
        name: 'Final Status',
        status: 'all_checks_passed',
        message: 'Login should work with admin@clubwine.com / Admin@2026'
      });

      return NextResponse.json({
        success: true,
        message: 'All login checks passed successfully!',
        diagnostics
      });

    } catch (dbError: unknown) {
      const databaseError = dbError as { message?: string; code?: string; name?: string };
      diagnostics.steps.push({
        step: 2,
        name: 'MySQL Connection',
        status: 'error',
        error: databaseError.message || 'Unknown error',
        error_code: databaseError.code,
        error_name: databaseError.name
      });

      return NextResponse.json({
        success: false,
        issue: 'MySQL connection failed',
        hint: 'Check MYSQL_URL (or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE) in .env and verify server access.',
        diagnostics
      }, { status: 500 });
    }

  } catch (error: unknown) {
    const unexpectedError = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({
      success: false,
      issue: 'Unexpected error',
      error: unexpectedError,
      diagnostics
    }, { status: 500 });
  }
}
