import bcrypt from 'bcryptjs';
import { config as loadEnv } from 'dotenv';
import readline from 'node:readline';
import { DataSource } from 'typeorm';

loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });

const MIN_PASSWORD_LENGTH = 12;
const BCRYPT_ROUNDS = 12;

interface ParsedArgs {
  email: string;
  name: string;
}

function parseArgs(argv: string[]): ParsedArgs {
  let email = '';
  let name = '';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--email' && i + 1 < argv.length) {
      email = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--email=')) {
      email = arg.slice('--email='.length);
    } else if (arg === '--name' && i + 1 < argv.length) {
      name = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--name=')) {
      name = arg.slice('--name='.length);
    }
  }

  email = email.trim().toLowerCase();
  name = name.trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(
      'A valid --email <email> argument is required. Usage: npm run platform:create-owner -- --email <email> --name <name>',
    );
  }
  if (!name || name.length > 150) {
    throw new Error(
      'A non-empty --name <name> argument (max 150 chars) is required. Usage: npm run platform:create-owner -- --email <email> --name <name>',
    );
  }

  return { email, name };
}

function promptHiddenPassword(promptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(
        new Error(
          'No interactive TTY available. Provide PLATFORM_OWNER_PASSWORD in the environment.',
        ),
      );
      return;
    }

    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(promptText);

    let password = '';
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.setRawMode(wasRaw ?? false);
      stdin.pause();
      stdin.removeListener('data', onData);
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(password);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          reject(new Error('Aborted by user.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (password.length > 0) {
            password = password.slice(0, -1);
          }
          continue;
        }
        password += ch;
      }
    };

    stdin.on('data', onData);
  });
}

async function resolvePassword(): Promise<string> {
  const fromEnv = process.env.PLATFORM_OWNER_PASSWORD;
  if (fromEnv !== undefined) {
    return fromEnv;
  }

  if (!process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin });
    const lines: string[] = [];
    for await (const line of rl) {
      lines.push(line);
      break;
    }
    rl.close();
    if (lines.length > 0 && lines[0].length > 0) {
      return lines[0];
    }
    throw new Error(
      'Password required: run interactively in a TTY or set PLATFORM_OWNER_PASSWORD.',
    );
  }

  const first = await promptHiddenPassword('Enter platform owner password (min 12 chars): ');
  const confirm = await promptHiddenPassword('Confirm platform owner password: ');
  if (first !== confirm) {
    throw new Error('Passwords do not match.');
  }
  return first;
}

async function main(): Promise<void> {
  const { email, name } = parseArgs(process.argv.slice(2));

  const databaseUrl = process.env.MIGRATION_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      'MIGRATION_DATABASE_URL must be set to create a platform owner.',
    );
  }

  const password = await resolvePassword();
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    );
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const dataSource = new DataSource({
    type: 'postgres',
    url: databaseUrl,
  });
  await dataSource.initialize();

  try {
    const userId = await dataSource.transaction(async (manager) => {
      const existing: Array<{ id: string }> = await manager.query(
        'SELECT id FROM platform_users WHERE LOWER(email) = $1 LIMIT 1',
        [email],
      );
      if (existing.length > 0) {
        throw new Error(`A platform user with email "${email}" already exists.`);
      }

      const inserted: Array<{ id: string }> = await manager.query(
        `INSERT INTO platform_users (email, password_hash, full_name, role, is_active, token_version)
         VALUES ($1, $2, $3, 'owner', true, 1)
         RETURNING id`,
        [email, passwordHash, name],
      );

      const createdId = inserted[0].id;

      await manager.query(
        `INSERT INTO platform_audit_logs (actor_platform_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [
          createdId,
          'platform.owner_created',
          'platform_user',
          createdId,
          JSON.stringify({ email, fullName: name, role: 'owner', source: 'cli' }),
        ],
      );

      return createdId;
    });

    process.stdout.write(
      `Created platform owner "${name}" <${email}> (id: ${userId}).\n`,
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Error: ${message}\n`);
  process.exit(1);
});
