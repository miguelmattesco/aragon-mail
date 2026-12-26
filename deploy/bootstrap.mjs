// Provision only the first owner. Never overwrite an account or reset a password on redeploy.
import {PrismaClient} from '@plunk/db';
const db = new PrismaClient();
try {
  if ((await db.user.count()) === 0) {
    const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
    const password = process.env.OWNER_PASSWORD_HASH;
    if (!email?.includes('@') || !password?.startsWith('$2') || password.length !== 60) {
      throw new Error('Provide initial owner email and a bcrypt hash before the first deployment');
    }
    await db.user.create({data: {email, password, type: 'PASSWORD', emailVerified: true}});
  }
} finally {
  await db.$disconnect();
}
